//! Tauri, Specta and mock IPC share this entry point. The allowlist is at
//! module level. Only explicit commands inside those modules are registered.
use std::collections::HashSet;

use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{
    parse::{ParseStream, Parser},
    Error, Item, Result, Token,
};

use crate::{config, desktop, public, updater, Source};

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
            for cmd in commands_in(item)? {
                let name = cmd.sig.ident;
                if !names.insert(name.clone()) {
                    return Err(Error::new(
                        name.span(),
                        format!("duplicate IPC command {name}"),
                    ));
                }
                let runtime = (!cmd.sig.generics.params.is_empty()).then(|| quote!(::<R>));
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

pub(super) fn commands_in(item: Item) -> Result<Vec<syn::ItemFn>> {
    let items = match item {
        Item::Macro(item)
            if item
                .mac
                .path
                .segments
                .first()
                .is_some_and(|s| s.ident == "my_reader_bindings") =>
        {
            let tokens = item.mac.tokens;
            let expanded = match item
                .mac
                .path
                .segments
                .last()
                .unwrap()
                .ident
                .to_string()
                .as_str()
            {
                "desktop_service" => desktop::expand.parse2(tokens)?,
                "desktop_updater" => updater::expand.parse2(tokens)?,
                "config_queries" => config::expand.parse2(tokens)?,
                _ => return Err(Error::new_spanned(item.mac.path, "unknown command source")),
            };
            syn::parse2::<syn::File>(expanded)?.items
        }
        Item::Fn(f) => vec![Item::Fn(f)],
        _ => return Ok(vec![]),
    };
    Ok(items
        .into_iter()
        .filter_map(|item| match item {
            Item::Fn(f)
                if public(&f.vis)
                    && f.attrs.iter().any(|a| {
                        a.path()
                            .segments
                            .iter()
                            .map(|s| s.ident.to_string())
                            .eq(["tauri", "command"])
                    }) =>
            {
                Some(f)
            }
            _ => None,
        })
        .collect())
}
