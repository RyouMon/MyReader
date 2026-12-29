use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{parse::ParseStream, Error, Result, Signature, Token, Type};

use crate::{keyword, parameter, type_name, wire::inner, Endpoint, Source};

#[derive(Clone, Copy, PartialEq)]
enum Context {
    Config,
    Plain,
    Snapshot,
    Persist,
    Library,
    Register,
    Book,
}

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let source = Source::read(input, "../../my-reader/src-tauri/src")?;
    commands(input, source)
}

pub(super) fn commands(input: ParseStream, source: Source) -> Result<TokenStream> {
    let service: Ident = input.parse()?;
    input.parse::<Token![;]>()?;
    let key: Ident = input.parse()?;
    if key != "context" {
        return Err(Error::new(key.span(), "expected context"));
    }
    let kind: Ident = input.parse()?;
    let context = match kind.to_string().as_str() {
        "plain" => Context::Plain,
        "snapshot" => Context::Snapshot,
        "persist" => Context::Persist,
        "config" => Context::Config,
        "library" => Context::Library,
        "register" => Context::Register,
        "book" => Context::Book,
        _ => return Err(Error::new(kind.span(), "unknown desktop command context")),
    };
    input.parse::<Token![;]>()?;
    let mut output = source.dependency.clone();
    while !input.is_empty() {
        let push = keyword(input, "push");
        let required = keyword(input, "required");
        if push || required {
            let modifier: Ident = input.parse()?;
            if push && !matches!(context, Context::Library | Context::Register)
                || required && context != Context::Book
            {
                return Err(Error::new(
                    modifier.span(),
                    "push requires library or register context and required requires book context",
                ));
            }
        }
        if context == Context::Persist {
            output.extend(persist(input, &service, &source)?);
            continue;
        }
        let endpoint = Endpoint::parse(input)?;
        let signature = source.method(&service, &endpoint.method)?;
        output.extend(context.generate(&service, signature, endpoint, push, required)?);
    }
    Ok(output)
}

