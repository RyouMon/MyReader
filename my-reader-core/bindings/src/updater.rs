//! The desktop updater owns installation and supplies the clock. Only Core
//! operations returning a snapshot can be forwarded through this interface.
use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{parse::ParseStream, Error, FnArg, Result, ReturnType, Token};

use crate::{parameter, type_name, wire::inner, Endpoint, Source};

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let source = Source::parse(input)?;
    let service: Ident = input.parse()?;
    input.parse::<Token![;]>()?;
    let mut output = source.dependency.clone();
    while !input.is_empty() {
        let Endpoint {
            name,
            method,
            mut aliases,
        } = Endpoint::parse(input)?;
        let signature = source.method(&service, &method)?;
        if !matches!(signature.inputs.first(), Some(FnArg::Receiver(_))) {
            return Err(Error::new(
                method.span(),
                "expected updater instance method",
            ));
        }
        let mut args = Vec::new();
        let mut values = Vec::new();
        for param in signature.inputs.iter().skip(1) {
            let (key, ty) = parameter(param)?;
            if key == "now_ms" {
                values.push(quote!(crate::commands::common::unix_epoch_millis()));
            } else {
                let arg = aliases.remove(key).unwrap_or_else(|| key.clone());
                args.push(quote!(#arg: #ty));
                values.push(quote!(#arg));
            }
        }
        if let Some(key) = aliases.keys().next() {
            return Err(Error::new(key.span(), "unknown updater argument"));
        }
        let ReturnType::Type(_, result) = &signature.output else {
            return Err(Error::new(method.span(), "missing updater snapshot"));
        };
        let fallible = type_name(result)? == "Result";
        let snapshot = if fallible { inner(result)? } else { result };
        if type_name(snapshot)? != "AppUpdateSnapshot" {
            return Err(Error::new(
                method.span(),
                "only update snapshots may be exported",
            ));
        }
        let wait = signature.asyncness.map(|_| quote!(.await));
        let check = fallible.then(|| quote!(?));
        output.extend(quote! {
            #[tauri::command]
            pub async fn #name<R: tauri::Runtime>(
                app: tauri::AppHandle<R>,
                updater: tauri::State<'_, DesktopAppUpdater>,
                #(#args,)*
            ) -> Result<#snapshot, crate::error::AppError> {
                Ok(updater.get(&app).await?.#method(#(#values),*) #wait #check)
            }
        });
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use syn::parse::Parser;

    #[test]
    fn update_commands_use_the_platform_clock_and_exclude_installer_paths() {
        let call = r#""services/app_update/mod.rs"; AppUpdateService;"#;
        let generated = super::expand
            .parse_str(&format!(
                "{call}
            get_app_update = snapshot;
            check_app_update = check;
            download_app_update = download;
            set_app_update_preferences = set_preferences;
        "
            ))
            .unwrap();
        let file: syn::File = syn::parse2(generated).unwrap();
        let arities: Vec<_> = file
            .items
            .into_iter()
            .filter_map(|item| match item {
                syn::Item::Fn(f) => Some(f.sig.inputs.len()),
                _ => None,
            })
            .collect();
        // Only 'manual' and the two user preferences are supplied by JavaScript.
        assert_eq!(arities, [2, 3, 2, 4]);
        assert!(super::expand
            .parse_str(&format!("{call} leak = installer_path;"))
            .is_err());
    }
}
