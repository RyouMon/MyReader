use super::*;
use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use syn::parse::Parser;

#[test]
fn a_new_public_rust_method_is_not_automatically_exported() {
    let input = r#""services/reading.rs"; my_reader_core::api::reading::ReadingService;
        reading_get_position = get_reading_position(sidecar_root => sidecar_root_path);"#;
    let api: syn::File = syn::parse2(mobile::expand.parse_str(input).unwrap()).unwrap();
    let functions = api
        .items
        .iter()
        .filter_map(|item| match item {
            Item::Fn(f) => Some(&f.sig),
            _ => None,
        })
        .collect::<Vec<_>>();
    assert_eq!(functions.len(), 1);
    assert_eq!(functions[0].ident, "reading_get_position");
    let args = functions[0]
        .inputs
        .iter()
        .map(|arg| {
            let (name, ty) = parameter(arg).unwrap();
            (name.to_string(), type_name(ty).unwrap().to_string())
        })
        .collect::<Vec<_>>();
    assert_eq!(
        args,
        [
            ("sidecar_root_path".into(), "String".into()),
            ("book_id".into(), "f64".into()),
            ("format".into(), "String".into())
        ]
    );
    assert!(mobile::expand
        .parse_str(&input.replace("sidecar_root =>", "obsolete =>"))
        .is_err());
    assert!(mobile::expand
        .parse_str(&input.replace("reading_get_position =", "sync reading_get_position ="))
        .is_err());
    assert!(mobile::expand
        .parse_str(&input.replace("services/reading.rs", "../src/services/reading.rs"))
        .is_err());
}