impl Context {
    fn generate(
        self,
        service: &Ident,
        sig: &Signature,
        endpoint: Endpoint,
        push: bool,
        required: bool,
    ) -> Result<TokenStream> {
        let Endpoint {
            name,
            method,
            mut aliases,
        } = endpoint;
        let mut args = Vec::new();
        let mut setup = TokenStream::new();
        let runtime = if matches!(self, Self::Plain | Self::Snapshot) {
            None
        } else {
            args.push(quote!(app: tauri::AppHandle<R>));
            if self != Self::Library
                || sig
                    .inputs
                    .iter()
                    .filter_map(|arg| parameter(arg).ok())
                    .any(|(name, _)| name == "app_data_dir" || name == "config_path")
            {
                setup.extend(
                    quote!(let app_data_dir = crate::commands::common::app_data_dir(&app)?;),
                );
            }
            Some(quote!(<R: tauri::Runtime>))
        };
        if !matches!(self, Self::Config | Self::Plain) {
            args.push(quote!(state: tauri::State<'_, crate::commands::AppState>));
            setup.extend(quote!(let config = crate::commands::common::config_snapshot(&state);));
        }
        if self == Self::Book {
            let ty = if required {
                quote!(String)
            } else {
                quote!(Option<String>)
            };
            args.push(quote!(library_id: #ty));
        }
        if self == Self::Book || (push && self == Self::Library) {
            let id = if required {
                quote!(Some(&library_id))
            } else {
                quote!(library_id.as_deref())
            };
            setup.extend(quote!(let library = crate::services::library_service::LibraryService::resolve_library(#id, &config)?;));
        }
        let mut values = match self {
            Self::Config => vec![quote!(&crate::config::config_path(&app_data_dir))],
            Self::Book => vec![quote!(&library), quote!(&app_data_dir)],
            _ => Vec::new(),
        };
        let mut target = quote!(#service::#method);
        for param in sig.inputs.iter().skip(values.len()) {
            if matches!(param, syn::FnArg::Receiver(_)) && self == Self::Library {
                args.push(quote!(service: tauri::State<'_, #service>));
                target = quote!(service.#method);
                continue;
            }
            let (key, ty) = parameter(param)?;
            if let Some(value) = self.injected(key, ty) {
                values.push(value);
                continue;
            }
            let arg = aliases.remove(key).unwrap_or_else(|| key.clone());
            let (owned, value) = argument(&arg, ty)?;
            args.push(quote!(#arg: #owned));
            values.push(if push && self == Self::Library && key == "library_id" {
                quote!(Some(&library.id))
            } else {
                value
            });
        }
        if let Some(unused) = aliases.keys().next() {
            return Err(Error::new(unused.span(), "unknown service argument"));
        }
        let mut output = sig.output.clone();
        let mode = sig.asyncness;
        let wait = mode.map(|_| quote!(.await));
        let mut call = quote!(#target(#(#values),*) #wait);
        if self == Self::Snapshot {
            let syn::ReturnType::Type(_, ty) = &output else {
                return Err(Error::new(
                    method.span(),
                    "a snapshot query must return data",
                ));
            };
            output = syn::parse_quote!(-> Result<#ty,crate::error::AppError>);
            call = quote!(Ok(#call));
        }
        let body = if self == Self::Register {
            // The platform owns locking, grants and persistence. Keep these inside
            // the operation wrapper, including the order of successful side effects.
            quote!(register_library(&app, &state, #push, async |app_data_dir, config| #call).await)
        } else if push {
            quote! {
                #setup
                let result = #call;
                if result.is_ok() {
                    crate::commands::common::schedule_sidecar_push(&app, &library.id);
                }
                result
            }
        } else {
            quote! { #setup #call }
        };
        let operation = if mode.is_some() {
            quote!((async { #body }).await)
        } else {
            quote!((|| { #body })())
        };
        Ok(quote! {
            #[tauri::command]
            #[allow(clippy::too_many_arguments)]
            pub #mode fn #name #runtime(#(#args),*) #output {
                let started = std::time::Instant::now();
                let outcome: Result<_, crate::error::AppError> = #operation;
                let elapsed_ms = started.elapsed().as_millis() as u64;
                if outcome.is_err() {
                    tracing::error!(command = stringify!(#name), elapsed_ms, "IPC command failed");
                } else {
                    tracing::debug!(command = stringify!(#name), elapsed_ms, "IPC command succeeded");
                }
                outcome
            }
        })
    }

    fn injected(self, key: &Ident, ty: &Type) -> Option<TokenStream> {
        if self == Self::Register && key == "recorded_at_ms" {
            return Some(quote!(crate::commands::common::unix_epoch_millis()));
        }
        let Type::Reference(reference) = ty else {
            return None;
        };
        let kind = type_name(&reference.elem).ok()?.to_string();
        match (self, key.to_string().as_str(), kind.as_str()) {
            (Self::Library | Self::Register, "app", "AppHandle") => Some(quote!(&app)),
            (Self::Library, "app_data_dir", "Path") => Some(quote!(&app_data_dir)),
            (Self::Library | Self::Snapshot, "config", "AppConfig") => Some(quote!(&config)),
            (Self::Library, "config_path", "Path") => {
                Some(quote!(&crate::config::config_path(&app_data_dir)))
            }
            (Self::Register, "app_data_dir", "Path") => Some(quote!(app_data_dir)),
            (Self::Register, "config", "AppConfig") => Some(quote!(config)),
            _ => None,
        }
    }
}

pub(crate) fn argument(name: &Ident, ty: &Type) -> Result<(TokenStream, TokenStream)> {
    if let Type::Reference(reference) = ty {
        let element = &reference.elem;
        if let Type::Slice(slice) = &**element {
            let item = &slice.elem;
            return Ok((quote!(Vec<#item>), quote!(&#name)));
        }
        return match type_name(element)?.to_string().as_str() {
            "str" => Ok((quote!(String), quote!(&#name))),
            "Value" => Ok((quote!(crate::models::JsonAny), quote!(&#name.0))),
            _ => Ok((quote!(#element), quote!(&#name))),
        };
    }
    if type_name(ty)? == "Option" {
        if let Type::Reference(reference) = inner(ty)? {
            if type_name(&reference.elem)? == "str" {
                return Ok((quote!(Option<String>), quote!(#name.as_deref())));
            }
            let item = &reference.elem;
            return Ok((quote!(Option<#item>), quote!(#name.as_ref())));
        }
    }
    Ok((quote!(#ty), quote!(#name)))
}

// Mutations keep the existing nested input shape and field-specific trimming.
// The config path and writable snapshot are never taken from an IPC payload.
fn persist(input: ParseStream, service: &Ident, source: &Source) -> Result<TokenStream> {
    let mut trim = std::collections::HashSet::<Ident>::new();
    let form = if keyword(input, "form") {
        input.parse::<Ident>()?;
        let name: Ident = input.parse()?;
        let fields;
        syn::parenthesized!(fields in input);
        trim.extend(fields.parse_terminated(|i| i.parse::<Ident>(), Token![,])?);
        Some(name)
    } else {
        None
    };
    let Endpoint {
        name,
        method,
        mut aliases,
    } = Endpoint::parse(input)?;
    let sig = source.method(service, &method)?;
    let mut fields = vec![];
    let mut values = vec![];
    for param in &sig.inputs {
        let (key, ty) = parameter(param)?;
        if key == "config_path" {
            values.push(quote!(&config_path));
        } else if key == "config" {
            values.push(quote!(config));
        } else {
            let field = aliases.remove(key).unwrap_or_else(|| key.clone());
            let (owned, value) = argument(&field, ty)?;
            let trimmed = trim.remove(&field);
            fields.push(quote!(#field: #owned));
            values.push(if form.is_none() {
                value
            } else if type_name(ty).is_ok_and(|name| name == "Option") {
                let normalize = trimmed.then(|| quote!(.map(str::trim)));
                quote!(input.#field.as_deref() #normalize)
            } else if trimmed {
                quote!(input.#field.trim())
            } else {
                quote!(&input.#field)
            });
        }
    }
    if let Some(unused) = aliases.keys().chain(&trim).next() {
        return Err(Error::new(unused.span(), "unknown input field"));
    }
    let mut definition = TokenStream::new();
    let args = if let Some(ty) = form {
        definition = quote! {
            #[derive(Debug, serde::Deserialize, specta::Type)]
            #[serde(rename_all = "camelCase")]
            pub struct #ty { #(pub #fields,)* }
        };
        quote!(input: #ty)
    } else {
        quote!(#(#fields),*)
    };
    let output = &sig.output;
    Ok(quote! {
        #definition
        #[tauri::command]
        pub fn #name<R:tauri::Runtime>(app:tauri::AppHandle<R>, state:tauri::State<'_,crate::commands::AppState>, #args) #output {
            let config_path = crate::config::config_path(&crate::commands::common::app_data_dir(&app)?);
            crate::commands::common::with_config_mut(&state,|config|#service::#method(#(#values),*))
        }
    })
}
