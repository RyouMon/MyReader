//! Command-layer integration tests for `src/commands/progress.rs`.

use serde_json::{json, Value};

use my_reader_core::test_support::entities::app::reading_completions;
use my_reader_lib::models::{AppConfig, LibraryConfig};
use sea_orm::{Database, EntityTrait};
use tauri::Listener;

use crate::common::app::TestApp;
use crate::common::calibre::create_calibre_db;
use crate::common::ipc::{invoke_err, invoke_ok};

fn library_fixture(id: &str) -> LibraryConfig {
    LibraryConfig {
        library_type: Default::default(),
        id: id.into(),
        name: "Library".into(),
        path: "/path".into(),
        source_type: Some("local".into()),
        data_source_id: None,
        source_path: None,
    }
}

// `ReadingProgressDto` is `Serialize`-only on the Rust side. Read it via JSON shape.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProgressView {
    library_id: String,
    book_id: i64,
    format: String,
    locator: Value,
    display_progression: Option<f64>,
    updated_at: f64,
    conflict_count: usize,
}

#[tokio::test]
async fn get_reading_progress_should_return_not_found_when_no_active_library() {
    let app = TestApp::new();

    let err = invoke_err(
        &app,
        "get_reading_progress",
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
async fn get_reading_progress_should_return_not_found_when_library_id_is_unknown() {
    let app = TestApp::new();

    let err = invoke_err(
        &app,
        "get_reading_progress",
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
async fn get_reading_progress_should_return_none_when_no_progress_recorded_for_book() {
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library_fixture("lib-a")],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });

    let result: Option<ProgressView> = invoke_ok(
        &app,
        "get_reading_progress",
        json!({ "libraryId": "lib-a", "bookId": 42, "format": "EPUB" }),
    );

    assert!(result.is_none());
}

#[tokio::test]
async fn set_then_get_reading_progress_should_round_trip_locator_and_metadata() {
    let calibre = tempfile::tempdir().unwrap();
    create_calibre_db(calibre.path()).await;
    let mut library = library_fixture("lib-a");
    library.path = calibre.path().to_string_lossy().to_string();
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });

    let locator = json!({ "href": "/chapter1.xhtml", "type": "application/xhtml+xml" });
    let (sender, receiver) = std::sync::mpsc::channel();
    app.app.once("reading_progress", move |event| {
        sender
            .send(serde_json::from_str::<Value>(event.payload()).unwrap())
            .unwrap();
    });

    let _: () = invoke_ok(
        &app,
        "set_reading_progress",
        json!({
            "libraryId": "lib-a",
            "bookId": 7,
            "format": "EPUB",
            "locator": locator,
            "displayProgression": 1.0 / 3.0,
        }),
    );

    assert_eq!(
        receiver
            .try_recv()
            .expect("save should emit reading progress"),
        json!({
            "libraryId": "lib-a",
            "bookId": 7,
            "format": "EPUB",
            "locator": locator,
            "displayProgression": 1.0 / 3.0,
        })
    );
    let progress: Option<ProgressView> = invoke_ok(
        &app,
        "get_reading_progress",
        json!({ "libraryId": "lib-a", "bookId": 7, "format": "EPUB" }),
    );

    let progress = progress.expect("progress should be present after set");
    assert_eq!(progress.library_id, "lib-a");
    assert_eq!(progress.book_id, 7);
    assert_eq!(progress.format, "EPUB");
    assert_eq!(progress.locator, locator);
    assert_eq!(progress.display_progression, Some(0.333_333));
    assert!(progress.updated_at > 0.0);
    let candidates: Vec<Value> = invoke_ok(
        &app,
        "list_reading_position_candidates",
        json!({ "libraryId": "lib-a", "bookId": 7, "format": "EPUB" }),
    );
    assert_eq!(candidates.len(), 1);
    assert_eq!(progress.conflict_count, candidates.len());
    assert_eq!(candidates[0]["locator"], locator);
    assert_eq!(candidates[0]["isLocal"], true);
}

#[tokio::test]
async fn should_record_completion_when_final_reading_progress_is_saved() {
    let calibre = tempfile::tempdir().unwrap();
    create_calibre_db(calibre.path()).await;
    let mut library = library_fixture("lib-a");
    library.path = calibre.path().to_string_lossy().to_string();
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });

    let _: () = invoke_ok(
        &app,
        "set_reading_progress",
        json!({
            "libraryId": "lib-a",
            "bookId": 7,
            "format": "EPUB",
            "locator": {
                "href": "/chapter1.xhtml",
                "type": "application/xhtml+xml"
            },
            "displayProgression": 1.0,
        }),
    );

    let db_path = app
        .app_data_dir()
        .join("libraries")
        .join("lib-a")
        .join(".myreader")
        .join("myreader.db");
    let db = Database::connect(my_reader_core::test_support::sqlite_file_url(
        &db_path, "ro",
    ))
    .await
    .unwrap();
    let completions = reading_completions::Entity::find().all(&db).await.unwrap();

    assert_eq!(completions.len(), 1);
    assert_eq!(completions[0].book_id, 7);
    assert_eq!(completions[0].format, "EPUB");
}

#[tokio::test]
async fn list_reading_progress_should_return_saved_rows() {
    let calibre = tempfile::tempdir().unwrap();
    create_calibre_db(calibre.path()).await;
    let mut library = library_fixture("lib-a");
    library.path = calibre.path().to_string_lossy().to_string();
    let app = TestApp::with_config(AppConfig {
        libraries: vec![library],
        active_library_id: Some("lib-a".into()),
        ..Default::default()
    });

    let first = json!({ "href": "/chapter1.xhtml", "type": "application/xhtml+xml" });
    let second = json!({ "href": "/page-2", "type": "application/pdf" });

    let _: () = invoke_ok(
        &app,
        "set_reading_progress",
        json!({
            "libraryId": "lib-a",
            "bookId": 7,
            "format": "EPUB",
            "locator": first,
        }),
    );
    let _: () = invoke_ok(
        &app,
        "set_reading_progress",
        json!({
            "libraryId": "lib-a",
            "bookId": 8,
            "format": "PDF",
            "locator": second,
        }),
    );

    let rows: Vec<ProgressView> = invoke_ok(
        &app,
        "list_reading_progress",
        json!({ "libraryId": "lib-a" }),
    );

    assert_eq!(rows.len(), 2);
    assert!(rows
        .iter()
        .any(|row| row.book_id == 7 && row.locator == first));
    assert!(rows
        .iter()
        .any(|row| row.book_id == 8 && row.locator == second));
}
