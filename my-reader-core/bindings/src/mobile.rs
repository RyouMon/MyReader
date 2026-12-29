use proc_macro2::{Ident, TokenStream};
use quote::quote;
use std::collections::HashMap;
use syn::{
    parenthesized, parse::ParseStream, Error, Expr, FnArg, Path, Result, ReturnType, Signature,
    Token, Type,
};

use crate::{
    keyword, parameter, type_name,
    wire::{inner, Direction, Mapping},
    Endpoint, Source,
};

struct Receiver {
    args: TokenStream,
    value: Expr,
}

struct Service {
    path: Path,
    receiver: Option<Receiver>,
    aliases: HashMap<Ident, Ident>,
    output: Option<Type>,
    map: Mapping,
}

#[derive(PartialEq)]
enum Mode {
    Async,
    Sync,
    Plain,
}

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let source = Source::parse(input)?;
    let module = keyword(input, "module");
    if module {
        input.parse::<Ident>()?;
    }
    let path: Path = input.parse()?;
    input.parse::<Token![;]>()?;
    let mut service = Service {
        path,
        receiver: None,
        aliases: HashMap::new(),
        output: None,
        map: Mapping::default(),
    };
    let mut output = source.dependency.clone();
    while !input.is_empty() {
        if keyword(input, "receiver") {
            input.parse::<Ident>()?;
            let args;
            parenthesized!(args in input);
            input.parse::<Token![=>]>()?;
            service.receiver = Some(Receiver {
                args: args.parse()?,
                value: input.parse()?,
            });
            input.parse::<Token![;]>()?;
        } else if keyword(input, "rename") {
            input.parse::<Ident>()?;
            let from = input.parse()?;
            input.parse::<Token![=>]>()?;
            service.aliases.insert(from, input.parse()?);
            input.parse::<Token![;]>()?;
        } else if keyword(input, "returns") {
            input.parse::<Ident>()?;
            service.output = Some(input.parse()?);
            input.parse::<Token![;]>()?;
        } else if keyword(input, "map") || keyword(input, "direct") {
            service.map.read(input)?;
        } else {
            let mode = if keyword(input, "sync") {
                input.parse::<Ident>()?;
                Mode::Sync
            } else if keyword(input, "plain") {
                input.parse::<Ident>()?;
                Mode::Plain
            } else {
                Mode::Async
            };
            let endpoint = Endpoint::parse(input)?;
            let method = if module {
                source
                    .ast
                    .items
                    .iter()
                    .find_map(|item| match item {
                        syn::Item::Fn(f)
                            if f.sig.ident == endpoint.method && crate::public(&f.vis) =>
                        {
                            Some(&f.sig)
                        }
                        _ => None,
                    })
                    .ok_or_else(|| {
                        Error::new(endpoint.method.span(), "missing public Core function")
                    })?
            } else {
                source.method(
                    &service.path.segments.last().unwrap().ident,
                    &endpoint.method,
                )?
            };
            output.extend(service.generate(endpoint, method, mode)?);
        }
    }
    Ok(output)
}

impl Service {
    fn generate(
        &self,
        endpoint: Endpoint,
        signature: &Signature,
        mode: Mode,
    ) -> Result<TokenStream> {
        let Endpoint {
            name,
            method,
            mut aliases,
        } = endpoint;
        let mut args = Vec::new();
        let mut values = Vec::new();
        let path = &self.path;
        let mut target = quote!(#path::#method);
        for (i, arg) in signature.inputs.iter().enumerate() {
            if let Some(receiver) = self.receiver.as_ref().filter(|_| i == 0) {
                let more = &receiver.args;
                if !more.is_empty() {
                    args.push(more.clone());
                }
                let expr = &receiver.value;
                if matches!(arg, FnArg::Receiver(_)) {
                    target = quote!((#expr).#method);
                } else {
                    values.push(quote!(#expr));
                }
                continue;
            }
            let (id, ty) = parameter(arg)?;
            let param = aliases
                .remove(id)
                .or_else(|| self.aliases.get(id).cloned())
                .unwrap_or_else(|| id.clone());
            let conversion =
                self.map
                    .convert(ty, Direction::Input, &param.to_string(), quote!(#param))?;
            let wire = conversion.ty;
            args.push(quote!(#param: #wire));
            values.push(conversion.value);
        }
        if let Some(unused) = aliases.keys().next() {
            return Err(Error::new(
                unused.span(),
                format!("unknown argument {unused} on {method}"),
            ));
        }
        let mut call = quote!(#target(#(#values),*));
        if signature.asyncness.is_some() {
            if mode != Mode::Async {
                return Err(Error::new(
                    name.span(),
                    "an async service needs an async export",
                ));
            }
            call = quote!(#call.await);
        }
        let result = match &signature.output {
            ReturnType::Default => syn::parse_quote!(()),
            ReturnType::Type(_, ty) => *ty.clone(),
        };
        let fallible = type_name(&result).is_ok_and(|name| name == "Result");
        let result = if fallible {
            if mode == Mode::Plain {
                return Err(Error::new(
                    name.span(),
                    "fallible services require a Result export",
                ));
            }
            inner(&result)?
        } else {
            &result
        };
        let value = if fallible {
            quote!(output)
        } else {
            call.clone()
        };
        let (ty, body, direct) = if let Some(ty) = &self.output {
            (quote!(#ty), quote!(#value.into()), false)
        } else {
            let item = self
                .map
                .convert(result, Direction::Output, "result", value)?;
            (item.ty, item.value, item.identity)
        };
        let result = if mode == Mode::Plain {
            quote!(#ty)
        } else {
            quote!(Result<#ty,crate::CoreFfiError>)
        };
        let mut body = if fallible {
            let map = (!direct).then(|| quote!(.map(|output| #body)));
            quote!(#call.map_err(crate::CoreFfiError::from_core) #map)
        } else if mode == Mode::Plain {
            body
        } else {
            quote!(Ok(#body))
        };
        let mut attrs = quote!(#[uniffi::export]);
        let mut async_token = TokenStream::new();
        if mode == Mode::Async {
            attrs = quote!(#[uniffi::export(async_runtime="tokio")]);
            async_token = quote!(async);
            if signature.asyncness.is_none() {
                body = quote! {
                    tokio::task::spawn_blocking(move || #body)
                        .await.map_err(|error| crate::CoreFfiError::core(error.to_string()))?
                };
            }
        }
        Ok(quote! {
            #attrs
            #[allow(clippy::too_many_arguments)]
            pub #async_token fn #name(#(#args),*) -> #result { #body }
        })
    }
}
