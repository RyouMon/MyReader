//! Resolve the desktop library once per service invocation. Generate the Rust
//! service API used by tests and internal callers as well as the Tauri input.
use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{
    parse::{ParseStream, Parser},
    Error, Item, Path, Result, ReturnType, Token, Type,
};

use crate::{keyword, parameter, type_name, wire::inner, Endpoint, Source};

/// Desktop commands may refer to a generated service. Parse only this macro's
/// explicit declaration, never arbitrary macros or all public methods.
pub fn resolve(source: &mut Source) -> Result<()> {
    let mut services = Vec::new();
    for item in &source.ast.items {
        if let Item::Macro(item) = item {
            if !item
                .mac
                .path
                .segments
                .iter()
                .map(|s| s.ident.to_string())
                .eq(["my_reader_bindings", "shared_api"])
            {
                continue;
            }
            let generated: syn::File =
                syn::parse2(crate::shared::expand.parse2(item.mac.tokens.clone())?)?;
            services.extend(generated.items);
        }
    }
    source.ast.items.extend(services);
    Ok(())
}

struct Projection {
    model: Ident,
    dto: Type,
    project: Path,
}

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let source = Source::parse(input)?;
    let path: Path = input.parse()?;
    input.parse::<Token![;]>()?;
    input.parse::<Token![impl]>()?;
    let service: Ident = input.parse()?;
    input.parse::<Token![;]>()?;
    let required = keyword(input, "required");
    if required {
        input.parse::<Ident>()?;
        input.parse::<Token![;]>()?;
    }
    let mut projection = None;
    if keyword(input, "project") {
        input.parse::<Ident>()?;
        let model = input.parse()?;
        input.parse::<Token![=>]>()?;
        let dto = input.parse()?;
        input.parse::<Token![,]>()?;
        let project = input.parse()?;
        input.parse::<Token![;]>()?;
        projection = Some(Projection {
            model,
            dto,
            project,
        });
    }
    let mut methods = TokenStream::new();
    while !input.is_empty() {
        let endpoint = Endpoint::parse(input)?;
        let sig = source.method(&path.segments.last().unwrap().ident, &endpoint.method)?;
        methods.extend(generate(
            &path,
            sig,
            endpoint,
            required,
            projection.as_ref(),
        )?);
    }
    let dependency = source.dependency;
    Ok(quote!(#dependency impl #service { #methods }))
}

fn generate(
    path: &Path,
    sig: &syn::Signature,
    endpoint: Endpoint,
    required: bool,
    projection: Option<&Projection>,
) -> Result<TokenStream> {
    let Endpoint {
        name,
        method,
        mut aliases,
    } = endpoint;
    let mut args = vec![];
    let mut values = vec![];
    let mut setup = TokenStream::new();
    let target = if sig.receiver().is_some() {
        args.push(quote!(lib: &crate::models::LibraryConfig, app_data_dir: &std::path::Path));
        quote!(crate::utils::paths::library_catalog(lib, app_data_dir).#method)
    } else {
        let (ty, id) = if required {
            (quote!(&str), quote!(Some(library_id)))
        } else {
            (quote!(Option<&str>), quote!(library_id))
        };
        args.push(quote!(app_data_dir: &std::path::Path, config: &crate::models::AppConfig, library_id: #ty));
        setup = quote!(let library = crate::services::library_service::LibraryService::resolve_library(#id, config)?;);
        quote!(#path::#method)
    };
    for arg in &sig.inputs {
        if matches!(arg, syn::FnArg::Receiver(_)) {
            continue;
        }
        let (id, ty) = parameter(arg)?;
        let injected = match id.to_string().as_str() {
            "sidecar_root" => quote!(&crate::utils::paths::library_sidecar_path(
                &library,
                app_data_dir
            )),
            "library_root" => quote!(&crate::utils::paths::library_root_path(
                &library,
                app_data_dir
            )),
            "recorded_at_ms" | "now_ms" => quote!(crate::utils::unix_epoch_millis()),
            "locator_json" => {
                args.push(quote!(locator: &serde_json::Value));
                quote!(&serde_json::to_string(locator)?)
            }
            _ => {
                let key = aliases.remove(id).unwrap_or_else(|| id.clone());
                let ty = model_type(ty);
                args.push(quote!(#key: #ty));
                quote!(#key)
            }
        };
        values.push(injected);
    }
    if let Some(unused) = aliases.keys().next() {
        return Err(Error::new(unused.span(), "unknown service argument"));
    }
    let ReturnType::Type(_, ty) = &sig.output else {
        return Err(Error::new(method.span(), "expected Result"));
    };
    let result = inner(ty)?;
    let (output, body) = project(result, projection)?;
    Ok(quote! {
        #[allow(clippy::too_many_arguments)]
        pub async fn #name(#(#args),*) -> Result<#output,crate::error::AppError> {
            #setup
            let result = #target(#(#values),*).await?;
            Ok(#body)
        }
    })
}

// Core uses both imported names and crate::models::... in its signatures.
fn model_type(ty: &Type) -> TokenStream {
    if let Type::Path(p) = ty {
        if p.path.segments.first().is_some_and(|s| s.ident == "crate") {
            let tail = p.path.segments.iter().skip(1);
            return quote!(my_reader_core #(::#tail)*);
        }
    }
    quote!(#ty)
}

fn project(ty: &Type, projection: Option<&Projection>) -> Result<(TokenStream, TokenStream)> {
    let name = type_name(ty).ok();
    let container = name.filter(|n| *n == "Vec" || *n == "Option");
    let item = if container.is_some() { inner(ty)? } else { ty };
    if let Some(Projection {
        model,
        dto,
        project,
    }) = projection
    {
        if type_name(item).is_ok_and(|t| t == model) {
            return Ok(match container {
                Some(n) if n == "Vec" => (
                    quote!(Vec<#dto>),
                    quote!(result.into_iter().map(|value|#project(&library.id,value)).collect()),
                ),
                Some(_) => (
                    quote!(Option<#dto>),
                    quote!(result.map(|value|#project(&library.id,value))),
                ),
                None => (quote!(#dto), quote!(#project(&library.id,result))),
            });
        }
    }
    Ok((model_type(ty), quote!(result)))
}
