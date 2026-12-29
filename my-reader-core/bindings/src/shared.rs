//! Expand each operation once per target. Both the command registry and the
//! adapters call this code, so neither needs its own list of method names.
use proc_macro2::{Ident, TokenStream};
use quote::{format_ident, quote};
use syn::{
    parse::{ParseStream, Parser},
    Error, Result, Token,
};

use crate::{config, desktop, exports, keyword, library, mobile};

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

    fn rows(&self) -> Result<Rows> {
        let generated = matches!(
            self.adapter,
            Adapter::Service {
                options: Some(_),
                ..
            }
        );
        let direct = !matches!(self.adapter, Adapter::Service { .. });
        (|i: ParseStream| Rows::parse(i, generated, direct)).parse2(self.methods.clone())
    }

    pub(super) fn generate(self, target: &Ident) -> Result<TokenStream> {
        let rows = self.rows()?;
        let Self {
            file,
            domain,
            service,
            mobile,
            adapter,
            ..
        } = self;
        let path = quote!(my_reader_core::api::#domain::#service);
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
                let args = quote!(#desktop_service; context #context; #commands);
                let Some(options) = options else {
                    if target == "service" {
                        return Err(Error::new(
                            target.span(),
                            "the platform already implements this service",
                        ));
                    }
                    return desktop::expand.parse2(quote!(#desktop_file; #args));
                };
                let methods = rows.services;
                let (dependency, generated) = library::expand
                    .parse2(quote!(#file; #path; impl #desktop_service; #options #methods))?;
                if target == "service" {
                    return Ok(quote!(#dependency #generated));
                }
                // The generated service already carries its Core dependency.
                // Only mixed groups also need handwritten desktop signatures.
                let mut source = crate::Source {
                    ast: syn::parse2(generated)?,
                    dependency,
                };
                if rows.adapted {
                    let platform =
                        (|i: ParseStream| crate::Source::read(i, "../../my-reader/src-tauri/src"))
                            .parse2(quote!(#desktop_file;))?;
                    source.ast.items.extend(platform.ast.items);
                    source.dependency.extend(platform.dependency);
                }
                (|i: ParseStream| desktop::commands(i, source)).parse2(args)
            }
            _ if target == "service" => Err(Error::new(
                target.span(),
                "no desktop service for this group",
            )),
            Adapter::Direct | Adapter::Updater => config::commands(
                file,
                &path,
                &service,
                commands,
                matches!(adapter, Adapter::Updater),
            ),
        }
    }
}

#[derive(Default)]
struct Rows {
    names: Vec<Ident>,
    adapted: bool,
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
            rows.adapted |= adapted;
            if !adapted {
                rows.services.extend(quote!(#via = #core;));
            }
            if !custom {
                rows.commands
                    .extend(quote!(#modifier #command = #via #aliases;));
                rows.names.push(command);
            }
        }
        Ok(rows)
    }
}

fn take(input: ParseStream, name: &str) -> Result<Option<Ident>> {
    keyword(input, name).then(|| input.parse()).transpose()
}

fn groups(input: ParseStream) -> Result<(Ident, Vec<Group>)> {
    let target: Ident = input.parse()?;
    if target != "mobile" && target != "service" && target != "desktop" {
        return Err(Error::new(
            target.span(),
            "expected mobile, service or desktop",
        ));
    }
    let names = input.parse_terminated(|i| i.parse::<Ident>(), Token![,])?;
    let mut groups = Vec::new();
    for name in names {
        if name == "ordinary" {
            groups.extend(exports::ordinary());
        } else {
            groups.push(exports::group(&name)?);
        }
    }
    Ok((target, groups))
}

pub(super) fn expand(input: ParseStream) -> Result<TokenStream> {
    let (target, groups) = groups(input)?;
    groups
        .into_iter()
        .map(|group| group.generate(&target))
        .collect()
}

// The registry only needs names and whether a runtime is injected. Don't
// re-expand library services or scan platform adapters to discover either.
pub(super) fn registered(input: ParseStream) -> Result<Vec<(Ident, bool)>> {
    let (target, groups) = groups(input)?;
    if target != "desktop" {
        return Err(Error::new(
            target.span(),
            "expected a desktop command group",
        ));
    }
    let mut entries = Vec::new();
    for group in groups {
        let runtime = match &group.adapter {
            Adapter::Direct => {
                // Only the Core signature determines whether to inject app config.
                entries.extend(crate::registry::functions(group.generate(&target)?)?);
                continue;
            }
            Adapter::Updater => true,
            Adapter::Service { context, .. } => context != "plain" && context != "snapshot",
        };
        entries.extend(group.rows()?.names.into_iter().map(|name| (name, runtime)));
    }
    Ok(entries)
}
