//! Shared config-only operations. The adapters supply their own config view.
//! Keep the two historical names together, never copy the service signatures.
use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{
    parse::{ParseStream, Parser},
    Error, Result, ReturnType,
};

use crate::{desktop::argument, mobile, parameter, type_name, wire::inner, Source};

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let target: Ident = input.parse()?;
    let domain: Ident = input.parse()?;
    let desktop = target == "desktop";
    if !desktop && target != "mobile" {
        return Err(Error::new(target.span(), "expected desktop or mobile"));
    }
    let mut output = TokenStream::new();
    macro_rules! bind {
        ($file:literal, $service:ident, $method:ident, $desktop:ident, $mobile:ident) => {
            output.extend(query(
                desktop,
                $file,
                &domain,
                &syn::parse_quote!($service),
                &syn::parse_quote!($method),
                &syn::parse_quote!($desktop),
                &syn::parse_quote!($mobile),
            )?);
        };
    }
    match domain.to_string().as_str() {
        "tts" => {
            output.extend(quote!(
                use my_reader_core::models::{
                    TtsModelVoices, TtsPlaybackPreferences, TtsProviderCapabilities,
                    TtsSelectionUsage,
                };
            ));
            bind!(
                "services/tts.rs",
                TtsService,
                get_config,
                get_tts_config,
                tts_get_config
            );
            bind!(
                "services/tts.rs",
                TtsService,
                set_playback_preferences,
                set_tts_playback_preferences,
                tts_set_playback
            );
            bind!(
                "services/tts.rs",
                TtsService,
                provider_capabilities,
                get_tts_provider_capabilities,
                tts_provider_capabilities
            );
            bind!(
                "services/tts/usage.rs",
                TtsService,
                change_usage,
                get_tts_change_usage,
                tts_change_usage
            );
        }
        "llm" => {
            bind!(
                "services/llm.rs",
                LlmService,
                get_config,
                get_llm_config,
                llm_get_config
            );
            bind!(
                "services/llm.rs",
                LlmService,
                select_profile,
                select_llm_profile,
                llm_select_profile
            );
        }
        _ => return Err(Error::new(domain.span(), "unknown configuration domain")),
    }
    Ok(output)
}

fn query(
    desktop: bool,
    file: &str,
    domain: &Ident,
    service: &Ident,
    method: &Ident,
    command: &Ident,
    ffi: &Ident,
) -> Result<TokenStream> {
    let path = quote!(my_reader_core::api::#domain::#service);
    if !desktop {
        return mobile::expand.parse2(quote! {
            #file;
            #path;
            direct TtsModelVoices, TtsPlaybackPreferences,TtsProviderCapabilities,TtsSelectionUsage;
            rename path => config_path;
            rename id => profile_id;
            #ffi = #method;
        });
    }
    let source = Source::parse.parse2(quote!(#file;))?;
    let sig = source.method(service, method)?;
    let mut args = Vec::new();
    let mut values = Vec::new();
    for arg in sig.inputs.iter().skip(1) {
        let (name, ty) = parameter(arg)?;
        let name = if name == "id" {
            syn::parse_quote!(profile_id)
        } else {
            name.clone()
        };
        let (owned, value) = argument(&name, ty)?;
        args.push(quote!(#name: #owned));
        values.push(value);
    }
    let ReturnType::Type(_, result) = &sig.output else {
        return Err(Error::new(method.span(), "expected a config query result"));
    };
    let result = inner(result)?;
    let wait = sig.asyncness.map(|_| quote!(.await));
    let call = quote!(#path::#method(&config_path, #(#values),*) #wait ?);
    let config = type_name(result).is_ok_and(|ty| ty == "TtsConfig" || ty == "LlmConfig");
    let mode = (!config || sig.asyncness.is_some()).then(|| quote!(async));
    let body = if config {
        quote!(config_dto(#call))
    } else {
        quote!(Ok(#call))
    };
    let dependency = &source.dependency;
    Ok(quote! {
        #dependency
        #[tauri::command]
        pub #mode fn #command<R:tauri::Runtime>(app:tauri::AppHandle<R>,#(#args),*) -> Result<#result,crate::error::AppError> {
            let config_path = crate::config::config_path(&crate::commands::common::app_data_dir(&app)?);
            #body
        }
    })
}
