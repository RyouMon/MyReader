//! Command-layer integration tests for `src/commands/library.rs`.
//!
//! Tests exercise commands through the IPC boundary (`tauri::test::get_ipc_response`).
//! No mocking of `LibraryService` — services run for real against tempdir-rooted state.
//! See `tests/integration.rs` for the privacy / scope policy.

use serde_json::json;
use std::fs;

use my_reader_lib::models::{
    AppConfig, DataSourceConfig, DataSourceDetail, LibraryConfig, LibraryInfo, LibraryType,
};

use crate::common::app::TestApp;
use crate::common::calibre::create_calibre_db;
use crate::common::config::{read_persisted_config, seed_config_file};
use crate::common::ipc::{invoke_err, invoke_ok};

fn library_fixture(id: &str, name: &str, path: &str) -> LibraryConfig {
    LibraryConfig {
        library_type: Default::default(),
        id: id.into(),
        name: name.into(),
        path: path.into(),
        source_type: Some("local".into()),
        data_source_id: None,
        source_path: None,
    }
}

#[tokio::test]
async fn list_libraries_should_return_empty_when_config_has_no_libraries() {
    let app = TestApp::new();

    let result: Vec<LibraryInfo> = invoke_ok(&app, "list_libraries", json!({}));

    assert!(result.is_empty());
}

#[tokio::test]
async fn list_libraries_should_return_seeded_libraries_with_zero_book_count_when_no_metadata_db() {
    let config = AppConfig {
        libraries: vec![
            library_fixture("lib-a", "Library A", "/nonexistent/path/a"),
            library_fixture("lib-b", "Library B", "/nonexistent/path/b"),
        ],
        ..Default::default()
    };
    let app = TestApp::with_config(config);

    let result: Vec<LibraryInfo> = invoke_ok(&app, "list_libraries", json!({}));

    assert_eq!(result.len(), 2);
    assert_eq!(result[0].id, "lib-a");
    assert_eq!(result[0].name, "Library A");
    assert_eq!(result[0].book_count, 0); // no metadata.db at the fixture path
    assert_eq!(result[1].id, "lib-b");
}

#[tokio::test]
async fn get_active_library_id_should_return_none_when_no_library_active() {
    let app = TestApp::new();

    let result: Option<String> = invoke_ok(&app, "get_active_library_id", json!({}));

    assert_eq!(result, None);
}

#[tokio::test]
async fn get_active_library_id_should_return_the_id_when_one_is_active() {
    let config = AppConfig {
        libraries: vec![library_fixture("lib-a", "Library A", "/path/a")],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    };
    let app = TestApp::with_config(config);

    let result: Option<String> = invoke_ok(&app, "get_active_library_id", json!({}));

    assert_eq!(result, Some("lib-a".into()));
}

#[tokio::test]
async fn switch_library_should_update_active_id_and_persist_when_library_exists() {
    let config = AppConfig {
        libraries: vec![
            library_fixture("lib-a", "Library A", "/path/a"),
            library_fixture("lib-b", "Library B", "/path/b"),
        ],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    };
    let app = TestApp::with_config(config);

    let _: () = invoke_ok(&app, "switch_library", json!({ "id": "lib-b" }));

    // In-memory state updated.
    assert_eq!(
        app.config_snapshot().active_library_id,
        Some("lib-b".into())
    );
    // Persisted to disk.
    let persisted = read_persisted_config(&app).expect("config.json should be written");
    assert_eq!(persisted.active_library_id, Some("lib-b".into()));
}

#[tokio::test]
async fn source_and_library_commands_preserve_newer_reader_preferences_on_disk() {
    let mut config = AppConfig {
        libraries: vec![
            library_fixture("lib-a", "Library A", "/path/a"),
            library_fixture("lib-b", "Library B", "/path/b"),
        ],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    };
    let app = TestApp::with_config(config.clone());
    // Core may have committed desktop preferences since this state was read.
    config.reader_ui.library_view_mode = "list".into();
    seed_config_file(&app, &config);
    let root = tempfile::tempdir().unwrap();
    let source: serde_json::Value = invoke_ok(
        &app,
        "add_local_data_source",
        json!({"input": {"name": "Downloads", "rootPath": root.path()}}),
    );
    let saved = read_persisted_config(&app).unwrap();
    assert_eq!(saved.reader_ui.library_view_mode, "list");
    assert_eq!(saved.data_sources[0].id, source["id"]);

    let _: () = invoke_ok(&app, "switch_library", json!({"id": "lib-b"}));
    let saved = read_persisted_config(&app).unwrap();
    assert_eq!(saved.active_library_id.as_deref(), Some("lib-b"));
    assert_eq!(saved.reader_ui.library_view_mode, "list");
    assert_eq!(saved.data_sources[0].id, source["id"]);
}

