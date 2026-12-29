use std::collections::{HashMap, HashSet};

use heck::ToLowerCamelCase;
use proc_macro2::{Ident, TokenStream};
use quote::{format_ident, quote};
use syn::{parse::ParseStream, Error, GenericArgument, PathArguments, Result, Token, Type};

use crate::{keyword, type_name};

#[derive(Default)]
pub struct Mapping {
    direct: HashSet<Ident>,
    aliases: HashMap<Ident, Ident>,
    parsers: HashMap<Ident, syn::Path>,
}

#[derive(Clone, Copy)]
pub enum Direction {
    Input,
    Output,
}

pub struct Conversion {
    pub ty: TokenStream,
    pub value: TokenStream,
    pub identity: bool,
}

impl Conversion {
    fn identity(ty: TokenStream, value: TokenStream) -> Self {
        Self {
            ty,
            value,
            identity: true,
        }
    }

    fn mapped(ty: TokenStream, value: TokenStream) -> Self {
        Self {
            ty,
            value,
            identity: false,
        }
    }
}

pub fn inner(ty: &Type) -> Result<&Type> {
    if let Type::Path(path) = ty {
        if let PathArguments::AngleBracketed(args) = &path.path.segments.last().unwrap().arguments {
            if let Some(GenericArgument::Type(first)) = args.args.first() {
                return Ok(first);
            }
        }
    }
    Err(Error::new_spanned(ty, "expected a type argument"))
}

impl Mapping {
    pub fn parse(input: ParseStream) -> Result<Self> {
        let mut map = Self::default();
        map.read(input)?;
        Ok(map)
    }
    pub fn read(&mut self, input: ParseStream) -> Result<()> {
        while keyword(input, "direct") || keyword(input, "map") {
            let kind: Ident = input.parse()?;
            if kind == "direct" {
                loop {
                    self.direct.insert(input.parse()?);
                    if !input.peek(Token![,]) {
                        break;
                    }
                    input.parse::<Token![,]>()?;
                }
            } else {
                let name: Ident = input.parse()?;
                input.parse::<Token![=>]>()?;
                self.aliases.insert(name.clone(), input.parse()?);
                if keyword(input, "via") {
                    input.parse::<Ident>()?;
                    self.parsers.insert(name, input.parse()?);
                }
            }
            input.parse::<Token![;]>()?;
        }
        Ok(())
    }

    // Apply the same wire policy to arguments, return values and nested record fields.
    pub fn convert(
        &self,
        ty: &Type,
        direction: Direction,
        field: &str,
        value: TokenStream,
    ) -> Result<Conversion> {
        use Direction::Input;
        if let Type::Reference(reference) = ty {
            let item = self.convert(&reference.elem, direction, field, value.clone())?;
            if type_name(&reference.elem).is_ok_and(|name| name == "Path") {
                return Ok(item);
            }
            if field == "locator" && type_name(&reference.elem).is_ok_and(|name| name == "str") {
                return Ok(Conversion::mapped(
                    quote!(ReaderLocatorJson),
                    quote!(&#value.0),
                ));
            }
            let v = item.value;
            return Ok(Conversion::mapped(item.ty, quote!(&#v)));
        }
        if let Type::Slice(slice) = ty {
            let elem = &slice.elem;
            return self.convert(&syn::parse_quote!(Vec<#elem>), direction, field, value);
        }
        if let Type::Tuple(tuple) = ty {
            if tuple.elems.is_empty() {
                return Ok(Conversion::identity(quote!(()), value));
            }
        }
        let name = type_name(ty)?;
        let input = matches!(direction, Input);
        let label = field.to_lower_camel_case();
        let result = match name.to_string().as_str() {
            _ if self.direct.contains(name) => Conversion::identity(quote!(#name), value),
            "String" | "bool" | "u8" | "u16" | "u32" | "i8" | "i16" | "i32" | "f32" | "f64" => {
                Conversion::identity(quote!(#name), value)
            }
            "i64" | "u64" | "usize" => {
                let check = format_ident!("required_{}", name);
                Conversion::mapped(
                    quote!(f64),
                    if input {
                        quote!(crate::types::#check(#value, #label)?)
                    } else {
                        quote!(#value as f64)
                    },
                )
            }
            "PathBuf" if !input => Conversion::mapped(
                quote!(String),
                quote!(#value.to_string_lossy().into_owned()),
            ),
            "BTreeMap" if !input => {
                let entry = self.aliases.get(name).ok_or_else(|| {
                    Error::new_spanned(ty, "choose the record used for ordered map entries")
                })?;
                Conversion::mapped(
                    quote!(Vec<#entry>),
                    quote!(#value.into_iter().map(Into::into).collect()),
                )
            }
            "Path" => Conversion::mapped(quote!(String), quote!(std::path::Path::new(&#value))),
            "str" => Conversion::identity(quote!(String), value),
            "Value" if field == "locator" && !input => Conversion::mapped(
                quote!(ReaderLocatorJson),
                quote!(ReaderLocatorJson(#value.to_string())),
            ),
            "Option" | "Vec" | "BTreeSet" => return self.collection(ty, direction, field, value),
            _ => {
                let wire = self.aliases.get(name).unwrap_or(name);
                let converted = match (input, self.parsers.get(name)) {
                    (true, Some(parser)) => quote!(#parser(#value)?),
                    (true, None) => quote!(#value.try_into()?),
                    (false, _) => quote!(#value.into()),
                };
                Conversion::mapped(quote!(#wire), converted)
            }
        };
        Ok(result)
    }

    fn collection(
        &self,
        ty: &Type,
        direction: Direction,
        field: &str,
        value: TokenStream,
    ) -> Result<Conversion> {
        let name = type_name(ty)?;
        let inner = inner(ty)?;
        if let Type::Reference(reference) = inner {
            let elem = &reference.elem;
            let item = self.convert(&syn::parse_quote!(Option<#elem>), direction, field, value)?;
            let v = item.value;
            return Ok(Conversion::mapped(
                item.ty,
                if type_name(elem)? == "str" {
                    quote!(#v.as_deref())
                } else {
                    quote!(#v.as_ref())
                },
            ));
        }
        let field = if name == "Vec" {
            field.strip_suffix("_ids").map(|x| format!("{x}_id"))
        } else {
            None
        }
        .unwrap_or_else(|| field.to_owned());
        let item = self.convert(inner, direction, &field, quote!(item))?;
        let elem = item.ty;
        let body = item.value;
        let option = name == "Option";
        let wire = if option {
            quote!(Option<#elem>)
        } else {
            quote!(Vec<#elem>)
        };
        if item.identity && name != "BTreeSet" {
            return Ok(Conversion::identity(wire, value));
        }
        let expr = match (option, direction) {
            (true, Direction::Output) => quote!(#value.map(|item| #body)),
            (true, Direction::Input) => {
                quote!(#value.map(|item| -> Result<_, crate::CoreFfiError> { let converted = #body; Ok(converted) }).transpose()?)
            }
            (false, _) if item.identity => quote!(#value.into_iter().collect()),
            (false, Direction::Output) => quote!(#value.into_iter().map(|item| #body).collect()),
            (false, Direction::Input) => {
                quote!(#value.into_iter().map(|item| -> Result<_, crate::CoreFfiError> { let converted = #body; Ok(converted) }).collect::<Result<_,_>>()?)
            }
        };
        Ok(Conversion::mapped(wire, expr))
    }
}
