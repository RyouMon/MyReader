//! Command-layer integration tests for `src/commands/reading_statistics.rs`.

use my_reader_core::test_support::entities::app::reading_sessions;
use my_reader_lib::models::{AppConfig, LibraryConfig};
use sea_orm::{Database, EntityTrait};
use serde_json::json;

use crate::common::app::TestApp;
use crate::common::calibre::create_calibre_db;
use crate::common::ipc::{invoke_err, invoke_ok};

fn library_fixture(id: &str, path: &str) -> LibraryConfig {
    LibraryConfig {
        library_type: Default::default(),
        id: id.into(),
        name: "Library".into(),
        path: path.into(),
        source_type: Some("local".into()),
        data_source_id: None,
        source_path: None,
    }
}

async fn projection_database(app: &TestApp, library_id: &str) -> sea_orm::DatabaseConnection {
    let db_path = app
        .app_data_dir()
        .join("libraries")
        .join(library_id)
        .join(".myreader")
        .join("myreader.db");
    Database::connect(my_reader_core::test_support::sqlite_file_url(
        &db_path, "ro",
    ))
    .await
    .unwrap()
}

#[tokio::test]
async fn should_accumulate_duration_when_origin_session_receives_intervals() {
    let calibre = tempfile::tempdir().unwrap();
    create_calibre_db(calibre.path()).await;
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture(
            "lib-a",
            calibre.path().to_string_lossy().as_ref(),
        )],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });
    let id = "11111111111141118111111111111111";

    for (duration, updated_at) in [(30, 130), (15, 145)] {
        let _: () = invoke_ok(
            &app,
            "add_reading_session_interval",
            json!({
                "libraryId": "lib-a",
                "id": id,
                "bookId": 7,
                "format": "EPUB",
                "localDay": "2026-07-25",
                "startedAt": 100,
                "durationSeconds": duration,
                "updatedAt": updated_at,
            }),
        );
    }

    let db = projection_database(&app, "lib-a").await;
    let session = reading_sessions::Entity::find_by_id(id)
        .one(&db)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(session.duration_seconds, 45);
    assert_eq!(session.started_at, 100.0);
}

#[tokio::test]
async fn unsafe_session_timestamps_are_rejected_before_writing_reading_history() {
    let calibre = tempfile::tempdir().unwrap();
    create_calibre_db(calibre.path()).await;
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture(
            "lib-a",
            calibre.path().to_string_lossy().as_ref(),
        )],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });
    for (field, message) in [
        ("startedAt", "INVALID_READING_SESSION_STARTED_AT"),
        ("updatedAt", "INVALID_READING_SESSION_UPDATED_AT"),
    ] {
        let mut args = json!({
            "libraryId": "lib-a", "id": "11111111111141118111111111111111",
            "bookId": 7, "format": "EPUB", "localDay": "2026-07-25",
            "startedAt": 100, "durationSeconds": 30, "updatedAt": 130
        });
        args[field] = json!(9_007_199_254_740_992_u64);
        let error = invoke_err(&app, "add_reading_session_interval", args);
        assert!(error.message.contains(message), "{error:?}");
    }
}