#[tokio::test]
async fn switch_library_should_return_not_found_when_library_id_is_unknown() {
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture("lib-a", "Library A", "/path/a")],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });

    let err = invoke_err(&app, "switch_library", json!({ "id": "lib-missing" }));

    assert!(err.is_kind("LibraryNotFound"), "kind was {}", err.kind);
    assert!(
        err.message.contains("LIBRARY_NOT_FOUND"),
        "message was {}",
        err.message
    );
    let persisted = read_persisted_config(&app).expect("config.json should be initialized");
    assert_eq!(persisted.libraries.len(), 1);
    assert_eq!(persisted.libraries[0].id, "lib-a");
    assert_eq!(persisted.active_library_id, Some("lib-a".into()));
}

#[tokio::test]
async fn remove_library_should_drop_entry_and_rollover_active_id() {
    let config = AppConfig {
        libraries: vec![
            library_fixture("remove-rollover-a", "Library A", "/path/a"),
            library_fixture("remove-rollover-b", "Library B", "/path/b"),
        ],
        active_library_id: Some("remove-rollover-a".into()),
        ..Default::default()
    };
    let app = TestApp::with_config(config);
    seed_config_file(&app, &app.config_snapshot());

    let _: () = invoke_ok(&app, "remove_library", json!({ "id": "remove-rollover-a" }));

    let snapshot = app.config_snapshot();
    assert_eq!(snapshot.libraries.len(), 1);
    assert_eq!(snapshot.libraries[0].id, "remove-rollover-b");
    // Active id rolls over to the first remaining library.
    assert_eq!(snapshot.active_library_id, Some("remove-rollover-b".into()));

    let persisted = read_persisted_config(&app).expect("config.json should be written");
    assert_eq!(persisted.libraries.len(), 1);
    assert_eq!(
        persisted.active_library_id,
        Some("remove-rollover-b".into())
    );
}

#[tokio::test]
async fn remove_library_should_not_rebuild_a_missing_registry_from_memory() {
    let id = "missing-registry";
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture(id, "Library", "/path/a")],
        active_library_id: Some(id.into()),
        ..Default::default()
    });
    seed_config_file(&app, &app.config_snapshot());
    let dir = app.app_data_dir();
    let container = dir.join("libraries").join(id);
    fs::create_dir_all(&container).unwrap();
    let book = container.join("book.epub");
    fs::write(&book, b"original").unwrap();
    fs::remove_file(my_reader_lib::config_path(&dir)).unwrap();

    let error = invoke_err(&app, "remove_library", json!({ "id": id }));
    assert!(
        error.is_kind("NotFound"),
        "unexpected error: {}",
        error.message
    );
    assert!(error.message.contains("APP_CONFIG_NOT_FOUND"));
    assert!(read_persisted_config(&app).is_none());
    assert_eq!(app.config_snapshot().active_library_id.as_deref(), Some(id));
    assert_eq!(fs::read(&book).unwrap(), b"original");
}

