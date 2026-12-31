use proc_macro2::{Ident, TokenStream};
use quote::quote;
use syn::{parse::ParseStream, Error, Fields, Result, Token, Type};

use crate::{
    public, type_name,
    wire::{Direction, Mapping},
    Source,
};

pub fn expand(input: ParseStream) -> Result<TokenStream> {
    let source = Source::parse(input)?;
    let map = Mapping::parse(input)?;
    let mut output = source.dependency.clone();
    while !input.is_empty() {
        let mode: Ident = input.parse()?;
        let name: Ident = input.parse()?;
        let core: Type = if input.peek(Token![=]) {
            input.parse::<Token![=]>()?;
            input.parse()?
        } else {
            syn::parse_quote!(my_reader_core::models::#name)
        };
        let mut record = Record::default();
        let direction = match mode.to_string().as_str() {
            "both" | "input" => Direction::Input,
            "output" => Direction::Output,
            _ => return Err(Error::new(mode.span(), "expected input, output or both")),
        };
        record.fields(&source, &map, type_name(&core)?, direction, None)?;
        if crate::keyword(input, "with") {
            if mode != "output" {
                return Err(Error::new(mode.span(), "computed fields are output only"));
            }
            input.parse::<Ident>()?;
            let getter: Ident = input.parse()?;
            let after: Ident = input.parse()?;
            if after != "after" {
                return Err(Error::new(after.span(), "expected after"));
            }
            let previous: Ident = input.parse()?;
            record.computed(&source, type_name(&core)?, getter, previous)?;
        }
        input.parse::<Token![;]>()?;
        let Record {
            fields,
            lift,
            lower,
            prepare,
        } = record;
        output.extend(quote! {
            #[derive(Debug, Clone, uniffi::Record)]
            pub struct #name { #(#fields,)* }
        });
        if mode != "input" {
            output.extend(quote! {
                impl TryFrom<#core> for #name {
                    type Error = crate::CoreFfiError;
                    fn try_from(value: #core) -> Result<Self, Self::Error> {
                        #prepare
                        Ok(Self { #(#lower,)* })
                    }
                }
            });
        }
        if mode != "output" {
            output.extend(quote! {
                impl TryFrom<#name> for #core {
                    type Error = crate::CoreFfiError;
                    fn try_from(value: #name) -> Result<Self, Self::Error> { Ok(Self { #(#lift,)* }) }
                }
            });
        }
    }
    Ok(output)
}

#[derive(Default)]
pub(super) struct Record {
    prepare: TokenStream,
    fields: Vec<TokenStream>,
    lift: Vec<TokenStream>,
    lower: Vec<TokenStream>,
}

impl Record {
    // Compute before moving any fields. Keep the established UniFFI record order.
    fn computed(
        &mut self,
        source: &Source,
        name: &Ident,
        getter: Ident,
        previous: Ident,
    ) -> Result<()> {
        let fields = &source.record(name)?.fields;
        let index = fields
            .iter()
            .position(|f| f.ident.as_ref() == Some(&previous))
            .ok_or_else(|| Error::new(previous.span(), "unknown record field"))?
            + 1;
        let method = source.method(name, &getter)?;
        let syn::ReturnType::Type(_, ty) = &method.output else {
            return Err(Error::new(
                getter.span(),
                "expected a getter with a return value",
            ));
        };
        self.prepare = quote!(let #getter = value.#getter(););
        self.fields.insert(index, quote!(pub #getter: #ty));
        self.lower.insert(index, quote!(#getter));
        Ok(())
    }

    pub(super) fn fields(
        &mut self,
        source: &Source,
        map: &Mapping,
        name: &Ident,
        direction: Direction,
        parent: Option<&Ident>,
    ) -> Result<()> {
        let Fields::Named(fields) = &source.record(name)?.fields else {
            return Err(Error::new(name.span(), "only named records are supported"));
        };
        for field in &fields.named {
            if !public(&field.vis) {
                return Err(Error::new_spanned(
                    field,
                    "a private field requires an explicit projection",
                ));
            }
            let id = field.ident.as_ref().unwrap();
            let ty = &field.ty;
            if field.attrs.iter().any(|attr| {
                attr.path().is_ident("serde")
                    && attr.parse_args::<Ident>().is_ok_and(|i| i == "flatten")
            }) {
                if parent.is_some() || matches!(direction, Direction::Input) {
                    return Err(Error::new_spanned(
                        field,
                        "nested or input flattening requires a dedicated projection",
                    ));
                }
                self.fields(source, map, type_name(ty)?, direction, Some(id))?;
                continue;
            }
            let field_name = id.to_string();
            let prefix = parent.map(|p| quote!(.#p));
            let lower = map.convert(
                ty,
                Direction::Output,
                &field_name,
                quote!(value #prefix .#id),
            )?;
            let wire = lower.ty;
            let body = lower.value;
            self.fields.push(quote!(pub #id: #wire));
            self.lower.push(quote!(#id: #body));
            if matches!(direction, Direction::Input) {
                let lift = map
                    .convert(ty, Direction::Input, &field_name, quote!(value.#id))?
                    .value;
                self.lift.push(quote!(#id: #lift));
            }
        }
        Ok(())
    }
}
