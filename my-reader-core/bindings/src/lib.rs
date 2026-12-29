//! Compile the explicit export lists in each adapter against the actual Rust API.
//! No global discovery: a new public service method is private to Rust by default.
use proc_macro::TokenStream;
use proc_macro2::{Ident, TokenStream as Tokens};
use quote::quote;
use syn::{parse::ParseStream, Error, Item, ItemStruct, LitStr, Result, Token, Type, Visibility};

mod config;
mod desktop;
mod library;
mod mobile;
mod records;
mod registry;
#[cfg(test)]
mod tests;
mod updater;
mod variants;
mod wire;

#[proc_macro]
pub fn config_queries(input: TokenStream) -> TokenStream {
    expand(input, config::expand)
}

#[proc_macro]
pub fn desktop_commands(input: TokenStream) -> TokenStream {
    expand(input, registry::expand)
}

#[proc_macro]
pub fn desktop_library(input: TokenStream) -> TokenStream {
    expand(input, library::expand)
}

#[proc_macro]
pub fn desktop_service(input: TokenStream) -> TokenStream {
    expand(input, desktop::expand)
}

#[proc_macro]
pub fn desktop_updater(input: TokenStream) -> TokenStream {
    expand(input, updater::expand)
}

#[proc_macro]
pub fn mobile_records(input: TokenStream) -> TokenStream {
    expand(input, records::expand)
}

#[proc_macro]
pub fn mobile_variants(input: TokenStream) -> TokenStream {
    expand(input, variants::expand)
}

#[proc_macro]
pub fn mobile_service(input: TokenStream) -> TokenStream {
    expand(input, mobile::expand)
}

fn expand(input: TokenStream, generate: fn(ParseStream) -> Result<Tokens>) -> TokenStream {
    use syn::parse::Parser;
    generate
        .parse(input)
        .unwrap_or_else(Error::into_compile_error)
        .into()
}

/// Reading a file from a procedural macro alone would miss incremental rebuilds.
/// Always include the same file in the caller's dependency graph.
struct Source {
    ast: syn::File,
    dependency: Tokens,
}

impl Source {
    fn parse(input: ParseStream) -> Result<Self> {
        Self::read(input, "../src")
    }

    fn read(input: ParseStream, root: &str) -> Result<Self> {
        let file: LitStr = input.parse()?;
        input.parse::<Token![;]>()?;
        let relative = std::path::PathBuf::from(file.value());
        if relative.extension().is_none_or(|ext| ext != "rs")
            || !relative
                .components()
                .all(|part| matches!(part, std::path::Component::Normal(_)))
        {
            return Err(Error::new(
                file.span(),
                "expected a relative .rs source path",
            ));
        }
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join(root)
            .join(relative);
        let text = std::fs::read_to_string(&path)
            .map_err(|err| Error::new(file.span(), format!("{}: {err}", path.display())))?;
        let path = path.to_string_lossy();
        Ok(Self {
            ast: syn::parse_file(&text)?,
            dependency: quote!(
                const _: &str = include_str!(#path);
            ),
        })
    }

    fn record(&self, name: &Ident) -> Result<&ItemStruct> {
        self.ast
            .items
            .iter()
            .find_map(|item| match item {
                Item::Struct(record) if record.ident == *name && public(&record.vis) => {
                    Some(record)
                }
                _ => None,
            })
            .ok_or_else(|| Error::new(name.span(), format!("missing public Core record {name}")))
    }

    fn method(&self, service: &Ident, name: &Ident) -> Result<&syn::Signature> {
        self.ast
            .items
            .iter()
            .filter_map(|item| match item {
                Item::Impl(block)
                    if block.trait_.is_none()
                        && type_name(&block.self_ty).is_ok_and(|t| t == service) =>
                {
                    Some(block)
                }
                _ => None,
            })
            .flat_map(|block| &block.items)
            .find_map(|item| match item {
                syn::ImplItem::Fn(f) if f.sig.ident == *name && public(&f.vis) => Some(&f.sig),
                _ => None,
            })
            .ok_or_else(|| {
                Error::new(
                    name.span(),
                    format!("missing public Core method {service}::{name}"),
                )
            })
    }
}

fn public(vis: &Visibility) -> bool {
    matches!(vis, Visibility::Public(_))
}

fn type_name(ty: &Type) -> Result<&Ident> {
    match ty {
        Type::Path(path) => Ok(&path.path.segments.last().unwrap().ident),
        _ => Err(Error::new_spanned(ty, "expected a named Rust type")),
    }
}

fn keyword(input: ParseStream, text: &str) -> bool {
    input.fork().parse::<Ident>().is_ok_and(|name| name == text)
}

/// Per-method aliases preserve the existing public spelling without restating types.
struct Endpoint {
    name: Ident,
    method: Ident,
    aliases: std::collections::HashMap<Ident, Ident>,
}

impl Endpoint {
    fn parse(input: ParseStream) -> Result<Self> {
        let name: Ident = input.parse()?;
        let method = if input.peek(Token![=]) {
            input.parse::<Token![=]>()?;
            input.parse()?
        } else {
            name.clone()
        };
        let mut aliases = std::collections::HashMap::new();
        if input.peek(syn::token::Paren) {
            let args;
            syn::parenthesized!(args in input);
            while !args.is_empty() {
                let from = args.parse()?;
                args.parse::<Token![=>]>()?;
                aliases.insert(from, args.parse()?);
                if !args.is_empty() {
                    args.parse::<Token![,]>()?;
                }
            }
        }
        input.parse::<Token![;]>()?;
        Ok(Self {
            name,
            method,
            aliases,
        })
    }
}

fn parameter(arg: &syn::FnArg) -> Result<(&Ident, &Type)> {
    if let syn::FnArg::Typed(arg) = arg {
        if let syn::Pat::Ident(id) = arg.pat.as_ref() {
            return Ok((&id.ident, &arg.ty));
        }
    }
    Err(Error::new_spanned(arg, "expected a named argument"))
}
