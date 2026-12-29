//! Commands calling Core directly can inject the config path or an updater instance.
//! Never expose a desktop configuration path as an IPC parameter.
use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{
    parse::{ParseStream, Parser},
    Error, Result, ReturnType, Type,
};

use crate::{desktop::argument, parameter, type_name, wire::inner, Endpoint, Source};

pub fn commands(
    file: &str,
    path: &TokenStream,
    service: &Ident,
    methods: TokenStream,
    updater: bool,
) -> Result<TokenStream> {
    let source = Source::parse.parse2(quote!(#file;))?;
    let mut output = source.dependency.clone();
    let read = |input: ParseStream| {
        while !input.is_empty() {
            let endpoint = Endpoint::parse(input)?;
            let sig = source.method(service, &endpoint.method)?;
            output.extend(command(path, sig, endpoint, updater)?);
        }
        Ok(output)
    };
    read.parse2(methods)
}

fn command(
    path: &TokenStream,
    sig: &syn::Signature,
    endpoint: Endpoint,
    updater: bool,
) -> Result<TokenStream> {
    let Endpoint {
        name: command,
        mut aliases,
        ..
    } = endpoint;
    let method = &sig.ident;
    let mut args = Vec::new();
    let mut values = Vec::new();
    let mut setup = TokenStream::new();
    let mut runtime = TokenStream::new();
    let mut target = quote!(#path::#method);
    if updater {
        if sig.receiver().is_none() {
            return Err(Error::new(
                method.span(),
                "expected updater instance method",
            ));
        }
        runtime = quote!(<R:tauri::Runtime>);
        args.push(quote!(app: tauri::AppHandle<R>, updater: tauri::State<'_, DesktopAppUpdater>));
        target = quote!(updater.get(&app).await?.#method);
    }
    for (index, arg) in sig.inputs.iter().enumerate().skip(usize::from(updater)) {
        let (key, ty) = parameter(arg)?;
        if updater && key == "now_ms" {
            values.push(quote!(crate::commands::common::unix_epoch_millis()));
            continue;
        }
        if let Type::Reference(reference) = ty {
            if type_name(&reference.elem).is_ok_and(|id| id == "Path") {
                if index != 0 || (key != "path" && key != "config_path") {
                    return Err(Error::new(
                        key.span(),
                        "filesystem paths require a platform adapter",
                    ));
                }
                runtime = quote!(<R:tauri::Runtime>);
                args.push(quote!(app:tauri::AppHandle<R>));
                setup = quote!(let config_path = crate::config::config_path(&crate::commands::common::app_data_dir(&app)?););
                values.push(quote!(&config_path));
                continue;
            }
        }
        let name = aliases.remove(key).unwrap_or_else(|| key.clone());
        let (owned, value) = argument(&name, ty)?;
        args.push(quote!(#name: #owned));
        values.push(value);
    }
    if let Some(unused) = aliases.keys().next() {
        return Err(Error::new(unused.span(), "unknown command argument"));
    }
    let result = match &sig.output {
        ReturnType::Default => syn::parse_quote!(()),
        ReturnType::Type(_, ty) => *ty.clone(),
    };
    let fallible = type_name(&result).is_ok_and(|name| name == "Result");
    let result = if fallible { inner(&result)? } else { &result };
    let wait = sig.asyncness.map(|_| quote!(.await));
    let check = fallible.then(|| quote!(?));
    if updater && !type_name(result).is_ok_and(|name| name == "AppUpdateSnapshot") {
        return Err(Error::new(
            method.span(),
            "only update snapshots may be exported",
        ));
    }
    let call = quote!(#target(#(#values),*) #wait #check);
    let config = type_name(result).is_ok_and(|ty| ty == "TtsConfig" || ty == "LlmConfig");
    let mode = (!config || sig.asyncness.is_some()).then(|| quote!(async));
    let body = if config {
        quote!(config_dto(#call))
    } else {
        quote!(Ok(#call))
    };
    Ok(quote! {
        #[tauri::command]
        pub #mode fn #command #runtime(#(#args),*) -> Result<#result,crate::error::AppError> {
            #setup
            #body
        }
    })
}
