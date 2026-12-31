//! Command-layer integration tests for `src/commands/reader.rs`.

use serde_json::{json, Value};

use my_reader_lib::models::{AppConfig, LibraryConfig};

use crate::common::app::TestApp;
use crate::common::config::{read_persisted_config, seed_config_file};
use crate::common::ipc::{invoke_err, invoke_ok};

#[tokio::test]
async fn get_reader_ui_preferences_should_return_defaults_when_config_is_fresh() {
    let app = TestApp::new();

    let prefs: Value = invoke_ok(&app, "get_reader_ui_preferences", json!({}));

    // Defaults set by ReaderUiPreferences::default() — pinned here so a future bump
    // of the default version / values is a deliberate change.
    assert_eq!(prefs["version"], json!(7));
    assert_eq!(prefs["appTheme"], json!("system"));
    assert_eq!(prefs["appLanguage"], json!("system"));
    assert_eq!(prefs["libraryViewMode"], json!("grid"));
    assert_eq!(prefs["detailFullScreen"], json!(false));
}

#[tokio::test]
async fn set_then_get_reader_ui_preferences_should_round_trip_custom_values() {
    let app = TestApp::new();
    // Normal startup initializes the configuration before accepting commands.
    seed_config_file(&app, &app.config_snapshot());
    let custom = json!({
        "version": 7,
        "appTheme": "dark",
        "appLanguage": "en",
        "libraryViewMode": "list",
        "detailFullScreen": true,
        "fixedLayout": {},
        "reflowable": {},
    });

    let _: () = invoke_ok(
        &app,
        "set_reader_ui_preferences",
        json!({ "preferences": custom }),
    );

    let prefs: Value = invoke_ok(&app, "get_reader_ui_preferences", json!({}));
    assert_eq!(prefs["appTheme"], json!("dark"));
    assert_eq!(prefs["appLanguage"], json!("en"));
    assert_eq!(prefs["libraryViewMode"], json!("list"));
    assert_eq!(prefs["detailFullScreen"], json!(true));
}

#[tokio::test]
async fn reader_preferences_should_not_recreate_a_missing_registry_after_startup() {
    let app = TestApp::with_config(
        serde_json::from_value(json!({
            "libraries": [{"id": "lib", "name": "Books", "path": "/books"}],
            "activeLibraryId": "lib"
        }))
        .unwrap(),
    );
    let original = app.config_snapshot();
    seed_config_file(&app, &original);
    let path = my_reader_lib::config_path(&app.app_data_dir());
    std::fs::remove_file(&path).unwrap();

    let error = invoke_err(
        &app,
        "set_reader_ui_preferences",
        json!({"preferences": {"appTheme": "dark"}}),
    );
    assert!(error.message.contains("APP_CONFIG_NOT_FOUND"));
    assert!(!path.exists());
    let current = app.config_snapshot();
    assert_eq!(current.active_library_id.as_deref(), Some("lib"));
    assert_eq!(current.reader_ui.app_theme, original.reader_ui.app_theme);
}

#[tokio::test]
async fn reader_preferences_should_preserve_registered_libraries_when_ui_config_is_invalid() {
    // The config on disk is newer than the desktop's empty snapshot.
    let app = TestApp::new();
    let path = my_reader_lib::config_path(&app.app_data_dir());
    let config = serde_json::from_value(json!({
        "libraries": [{"id": "lib", "name": "Books", "path": "/books"}],
        "activeLibraryId": "lib",
        "dataSources": [{"type": "local", "id": "src", "name": "Local", "rootPath": "/books"}],
        "preferences": {"language": "zh-CN"},
        "desktop": {"readerUi": {"version": "invalid"}, "window": {"width": 1200}}
    }))
    .unwrap();
    my_reader_core::api::config::ConfigService::save(&path, config).unwrap();

    let loaded = read_persisted_config(&app).unwrap();
    assert_eq!(loaded.libraries[0].id, "lib");
    assert_eq!(loaded.reader_ui.app_language, "zh-CN");

    let _: () = invoke_ok(
        &app,
        "set_reader_ui_preferences",
        json!({"preferences": {"appTheme": "dark", "libraryViewMode": "list"}}),
    );
    let saved = read_persisted_config(&app).unwrap();
    assert_eq!(saved.libraries[0].id, "lib");
    assert_eq!(saved.active_library_id.as_deref(), Some("lib"));
    assert_eq!(saved.data_sources[0].id, "src");
    assert_eq!(saved.reader_ui.app_theme, "dark");
    assert_eq!(saved.reader_ui.library_view_mode, "list");
    let persisted: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    assert_eq!(persisted["desktop"]["window"]["width"], 1200);
}

#[tokio::test]
async fn reader_preferences_should_leave_invalid_config_and_memory_untouched_when_write_fails() {
    let app = TestApp::new();
    std::fs::create_dir_all(app.app_data_dir()).unwrap();
    let path = my_reader_lib::config_path(&app.app_data_dir());
    std::fs::write(&path, "{ invalid").unwrap();
    assert!(my_reader_lib::load_config(&path).is_err());
    let original = app.config_snapshot().reader_ui.app_theme;
    invoke_err(
        &app,
        "set_reader_ui_preferences",
        json!({"preferences": {"appTheme": "dark"}}),
    );
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ invalid");
    assert_eq!(app.config_snapshot().reader_ui.app_theme, original);
}

#[tokio::test]
async fn prepare_book_source_should_return_not_found_when_no_active_library() {
    let app = TestApp::new();

    let err = invoke_err(
        &app,
        "prepare_book_source",
        json!({ "libraryId": null, "bookId": 1, "format": "EPUB" }),
    );

    assert!(err.is_kind("NoActiveLibrary"), "kind was {}", err.kind);
    assert!(
        err.message.contains("NO_ACTIVE_LIBRARY"),
        "message was {}",
        err.message
    );
}

#[tokio::test]
async fn prepare_book_source_should_return_not_found_when_library_id_is_unknown() {
    let app = TestApp::with_config(AppConfig {
        libraries: vec![LibraryConfig {
            library_type: Default::default(),
            id: "lib-a".into(),
            name: "Lib".into(),
            path: "/path".into(),
            source_type: Some("local".into()),
            data_source_id: None,
            source_path: None,
        }],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });

    let err = invoke_err(
        &app,
        "prepare_book_source",
        json!({ "libraryId": "lib-ghost", "bookId": 1, "format": "EPUB" }),
    );

    assert!(err.is_kind("LibraryNotFound"), "kind was {}", err.kind);
    assert!(
        err.message.contains("LIBRARY_NOT_FOUND"),
        "message was {}",
        err.message
    );
}

#[tokio::test]
async fn close_book_streamer_should_be_idempotent_when_no_session_exists() {
    let app = TestApp::new();

    // No session was opened — closing must still return Ok (idempotent close lets the
    // frontend always invoke close on unmount without coordinating with prepare state).
    let _: () = invoke_ok(
        &app,
        "close_book_streamer",
        json!({ "libraryId": "lib-a", "bookId": 7 }),
    );
}

#[tokio::test]
async fn write_epub_readium_manifest_should_block_when_dir_is_outside_reader_cache() {
    let app = TestApp::new();
    let outside = tempfile::tempdir().expect("tempdir");

    let err = invoke_err(
        &app,
        "write_epub_readium_manifest",
        json!({
            "dirPath": outside.path().to_string_lossy(),
            "manifest": { "title": "x" },
        }),
    );

    assert!(err.is_kind("Config"), "kind was {}", err.kind);
    assert!(
        err.message.contains("PATH_TRAVERSAL_BLOCKED"),
        "message was {}",
        err.message
    );
}
