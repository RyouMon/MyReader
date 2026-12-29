//! Expand each operation once per target. Both the command registry and the
//! adapters call this code, so neither needs its own list of method names.
use proc_macro2::{Ident, TokenStream};
use quote::{format_ident, quote};
use syn::{
    parse::{ParseStream, Parser},
    Error, Result, Token,
};

use crate::{config, desktop, exports, keyword, library, mobile, updater};

enum Adapter {
    Direct,
    Updater,
    Service {
        file: String,
        service: Ident,
        context: Ident,
        options: Option<TokenStream>,
    },
}

pub(super) struct Group {
    file: &'static str,
    domain: Ident,
    service: Ident,
    mobile: TokenStream,
    adapter: Adapter,
    methods: TokenStream,
}

impl Group {
    pub(super) fn new(file: &'static str, domain: &str, service: &str) -> Self {
        Self {
            file,
            domain: format_ident!("{domain}"),
            service: format_ident!("{service}"),
            mobile: TokenStream::new(),
            adapter: Adapter::Direct,
            methods: TokenStream::new(),
        }
    }

    pub(super) fn mobile(mut self, options: TokenStream) -> Self {
        self.mobile = options;
        self
    }

    pub(super) fn updater(mut self) -> Self {
        self.adapter = Adapter::Updater;
        self
    }

    pub(super) fn library(self, module: &str, service: &str, options: TokenStream) -> Self {
        self.service(module, service, "library", Some(options))
    }

    pub(super) fn service(
        mut self,
        module: &str,
        service: &str,
        context: &str,
        options: Option<TokenStream>,
    ) -> Self {
        self.adapter = Adapter::Service {
            context: format_ident!("{context}"),
            file: format!("services/{module}.rs"),
            service: format_ident!("{service}"),
            options,
        };
        self
    }

    pub(super) fn methods(mut self, methods: TokenStream) -> Self {
        self.methods = methods;
        self
    }

    pub(super) fn generate(self, target: &Ident) -> Result<TokenStream> {
        let Self {
            file,
            domain,
            service,
            mobile,
            adapter,
            methods,
        } = self;
        let path = quote!(my_reader_core::api::#domain::#service);
        let generates_service = matches!(
            &adapter,
            Adapter::Service {
                options: Some(_),
                ..
            }
        );
        let direct = matches!(&adapter, Adapter::Direct | Adapter::Updater);
        let rows = (|i: ParseStream| Rows::parse(i, generates_service, direct)).parse2(methods)?;
        if target == "mobile" {
            let endpoints = rows.mobile;
            return mobile::expand.parse2(quote!(#file; #path; #mobile #endpoints));
        }
        let commands = rows.commands;
        match adapter {
            Adapter::Service {
                file: desktop_file,
                service: desktop_service,
                options,
                context,
            } => {
                if target == "service" {
                    let options = options.ok_or_else(|| {
                        Error::new(
                            target.span(),
                            "the platform already implements this service",
                        )
                    })?;
                    let methods = rows.services;
                    return library::expand
                        .parse2(quote!(#file; #path; impl #desktop_service; #options #methods));
                }
                desktop::expand
                    .parse2(quote!(#desktop_file; #desktop_service; context #context; #commands))
            }
            _ if target == "service" => Err(Error::new(
                target.span(),
                "no desktop service for this group",
            )),
            Adapter::Updater => updater::expand.parse2(quote!(#file; #service; #commands)),
            Adapter::Direct => config::commands(file, &path, &service, commands),
        }
    }
}

#[derive(Default)]
struct Rows {
    mobile: TokenStream,
    services: TokenStream,
    commands: TokenStream,
}

impl Rows {
    fn parse(input: ParseStream, generates_service: bool, direct: bool) -> Result<Self> {
        let mut rows = Self::default();
        while !input.is_empty() {
            let sync = take(input, "sync")?;
            let core: Ident = input.parse()?;
            let ffi = if input.parse::<Option<Token![as]>>()?.is_some() {
                input.parse()?
            } else {
                core.clone()
            };
            let via = if take(input, "via")?.is_some() {
                input.parse()?
            } else {
                core.clone()
            };
            let command = if input.parse::<Option<Token![=>]>>()?.is_some() {
                input.parse()?
            } else {
                core.clone()
            };
            let aliases = if input.peek(syn::token::Paren) {
                let fields;
                syn::parenthesized!(fields in input);
                let fields: TokenStream = fields.parse()?;
                quote!((#fields))
            } else {
                TokenStream::new()
            };
            // An adapted service has a platform-specific implementation. A
            // custom command owns extra effects such as progress notifications.
            let adapted = take(input, "adapted")?.is_some();
            let custom = take(input, "custom")?.is_some();
            let modifier = if keyword(input, "push") || keyword(input, "required") {
                Some(input.parse::<Ident>()?)
            } else {
                None
            };
            input.parse::<Token![;]>()?;
            if (custom || adapted) && !generates_service
                || direct && via != core
                || custom
                    && (adapted || command != core || modifier.is_some() || !aliases.is_empty())
            {
                return Err(Error::new(
                    core.span(),
                    "invalid desktop service or command mapping",
                ));
            }
            rows.mobile.extend(quote!(#sync #ffi = #core;));
            if !adapted {
                rows.services.extend(quote!(#via = #core;));
            }
            if !custom {
                rows.commands
                    .extend(quote!(#modifier #command = #via #aliases;));
            }
        }
        Ok(rows)
    }
}

fn take(input: ParseStream, name: &str) -> Result<Option<Ident>> {
    keyword(input, name).then(|| input.parse()).transpose()
}

pub(super) fn expand(input: ParseStream) -> Result<TokenStream> {
    let target: Ident = input.parse()?;
    if target != "mobile" && target != "service" && target != "desktop" {
        return Err(Error::new(
            target.span(),
            "expected mobile, service or desktop",
        ));
    }
    let names = input.parse_terminated(|i| i.parse::<Ident>(), Token![,])?;
    let mut result = TokenStream::new();
    for name in names {
        if name == "ordinary" {
            for group in exports::ordinary() {
                result.extend(group.generate(&target)?);
            }
        } else {
            result.extend(exports::group(&name)?.generate(&target)?);
        }
    }
    Ok(result)
}