#[tokio::test]
async fn remove_library_should_preserve_configuration_when_container_cleanup_fails() {
    let config = AppConfig {
        libraries: vec![library_fixture("cleanup-failure", "Library", "/path/a")],
        active_library_id: Some("cleanup-failure".into()),
        ..Default::default()
    };
    let app = TestApp::with_config(config.clone());
    seed_config_file(&app, &config);
    let container = app.app_data_dir().join("libraries").join("cleanup-failure");
    fs::create_dir_all(container.parent().unwrap()).unwrap();
    // Windows reproduces an external handle that denies deletion. Other platforms
    // use a non-directory at the container path to exercise the same I/O error path.
    #[cfg(windows)]
    let locked_file = {
        use std::os::windows::fs::OpenOptionsExt;
        fs::create_dir_all(&container).unwrap();
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .share_mode(0)
            .open(container.join("locked"))
            .unwrap()
    };
    #[cfg(not(windows))]
    fs::write(&container, b"not a directory").unwrap();

    let error = invoke_err(&app, "remove_library", json!({ "id": "cleanup-failure" }));
    assert!(error.is_kind("Io"), "unexpected error: {}", error.message);
    let persisted = read_persisted_config(&app).expect("config remains readable");
    assert_eq!(persisted.libraries.len(), 1);
    assert_eq!(persisted.libraries[0].id, "cleanup-failure");
    assert_eq!(persisted.active_library_id, config.active_library_id);
    let snapshot = app.config_snapshot();
    assert_eq!(snapshot.libraries.len(), persisted.libraries.len());
    assert_eq!(snapshot.active_library_id, persisted.active_library_id);

    #[cfg(windows)]
    drop(locked_file);
    #[cfg(not(windows))]
    fs::remove_file(&container).unwrap();
    let _: () = invoke_ok(&app, "remove_library", json!({ "id": "cleanup-failure" }));
    assert!(app.config_snapshot().libraries.is_empty());
    assert!(read_persisted_config(&app).unwrap().libraries.is_empty());
    assert!(!container.exists());
    let preferences: serde_json::Value = invoke_ok(&app, "get_reader_ui_preferences", json!({}));
    let _: () = invoke_ok(
        &app,
        "set_reader_ui_preferences",
        json!({ "preferences": preferences }),
    );
    assert!(read_persisted_config(&app).unwrap().libraries.is_empty());
    assert_eq!(read_persisted_config(&app).unwrap().active_library_id, None);
}

#[tokio::test]
async fn remove_library_should_clear_active_id_when_last_library_removed() {
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture("remove-last", "Library A", "/path/a")],
        active_library_id: Some("remove-last".into()),
        ..Default::default()
    });
    seed_config_file(&app, &app.config_snapshot());

    let _: () = invoke_ok(&app, "remove_library", json!({ "id": "remove-last" }));

    assert_eq!(app.config_snapshot().active_library_id, None);
}

#[tokio::test]
async fn add_library_should_return_config_error_when_path_does_not_exist() {
    let app = TestApp::new();

    let err = invoke_err(
        &app,
        "add_library",
        json!({ "path": "/nonexistent/calibre/library", "name": null }),
    );

    assert!(err.is_kind("Config"), "kind was {}", err.kind);
    assert!(
        err.message.contains("INVALID_LIBRARY_PATH"),
        "message was {}",
        err.message
    );
    // No state mutation on the error path.
    assert!(app.config_snapshot().libraries.is_empty());
}

#[tokio::test]
async fn add_library_should_add_and_persist_when_calibre_dir_is_valid() {
    let app = TestApp::new();
    let calibre_dir = tempfile::tempdir().unwrap();
    create_calibre_db(calibre_dir.path())
        .await
        .close()
        .await
        .unwrap();

    let info: LibraryInfo = invoke_ok(
        &app,
        "add_library",
        json!({ "path": calibre_dir.path().to_string_lossy(), "name": "Fixture Library" }),
    );

    assert_eq!(info.name, "Fixture Library");
    assert_eq!(info.book_count, 0); // Valid catalog with no books.
    assert_eq!(info.source_type, Some("local".into()));

    // First library added becomes active.
    let snapshot = app.config_snapshot();
    assert_eq!(snapshot.libraries.len(), 1);
    assert_eq!(snapshot.active_library_id, Some(info.id.clone()));

    // Persisted to disk under the same id.
    let persisted = read_persisted_config(&app).expect("config.json should be written");
    assert_eq!(persisted.libraries.len(), 1);
    assert_eq!(persisted.libraries[0].id, info.id);
}

#[tokio::test]
async fn create_myreader_library_should_create_marker_and_persist_type() {
    let app = TestApp::new();
    let parent = tempfile::tempdir().unwrap();
    let library_root = parent.path().join("My Library");

    let info: LibraryInfo = invoke_ok(
        &app,
        "create_myreader_library",
        json!({
            "path": library_root.to_string_lossy(),
            "name": "My Library",
        }),
    );

    assert_eq!(info.library_type, LibraryType::MyReader);
    assert!(library_root.join("Books").is_dir());
    assert!(library_root.join(".myreader/library.json").is_file());
    assert!(!library_root.join("metadata.db").exists());
    let persisted = read_persisted_config(&app).expect("config should be persisted");
    assert_eq!(persisted.libraries[0].library_type, LibraryType::MyReader);
    assert_eq!(
        persisted.active_library_id.as_deref(),
        Some(info.id.as_str())
    );
}

