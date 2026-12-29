//! Tauri, Specta and mock IPC share this entry point. The allowlist is at
//! module level. Only explicit commands inside those modules are registered.
use std::collections::HashSet;

use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{
    parse::{ParseStream, Parser},
    Error, Item, Result, Token,
};

use crate::{desktop, public, shared, Source};

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let mut dependencies = TokenStream::new();
    let mut commands = Vec::new();
    let mut names = HashSet::new();
    while !input.is_empty() {
        let module: Ident = input.parse()?;
        let file = format!("commands/{module}.rs");
        let source = (|i: ParseStream| Source::read(i, "../../my-reader/src-tauri/src"))
            .parse2(quote!(#file;))?;
        dependencies.extend(source.dependency);
        for item in source.ast.items {
            for (name, generic) in commands_in(item)? {
                if !names.insert(name.clone()) {
                    return Err(Error::new(
                        name.span(),
                        format!("duplicate IPC command {name}"),
                    ));
                }
                let runtime = generic.then(|| quote!(::<R>));
                commands.push(quote!(commands::#module::#name #runtime));
            }
        }
        if !input.is_empty() {
            input.parse::<Token![,]>()?;
        }
    }
    Ok(quote!({
        #dependencies
        tauri_specta::collect_commands![#(#commands),*]
    }))
}

fn command(item: Item) -> Option<(Ident, bool)> {
    let Item::Fn(f) = item else { return None };
    let exported = f.attrs.iter().any(|attr| {
        attr.path()
            .segments
            .iter()
            .map(|s| s.ident.to_string())
            .eq(["tauri", "command"])
    });
    (public(&f.vis) && exported).then_some((f.sig.ident, !f.sig.generics.params.is_empty()))
}

pub(super) fn functions(tokens: TokenStream) -> Result<Vec<(Ident, bool)>> {
    Ok(syn::parse2::<syn::File>(tokens)?
        .items
        .into_iter()
        .filter_map(command)
        .collect())
}

pub(super) fn commands_in(item: Item) -> Result<Vec<(Ident, bool)>> {
    let Item::Macro(item) = item else {
        return Ok(command(item).into_iter().collect());
    };
    let path = &item.mac.path;
    if !path
        .segments
        .first()
        .is_some_and(|s| s.ident == "my_reader_bindings")
    {
        return Ok(vec![]);
    }
    match path.segments.last().unwrap().ident.to_string().as_str() {
        "desktop_service" => functions(desktop::expand.parse2(item.mac.tokens)?),
        "shared_api" => shared::registered.parse2(item.mac.tokens),
        _ => Err(Error::new_spanned(path, "unknown command source")),
    }
}
