//! Keep the String ABI of existing UniFFI custom types. Serde owns the spelling
//! of each tag, including explicit renames. Only the test exporter enumerates it.
use proc_macro2::TokenStream;
use quote::quote;
use syn::{parse::ParseStream, Error, Fields, Ident, Item, LitStr, Path, Result, Token};

use crate::{public, type_name, Source};

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let mut definitions = TokenStream::new();
    let mut entries = Vec::new();
    while !input.is_empty() {
        let source = Source::parse(input)?;
        definitions.extend(source.dependency.clone());
        while input.peek(Ident) {
            let mode: Ident = input.parse()?;
            let name: Ident = input.parse()?;
            let core: Path = if input.peek(Token![=]) {
                input.parse::<Token![=]>()?;
                input.parse()?
            } else {
                syn::parse_quote!(my_reader_core::models::#name)
            };
            let open = mode == "open";
            let label = match mode.to_string().as_str() {
                "input" | "both" => Some(input.parse::<LitStr>()?),
                "output" | "open" => None,
                _ => {
                    return Err(Error::new(
                        mode.span(),
                        "expected input, output, both or open",
                    ))
                }
            };
            input.parse::<Token![;]>()?;
            let variants = variants(&source, &name, open)?;
            definitions.extend(quote! {
                #[derive(Debug, Clone)]
                pub struct #name(pub String);
                uniffi::custom_newtype!(#name, String);
            });
            if let Some(label) = label {
                definitions.extend(quote! {
                    impl TryFrom<#name> for #core {
                        type Error = crate::CoreFfiError;
                        fn try_from(value: #name) -> Result<Self, Self::Error> {
                            serde_json::from_value(serde_json::Value::String(value.0.clone()))
                                .map_err(|_| crate::CoreFfiError::sync(format!(
                                    "Unsupported {}: {}", #label, value.0
                                )))
                        }
                    }
                });
            } else if open {
                definitions.extend(quote! {
                    impl From<#name> for #core {
                        fn from(value: #name) -> Self { value.0.into() }
                    }
                });
            }
            if mode != "input" {
                let tag = if open {
                    quote!(value.into())
                } else {
                    quote!(match serde_json::to_value(value) {
                        Ok(serde_json::Value::String(tag)) => tag,
                        _ => unreachable!("expected a string enum"),
                    })
                };
                definitions.extend(quote! {
                    impl From<#core> for #name {
                        fn from(value: #core) -> Self { Self(#tag) }
                    }
                });
            }
            let check_input = (mode != "output").then(|| {
                quote! {
                    assert_eq!(#core::try_from(#name(tag.clone())).unwrap(), variant);
                }
            });
            let check_output = (mode != "input").then(|| {
                quote! {
                    assert_eq!(#name::from(variant).0, tag);
                }
            });
            entries.push(quote! {
                (stringify!(#name), [#(#core::#variants),*].into_iter().map(|variant| {
                    let serde_json::Value::String(tag) = serde_json::to_value(&variant).unwrap()
                    else { panic!("expected a string enum: {}", stringify!(#name)) };
                    #check_input
                    #check_output
                    tag
                }).collect())
            });
        }
    }
    Ok(quote! {
        #definitions
        #[cfg(test)]
        fn mobile_string_enum_variants() -> Vec<(&'static str, Vec<String>)> {
            vec![#(#entries),*]
        }
    })
}

fn variants<'a>(source: &'a Source, name: &Ident, open: bool) -> Result<Vec<&'a Ident>> {
    let model = source
        .ast
        .items
        .iter()
        .find_map(|item| match item {
            Item::Enum(model) if model.ident == *name && public(&model.vis) => Some(model),
            _ => None,
        })
        .ok_or_else(|| Error::new(name.span(), "missing public Core enum"))?;
    let mut known = Vec::new();
    let mut unknown = false;
    for variant in &model.variants {
        match &variant.fields {
            Fields::Unit => known.push(&variant.ident),
            Fields::Unnamed(fields)
                if open
                    && variant.ident == "Unknown"
                    && fields.unnamed.len() == 1
                    && type_name(&fields.unnamed[0].ty)? == "String" =>
            {
                unknown = true
            }
            _ => {
                return Err(Error::new_spanned(
                    variant,
                    "expected a unit string variant",
                ))
            }
        }
    }
    if open != unknown || known.is_empty() {
        return Err(Error::new(
            name.span(),
            "open enums need known tags and Unknown(String)",
        ));
    }
    Ok(known)
}

#[cfg(test)]
mod tests {
    use syn::parse::Parser;

    #[test]
    fn string_adapters_reject_unknown_payloads_and_require_an_open_fallback() {
        for declaration in [
            r#""models/file_local_state.rs"; output FileLocalState;"#,
            r#""models/download.rs"; open DownloadTaskStatus;"#,
            r#""models/storage.rs"; output RemoteCredential;"#,
        ] {
            assert!(
                super::expand.parse_str(declaration).is_err(),
                "{declaration}"
            );
        }
    }
}