#[tokio::test]
async fn remove_library_should_be_idempotent_when_library_id_is_unknown() {
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture("lib-a", "Library A", "/path/a")],
        ..Default::default()
    });
    seed_config_file(&app, &app.config_snapshot());

    let _: () = invoke_ok(&app, "remove_library", json!({ "id": "lib-missing" }));

    assert_eq!(app.config_snapshot().libraries.len(), 1);
}

#[tokio::test]
async fn refresh_library_should_return_not_found_when_library_id_is_unknown() {
    let app = TestApp::new();

    let err = invoke_err(&app, "refresh_library", json!({ "id": "lib-ghost" }));

    assert!(err.is_kind("LibraryNotFound"), "kind was {}", err.kind);
    assert!(
        err.message.contains("LIBRARY_NOT_FOUND"),
        "message was {}",
        err.message
    );
}

#[tokio::test]
async fn refresh_library_should_return_schema_error_when_catalog_tables_are_missing() {
    let calibre_dir = tempfile::tempdir().unwrap();
    fs::write(calibre_dir.path().join("metadata.db"), b"").unwrap();
    let path_str = calibre_dir.path().to_string_lossy().to_string();
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture("lib-a", "Library A", &path_str)],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });

    let err = invoke_err(&app, "refresh_library", json!({ "id": "lib-a" }));

    assert!(err.is_kind("DataIntegrity"), "kind was {}", err.kind);
    assert!(err.message.contains("CALIBRE_SCHEMA_UNSUPPORTED"));
}

#[tokio::test]
async fn add_webdav_library_should_return_not_found_when_data_source_is_unknown() {
    let app = TestApp::new();

    let err = invoke_err(
        &app,
        "add_webdav_library",
        json!({
            "dataSourceId": "ds-missing",
            "remotePath": "/Books",
            "name": null,
        }),
    );

    assert!(err.is_kind("NotFound"), "kind was {}", err.kind);
    assert!(
        err.message.contains("DATASOURCE_NOT_FOUND"),
        "message was {}",
        err.message
    );
}

#[tokio::test]
async fn add_onedrive_library_should_return_not_found_when_data_source_is_unknown() {
    let app = TestApp::new();

    let err = invoke_err(
        &app,
        "add_onedrive_library",
        json!({
            "dataSourceId": "ds-missing",
            "remotePath": "/Books",
            "name": null,
        }),
    );

    assert!(err.is_kind("NotFound"), "kind was {}", err.kind);
    assert!(
        err.message.contains("DATASOURCE_NOT_FOUND"),
        "message was {}",
        err.message
    );
}

#[tokio::test]
async fn refresh_webdav_library_should_return_not_found_when_library_id_is_unknown() {
    let app = TestApp::new();

    let err = invoke_err(&app, "refresh_webdav_library", json!({ "id": "lib-ghost" }));

    assert!(err.is_kind("LibraryNotFound"), "kind was {}", err.kind);
    assert!(
        err.message.contains("LIBRARY_NOT_FOUND"),
        "message was {}",
        err.message
    );
}

#[tokio::test]
async fn refresh_onedrive_library_should_return_not_found_when_library_id_is_unknown() {
    // Seed a fake WebDAV data source so the library lookup runs before the source lookup.
    let app = TestApp::with_config(AppConfig {
        data_sources: vec![DataSourceConfig {
            id: "ds-1".into(),
            name: "Fake".into(),
            enabled: true,
            detail: DataSourceDetail::Onedrive {
                client_id: "client".into(),
                tenant_id: "consumers".into(),
                credential_account: None,
                root_path: None,
                user_name: None,
                user_email: None,
            },
        }],
        ..Default::default()
    });

    let err = invoke_err(
        &app,
        "refresh_onedrive_library",
        json!({ "id": "lib-ghost" }),
    );

    assert!(err.is_kind("LibraryNotFound"), "kind was {}", err.kind);
    assert!(
        err.message.contains("LIBRARY_NOT_FOUND"),
        "message was {}",
        err.message
    );
}
