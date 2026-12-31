//! Project a tagged Core enum into the existing flat UniFFI record. The
//! explicit field list is both an export allowlist and the wire field order.
use std::collections::HashMap;

use heck::ToLowerCamelCase;
use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{braced, parse::ParseStream, Error, Fields, Item, LitStr, Result, Token, Type};

use crate::{public, type_name, wire::inner, Source};

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let source = Source::parse(input)?;
    let mode: Ident = input.parse()?;
    if mode != "input" && mode != "both" {
        return Err(Error::new(mode.span(), "expected input or both"));
    }
    let name: Ident = input.parse()?;
    let label: LitStr = input.parse()?;
    let fields;
    braced!(fields in input);
    let ordered = fields.parse_terminated(|p| p.parse::<Ident>(), Token![,])?;
    let model = source
        .ast
        .items
        .iter()
        .find_map(|item| match item {
            Item::Enum(model) if model.ident == name && public(&model.vis) => Some(model),
            _ => None,
        })
        .ok_or_else(|| Error::new(name.span(), "missing public Core enum"))?;

    // A field is required on the wire only when non-optional in every variant.
    let mut shape: HashMap<&Ident, (&Type, usize)> = HashMap::new();
    for variant in &model.variants {
        let Fields::Named(named) = &variant.fields else {
            return Err(Error::new_spanned(variant, "expected named variant fields"));
        };
        for field in &named.named {
            let id = field.ident.as_ref().unwrap();
            if !ordered.iter().any(|allowed| allowed == id) {
                return Err(Error::new(id.span(), format!("unlisted field {name}.{id}")));
            }
            let optional = type_name(&field.ty)? == "Option";
            let ty = if optional {
                inner(&field.ty)?
            } else {
                &field.ty
            };
            let (existing, count) = shape.entry(id).or_insert((ty, 0));
            if type_name(existing)? != type_name(ty)? {
                return Err(Error::new(
                    id.span(),
                    format!("inconsistent type for {name}.{id}"),
                ));
            }
            *count += usize::from(!optional);
        }
    }
    let mut definitions = Vec::new();
    for id in &ordered {
        if id == "kind" {
            definitions.push(quote!(pub kind: String));
            continue;
        }
        let (ty, count) = shape
            .get(id)
            .ok_or_else(|| Error::new(id.span(), "unknown field"))?;
        definitions.push(if *count == model.variants.len() {
            quote!(pub #id: #ty)
        } else {
            quote!(pub #id: Option<#ty>)
        });
    }

    let mut lift = Vec::new();
    let mut lower = Vec::new();
    for variant in &model.variants {
        let tag = &variant.ident;
        let kind = tag.to_string().to_lower_camel_case();
        let mut names = Vec::new();
        let mut input_fields = Vec::new();
        let mut output_fields = Vec::new();
        for field in &variant.fields {
            let id = field.ident.as_ref().unwrap();
            names.push(id);
            let ty = type_name(&field.ty)?;
            if ty == "Option" || shape[id].1 == model.variants.len() {
                input_fields.push(quote!(#id: value.#id));
                output_fields.push(quote!(#id));
            } else {
                let key = id.to_string().to_lower_camel_case();
                input_fields.push(match ty.to_string().as_str() {
                    "String" => quote!(#id: crate::types::required_string(value.#id, #key)?),
                    "bool" => quote!(#id: value.#id.unwrap_or(false)),
                    _ => {
                        return Err(Error::new(
                            ty.span(),
                            "missing variant field default policy",
                        ))
                    }
                });
                output_fields.push(quote!(#id: Some(#id)));
            }
        }
        lift.push(quote!(#kind => Ok(Self::#tag { #(#input_fields,)* })));
        let absent = ordered
            .iter()
            .filter(|id| *id != "kind" && !names.contains(id));
        lower.push(quote! {
            my_reader_core::models::#name::#tag { #(#names,)* } => Self {
                kind: #kind.into(), #(#output_fields,)* #(#absent: None,)*
            }
        });
    }
    let output = (mode == "both").then(|| {
        quote! {
            impl From<my_reader_core::models::#name> for #name {
                fn from(value: my_reader_core::models::#name) -> Self {
                    match value { #(#lower,)* }
                }
            }
        }
    });
    let dependency = source.dependency;
    Ok(quote! {
        #dependency
        #[derive(Debug, Clone, uniffi::Record)]
        pub struct #name { #(#definitions,)* }
        impl TryFrom<#name> for my_reader_core::models::#name {
            type Error = crate::CoreFfiError;
            fn try_from(value: #name) -> Result<Self, Self::Error> {
                match value.kind.as_str() {
                    #(#lift,)*
                    kind => Err(crate::CoreFfiError::core(format!("Unsupported {} type: {kind}", #label))),
                }
            }
        }
        #output
    })
}

#[cfg(test)]
mod tests {
    use syn::parse::Parser;

    #[test]
    fn input_credentials_do_not_gain_a_reverse_conversion() {
        let output = super::expand
            .parse_str(
                r#""models/storage.rs"; input RemoteCredential "credential" {
                    kind, password, access_token, access_key_id, secret_access_key, session_token
                }"#,
            )
            .unwrap();
        let file: syn::File = syn::parse2(output).unwrap();
        let conversions: Vec<_> = file
            .items
            .iter()
            .filter_map(|item| match item {
                syn::Item::Impl(block) => {
                    Some(block.trait_.as_ref()?.1.segments.last()?.ident.to_string())
                }
                _ => None,
            })
            .collect();
        assert_eq!(conversions, ["TryFrom"]);
    }

    #[test]
    fn new_core_credential_fields_require_an_explicit_wire_decision() {
        let missing = super::expand
            .parse_str(
                r#""models/storage.rs"; input RemoteCredential "credential" {
                kind, password, access_token, access_key_id, secret_access_key
            }"#,
            )
            .unwrap_err();
        assert!(missing
            .to_string()
            .contains("unlisted field RemoteCredential.session_token"));

        let extra = super::expand
            .parse_str(
                r#""models/storage.rs"; input RemoteCredential "credential" {
                kind, password, access_token, access_key_id, secret_access_key, session_token,
                refresh_token
            }"#,
            )
            .unwrap_err();
        assert!(extra.to_string().contains("unknown field"));
    }
}