#[test]
fn input_and_output_projections_cannot_be_silently_interchanged() {
    assert!(records::expand
        .parse_str(r#""models/catalog.rs"; input BookDetail;"#)
        .is_err());
    assert!(records::expand
        .parse_str(
            r#""models/content.rs"; both FileState with is_locally_available after local_state;"#
        )
        .is_err());
    let source = Source {
        ast: syn::parse_quote! {
            pub struct PrivateData { pub id: String, token: String }
            pub struct Service;
            impl Service { fn token() -> String { unreachable!() } }
        },
        dependency: Tokens::new(),
    };
    assert!(source
        .method(&syn::parse_quote!(Service), &syn::parse_quote!(token))
        .is_err());
    let mut record = records::Record::default();
    assert!(record
        .fields(
            &source,
            &wire::Mapping::default(),
            &syn::parse_quote!(PrivateData),
            wire::Direction::Output,
            None
        )
        .is_err());
}

#[test]
fn only_explicit_commands_are_registered_and_ambiguous_names_fail() {
    for item in [
        syn::parse_quote!(
            pub fn internal_helper() {}
        ),
        syn::parse_quote!(
            #[tauri::command]
            fn private_command() {}
        ),
    ] {
        assert!(registry::commands_in(item).unwrap().is_empty());
    }
    assert!(registry::expand.parse_str("book,book").is_err());
    assert!(desktop::expand.parse_str(r#""services/book_service.rs"; BookService; context book; push get_books = get_library_books;"#).is_err());
    let modules: syn::File = syn::parse_file(include_str!(
        "../../../my-reader/src-tauri/src/commands/mod.rs"
    ))
    .unwrap();
    let names = modules.items.iter().filter_map(|item| match item {
        Item::Mod(m) if public(&m.vis) => Some(&m.ident),
        _ => None,
    });
    let registered = registry::expand.parse2(quote!(#(#names),*)).unwrap();
    let block: syn::Block = syn::parse2(registered).unwrap();
    let Some(syn::Stmt::Expr(syn::Expr::Macro(call), _)) = block.stmts.last() else {
        panic!("missing command registry")
    };
    let commands = syn::punctuated::Punctuated::<syn::Path, Token![,]>::parse_terminated
        .parse2(call.mac.tokens.clone())
        .unwrap();
    let names = commands
        .iter()
        .map(|path| path.segments.last().unwrap().ident.to_string())
        .collect::<HashSet<_>>();
    for command in [
        "get_tts_change_usage",
        "add_reader_annotation",
        "get_tts_config",
        "remove_library",
        "get_app_update",
    ] {
        assert!(names.contains(command));
    }
    for helper in ["register_library", "resolve_library", "installer_path"] {
        assert!(!names.contains(helper));
    }
}

fn binding_macros(dir: &Path) -> Vec<syn::Macro> {
    let mut macros = Vec::new();
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            macros.extend(binding_macros(&path));
            continue;
        }
        if path.extension().is_none_or(|ext| ext != "rs") {
            continue;
        }
        let mut items = syn::parse_file(&std::fs::read_to_string(path).unwrap())
            .unwrap()
            .items;
        while let Some(item) = items.pop() {
            if let Item::Mod(module) = item {
                if let Some((_, nested)) = module.content {
                    items.extend(nested);
                }
                continue;
            }
            if let Item::Macro(m) = item {
                macros.push(m.mac);
            }
        }
    }
    macros
}

fn mobile_macros() -> Vec<syn::Macro> {
    binding_macros(
        &Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../my-reader-mobile/modules/my-reader-core/rust/src"),
    )
}

#[test]
fn shared_groups_are_mounted_once_per_platform_and_registered_with_their_runtime() {
    let desktop = binding_macros(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../../my-reader/src-tauri/src/commands"),
    );
    let mounted = |macros: Vec<syn::Macro>, platform: &str| {
        let mut groups = HashSet::new();
        for m in macros {
            if m.path.segments.last().unwrap().ident != "shared_api" {
                continue;
            }
            if platform == "desktop" {
                let commands = shared::expand.parse2(m.tokens.clone()).unwrap();
                assert_eq!(
                    shared::registered.parse2(m.tokens.clone()).unwrap(),
                    registry::functions(commands).unwrap()
                );
            }
            (|input: syn::parse::ParseStream| {
                assert_eq!(input.parse::<Ident>()?, platform);
                for name in input.parse_terminated(|i| i.parse::<Ident>(), Token![,])? {
                    assert!(
                        groups.insert(name.to_string()),
                        "duplicate {platform} group {name}"
                    );
                }
                Ok(())
            })
            .parse2(m.tokens)
            .unwrap();
        }
        groups
    };
    let mobile = mounted(mobile_macros(), "mobile");
    assert!(mobile.contains("ordinary"));
    assert_eq!(mobile, mounted(desktop, "desktop"));
}

// UniFFI combines modules in one namespace. Detect cross-module collisions and
// credential leakage in the real declarations, including nested narration models.
#[test]
fn generated_jsi_namespace_is_unique_and_credentials_are_input_only() {
    let mut exports = BTreeMap::new();
    for m in mobile_macros() {
        let expander = match m.path.segments.last().unwrap().ident.to_string().as_str() {
            "mobile_service" => mobile::expand,
            "mobile_records" => records::expand,
            "mobile_variants" => variants::expand,
            "shared_api" => shared::expand,
            _ => continue,
        };
        let file: syn::File = syn::parse2(expander.parse2(m.tokens).unwrap()).unwrap();
        for item in file.items {
            let (name, result) = match item {
                Item::Fn(f) => {
                    let output = f.sig.output;
                    (f.sig.ident, quote!(#output))
                }
                Item::Struct(s) => {
                    if s.ident == "RemoteCredential" {
                        continue;
                    }
                    let fields = s.fields;
                    (s.ident, quote!(#fields))
                }
                _ => continue,
            };
            assert!(
                exports
                    .insert(name.to_string(), result.to_string())
                    .is_none(),
                "duplicate export {name}"
            );
        }
    }
    for expected in [
        "library_remove",
        "reading_add_bookmark",
        "app_update_check",
        "tts_get_config",
        "tts_change_usage",
        "llm_select_profile",
        "BookDetail",
    ] {
        assert!(exports.contains_key(expected), "missing export {expected}");
    }
    for (name, output) in exports {
        for private in [
            "RemoteCredential",
            "LibraryStorageConfig",
            "LibraryAccess",
            "LlmCredential",
        ] {
            assert!(
                !output
                    .split(|ch: char| !ch.is_alphanumeric())
                    .any(|word| word == private),
                "{name} exposes {private}"
            );
        }
    }
}

fn exported_signature(tokens: Tokens) -> syn::Signature {
    let module: syn::File = syn::parse2(tokens).unwrap();
    let mut functions = module.items.into_iter().filter_map(|item| match item {
        Item::Fn(f) if public(&f.vis) => Some(f.sig),
        _ => None,
    });
    let sig = functions.next().expect("missing export");
    assert!(functions.next().is_none(), "exposed an extra method");
    sig
}

#[test]
fn one_bare_method_selects_the_same_typed_operation_on_both_platforms() {
    let group = || {
        shared::Group::new("services/sync.rs", "sync", "SyncService")
            .methods(quote!(scope_remote_root;))
    };
    for role in ["mobile", "desktop"] {
        let sig = exported_signature(group().generate(&syn::parse_str(role).unwrap()).unwrap());
        assert_eq!(sig.ident, "scope_remote_root");
        let args = sig
            .inputs
            .iter()
            .map(|arg| {
                let (id, ty) = parameter(arg).unwrap();
                (id.to_string(), quote!(#ty).to_string())
            })
            .collect::<Vec<_>>();
        assert_eq!(
            args,
            [
                ("base".into(), quote!(Option<String>).to_string()),
                ("library".into(), "String".into()),
            ]
        );
        let syn::ReturnType::Type(_, ty) = &sig.output else {
            panic!("missing result")
        };
        assert_eq!(type_name(wire::inner(ty).unwrap()).unwrap(), "String");
    }
}

#[test]
fn desktop_injects_config_while_mobile_accepts_the_path() {
    let find = |target| {
        let api: syn::File = syn::parse2(shared::expand.parse_str(target).unwrap()).unwrap();
        api.items
            .into_iter()
            .find_map(|item| match item {
                Item::Fn(f)
                    if f.sig.ident == "tts_change_usage"
                        || f.sig.ident == "get_tts_change_usage" =>
                {
                    Some(f.sig)
                }
                _ => None,
            })
            .unwrap()
    };
    let mobile = find("mobile ordinary");
    let desktop = find("desktop ordinary");
    assert_eq!(mobile.ident, "tts_change_usage");
    assert_eq!(desktop.ident, "get_tts_change_usage");
    let args = |sig: &syn::Signature| {
        sig.inputs
            .iter()
            .map(|arg| parameter(arg).unwrap().0.to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(args(&mobile), ["config_path", "provider_id", "models"]);
    assert_eq!(args(&desktop), ["app", "provider_id", "models"]);
}

#[test]
fn shared_methods_fail_closed_for_missing_or_incompatible_adapters() {
    for input in [
        "mobile unknown_group",
        "service ordinary",
        "service tts_profile",
        "other bookmark",
    ] {
        assert!(shared::expand.parse_str(input).is_err(), "{input}");
    }
    for invalid in [
        quote!(scope_remote_root custom;),
        quote!(scope_remote_root via unrelated;),
        quote!(scope_remote_root(removed => renamed);),
        quote!(unknown_operation;),
    ] {
        let group = shared::Group::new("services/sync.rs", "sync", "SyncService").methods(invalid);
        assert!(group.generate(&syn::parse_quote!(desktop)).is_err());
    }
    let unsafe_path = shared::Group::new("services/reading.rs", "reading", "ReadingService")
        .methods(quote!(list_favorite_book_ids;));
    assert!(unsafe_path.generate(&syn::parse_quote!(desktop)).is_err());
}

#[test]
fn update_commands_use_the_platform_clock_and_exclude_installer_paths() {
    let api: syn::File = syn::parse2(shared::expand.parse_str("desktop updater").unwrap()).unwrap();
    let arities: BTreeMap<_, _> = api
        .items
        .into_iter()
        .filter_map(|item| match item {
            Item::Fn(f) => Some((f.sig.ident.to_string(), f.sig.inputs.len())),
            _ => None,
        })
        .collect();
    // Only the manual flag and the two user preferences come from JavaScript.
    assert_eq!(arities["get_app_update"], 2);
    assert_eq!(arities["check_app_update"], 3);
    assert_eq!(arities["download_app_update"], 2);
    assert_eq!(arities["set_app_update_preferences"], 4);
    let unsafe_export = exports::group(&syn::parse_quote!(updater))
        .unwrap()
        .methods(quote!(installer_path;));
    assert!(unsafe_export.generate(&syn::parse_quote!(desktop)).is_err());
}
