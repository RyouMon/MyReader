//! `TestApp` — a thin wrapper around `tauri::test::mock_builder()` that registers every
//! command in `commands::` and seeds the same state set as `lib::run()`.
//!
//! Usage:
//!
//! ```ignore
//! let app = TestApp::new();
//! let libraries: Vec<LibraryInfo> = invoke_ok(&app, "list_libraries", json!({}));
//! ```
//!
//! Constraints:
//! - `mock_app_handle()` requires the tauri `test` feature (already in `[dev-dependencies]`).
//! - On Windows MSVC, `build.rs` embeds Common Controls v6 in integration tests
//!   to prevent `STATUS_ENTRYPOINT_NOT_FOUND` (tauri-apps/tauri#13419).
//! - Each `TestApp` gets a fresh in-memory `AppConfig`. The `app_data_dir` returned by
//!   `app.path().app_data_dir()` is the default mock path — tests must use
//!   `seed_config_file` / `read_persisted_config` from `common::config` rather than
//!   poking the path directly.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::{App, Manager};
use tokio::sync::RwLock;

use my_reader_lib::auth::test_support::{use_test_backend, MemoryBackend, TestBackendGuard};
use my_reader_lib::commands::book_reading_format as reading_format_commands;
use my_reader_lib::commands::reading_statistics as reading_statistics_commands;
use my_reader_lib::commands::AppState;
use my_reader_lib::models::AppConfig;
use my_reader_lib::services::download_service::DownloadService;
use my_reader_lib::streamer::StreamerState;

const TEST_APP_IDENTIFIER: &str = "com.myreader.tests";

pub struct TestApp {
    pub app: App<MockRuntime>,
    // Keep the backend installed until the mock app has dropped.
    _credentials: TestBackendGuard,
}

impl TestApp {
    /// Build an app with an empty `AppConfig` and a fresh mock runtime.
    pub fn new() -> Self {
        Self::with_config(AppConfig::default())
    }

    /// Build an app pre-seeded with the given `AppConfig`. Useful when the test needs
    /// libraries / data sources to already exist before invoking commands.
    pub fn with_config(config: AppConfig) -> Self {
        // One guard protects both the shared app directory and the process-wide
        // credentials. Taking separate locks in opposite orders deadlocked parallel tests.
        let credentials = use_test_backend(MemoryBackend::default());
        // We route through `tauri_specta::collect_commands!` rather than
        // `tauri::generate_handler!` because the former accepts the turbofish
        // (`::<MockRuntime>`) syntax that `tauri::generate_handler!` rejects with
        // "generic arguments in macro path".
        let specta_builder = tauri_specta::Builder::<MockRuntime>::new()
            .dangerously_cast_bigints_to_number()
            .commands(tauri_specta::collect_commands![
                my_reader_lib::commands::library::list_libraries::<MockRuntime>,
                my_reader_lib::commands::source::list_data_sources,
                my_reader_lib::commands::cloud_source::connect_cloud_source::<MockRuntime>,
                my_reader_lib::commands::cloud_source::add_s3_source::<MockRuntime>,
                my_reader_lib::commands::cloud_source::remote_list_folders::<MockRuntime>,
                my_reader_lib::commands::cloud_source::remote_create_folder::<MockRuntime>,
                my_reader_lib::commands::source::test_webdav_connection,
                my_reader_lib::commands::library::add_library::<MockRuntime>,
                my_reader_lib::commands::library::create_myreader_library::<MockRuntime>,
                my_reader_lib::commands::library::add_webdav_library::<MockRuntime>,
                my_reader_lib::commands::library::add_onedrive_library::<MockRuntime>,
                my_reader_lib::commands::library::add_remote_library::<MockRuntime>,
                my_reader_lib::commands::library::refresh_library::<MockRuntime>,
                my_reader_lib::commands::library::refresh_webdav_library::<MockRuntime>,
                my_reader_lib::commands::library::refresh_onedrive_library::<MockRuntime>,
                my_reader_lib::commands::library::refresh_remote_library::<MockRuntime>,
                my_reader_lib::commands::source::add_local_data_source::<MockRuntime>,
                my_reader_lib::commands::source::add_webdav_data_source::<MockRuntime>,
                my_reader_lib::commands::library::remove_library::<MockRuntime>,
                my_reader_lib::commands::source::remove_data_source::<MockRuntime>,
                my_reader_lib::commands::library::switch_library::<MockRuntime>,
                my_reader_lib::commands::library::get_active_library_id,
                my_reader_lib::commands::source::webdav_list_folders::<MockRuntime>,
                my_reader_lib::commands::source::onedrive_start_auth,
                my_reader_lib::commands::source::add_onedrive_data_source::<MockRuntime>,
                my_reader_lib::commands::source::onedrive_list_folders::<MockRuntime>,
                my_reader_lib::commands::book::get_books::<MockRuntime>,
                my_reader_lib::commands::book::list_pending_book_uploads::<MockRuntime>,
                my_reader_lib::commands::book::has_local_only_books::<MockRuntime>,
                my_reader_lib::commands::book::get_books_page::<MockRuntime>,
                my_reader_lib::commands::book::get_book_detail::<MockRuntime>,
                my_reader_lib::commands::book::get_series_books::<MockRuntime>,
                my_reader_lib::commands::book::import_book::<MockRuntime>,
                my_reader_lib::commands::book::request_book_upload,
                my_reader_lib::commands::book::update_book_metadata::<MockRuntime>,
                my_reader_lib::commands::book::delete_book::<MockRuntime>,
                my_reader_lib::commands::book_file::copy_book_file_path::<MockRuntime>,
                my_reader_lib::commands::book_file::reveal_book_file::<MockRuntime>,
                my_reader_lib::commands::book_file::save_book_file_as::<MockRuntime>,
                reading_format_commands::list_book_reading_formats::<MockRuntime>,
                reading_format_commands::set_book_reading_format::<MockRuntime>,
                my_reader_lib::commands::favorite::list_favorite_book_ids::<MockRuntime>,
                my_reader_lib::commands::favorite::add_favorite_book::<MockRuntime>,
                my_reader_lib::commands::favorite::remove_favorite_book::<MockRuntime>,
                my_reader_lib::commands::progress::get_reading_progress::<MockRuntime>,
                my_reader_lib::commands::progress::list_reading_progress::<MockRuntime>,
                my_reader_lib::commands::progress::set_reading_progress::<MockRuntime>,
                my_reader_lib::commands::progress::list_reading_position_candidates::<MockRuntime>,
                reading_statistics_commands::add_reading_session_interval::<MockRuntime>,
                reading_statistics_commands::get_reading_statistics::<MockRuntime>,
                my_reader_lib::commands::annotation::list_reader_annotations::<MockRuntime>,
                my_reader_lib::commands::annotation::add_reader_annotation::<MockRuntime>,
                my_reader_lib::commands::annotation::update_reader_annotation::<MockRuntime>,
                my_reader_lib::commands::annotation::delete_reader_annotation::<MockRuntime>,
                my_reader_lib::commands::bookmark::list_reader_bookmarks::<MockRuntime>,
                my_reader_lib::commands::bookmark::add_reader_bookmark::<MockRuntime>,
                my_reader_lib::commands::bookmark::delete_reader_bookmark::<MockRuntime>,
                my_reader_lib::commands::reader::get_reader_ui_preferences,
                my_reader_lib::commands::reader::set_reader_ui_preferences::<MockRuntime>,
                my_reader_lib::commands::reader::prepare_book_source::<MockRuntime>,
                my_reader_lib::commands::reader::write_epub_readium_manifest,
                my_reader_lib::commands::reader::set_reader_traffic_lights_visible::<MockRuntime>,
                my_reader_lib::commands::reader::close_book_streamer,
                my_reader_lib::commands::tts::get_tts_config::<MockRuntime>,
                my_reader_lib::commands::tts::get_tts_credential::<MockRuntime>,
                my_reader_lib::commands::tts::get_tts_change_usage::<MockRuntime>,
                my_reader_lib::commands::llm::get_llm_config::<MockRuntime>,
                my_reader_lib::commands::llm::get_llm_credential::<MockRuntime>,
                my_reader_lib::commands::llm::upsert_llm_profile::<MockRuntime>,
                my_reader_lib::commands::llm::remove_llm_profile::<MockRuntime>,
                my_reader_lib::commands::llm::select_llm_profile::<MockRuntime>,
                my_reader_lib::commands::llm::list_llm_models::<MockRuntime>,
                my_reader_lib::commands::llm::probe_llm_profile::<MockRuntime>,
                my_reader_lib::commands::narration::get_book_narration::<MockRuntime>,
                my_reader_lib::commands::narration::save_book_narration::<MockRuntime>,
                my_reader_lib::commands::narration::cancel_book_narration::<MockRuntime>,
                my_reader_lib::commands::narration::import_book_characters::<MockRuntime>,
                my_reader_lib::commands::narration::search_book_character_sources::<MockRuntime>,
                my_reader_lib::commands::narration::draft_book_characters::<MockRuntime>,
                my_reader_lib::commands::narration::auto_cast_book_characters::<MockRuntime>,
                my_reader_lib::commands::narration::prepare_book_narration::<MockRuntime>,
                my_reader_lib::commands::narration::analyze_book_narration::<MockRuntime>,
                my_reader_lib::commands::narration::get_book_reading_plan::<MockRuntime>,
                my_reader_lib::commands::narration::clear_book_reading_plan::<MockRuntime>,
                my_reader_lib::commands::narration::reassign_book_reading_plan_entry::<MockRuntime>,
                my_reader_lib::commands::narration::preview_book_narration_merge::<MockRuntime>,
                my_reader_lib::commands::narration::merge_book_narration::<MockRuntime>,
                my_reader_lib::commands::tts::list_qwen_tts_models::<MockRuntime>,
                my_reader_lib::commands::tts::discover_qwen_tts_voices::<MockRuntime>,
                my_reader_lib::commands::tts::upsert_tts_profile::<MockRuntime>,
                my_reader_lib::commands::tts::remove_tts_profile::<MockRuntime>,
                my_reader_lib::commands::tts::set_tts_default_engine::<MockRuntime>,
                my_reader_lib::commands::tts::set_tts_playback_preferences::<MockRuntime>,
                my_reader_lib::commands::tts::set_tts_voice_for_language::<MockRuntime>,
                my_reader_lib::commands::tts::set_tts_archetype_voice::<MockRuntime>,
                my_reader_lib::commands::tts::get_tts_provider_capabilities::<MockRuntime>,
                my_reader_lib::commands::tts::probe_tts_provider::<MockRuntime>,
                my_reader_lib::commands::tts::discover_tts_models::<MockRuntime>,
                my_reader_lib::commands::tts::discover_tts_voices::<MockRuntime>,
                my_reader_lib::commands::tts::list_tts_voices::<MockRuntime>,
                my_reader_lib::commands::tts::synthesize_tts::<MockRuntime>,
                my_reader_lib::commands::tts::synthesize_tts_request::<MockRuntime>,
                my_reader_lib::commands::tts::cancel_tts_synthesis,
                my_reader_lib::commands::sync::sync_db_for_library::<MockRuntime>,
                my_reader_lib::commands::download::check_book_file_state::<MockRuntime>,
                my_reader_lib::commands::download::check_book_file_states::<MockRuntime>,
                my_reader_lib::commands::download::download_book_file::<MockRuntime>,
                my_reader_lib::commands::download::delete_local_book_file::<MockRuntime>,
                my_reader_lib::commands::download::cancel_book_download::<MockRuntime>,
            ]);

        let mut context = mock_context(noop_assets());
        context.config_mut().identifier = TEST_APP_IDENTIFIER.into();
        let app = mock_builder()
            .invoke_handler(specta_builder.invoke_handler())
            .build(context)
            .expect("mock app should build");

        // Wipe any state left behind by a previous TestApp using the same identifier.
        let dir = app
            .path()
            .app_data_dir()
            .expect("mock runtime should resolve app_data_dir");
        assert!(
            dir.ends_with(TEST_APP_IDENTIFIER)
                && dir.file_name().and_then(|name| name.to_str()) == Some(TEST_APP_IDENTIFIER),
            "refusing to clean unexpected test app_data_dir: {}",
            dir.display()
        );
        close_test_library_databases(&dir);
        match std::fs::remove_dir_all(&dir) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => panic!(
                "failed to clean isolated test app_data_dir {}: {error}",
                dir.display()
            ),
        }

        // Mirror `lib::run()`'s manage() set.
        app.manage::<AppState>(Mutex::new(config));
        app.manage(StreamerState::new(RwLock::new(HashMap::new())));
        app.manage(DownloadService::new());
        app.manage(my_reader_lib::commands::tts::TtsSynthesisCoordinator::default());

        Self {
            app,
            _credentials: credentials,
        }
    }

    /// Snapshot the current `AppConfig` from the managed state. Tests use this to assert
    /// in-memory mutations after invoking a command.
    pub fn config_snapshot(&self) -> AppConfig {
        self.app
            .state::<AppState>()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Resolve `app_data_dir` exactly as the production code does. The mock runtime
    /// returns a deterministic, test-identifier-scoped OS application-data path.
    pub fn app_data_dir(&self) -> std::path::PathBuf {
        self.app
            .path()
            .app_data_dir()
            .expect("mock runtime should resolve app_data_dir")
    }
}

impl Default for TestApp {
    fn default() -> Self {
        Self::new()
    }
}

fn close_test_library_databases(app_data_dir: &std::path::Path) {
    let libraries = match std::fs::read_dir(app_data_dir.join("libraries")) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return,
        Err(error) => panic!("failed to list test libraries: {error}"),
    };
    // Core pools outlive the previous mock app. Close them before removing their
    // files on Windows. A separate thread avoids nesting the caller's Tokio runtime.
    std::thread::spawn(move || {
        tauri::async_runtime::block_on(async {
            for library in libraries {
                let path = library
                    .expect("test library directory should be readable")
                    .path()
                    .join(".myreader/myreader.db");
                let _removal = my_reader_core::api::close_library_database(&path)
                    .await
                    .expect("test library database should close");
            }
        });
    })
    .join()
    .expect("test database cleanup should complete");
}

#[test]
fn test_app_should_isolate_credentials_between_fixtures() {
    use my_reader_lib::auth::test_support::{read_webdav_password, save_webdav_password};

    let first = TestApp::new();
    let account = "mock-app-credential";
    save_webdav_password(account, "fixture").unwrap();
    assert_eq!(
        read_webdav_password(account).unwrap().as_deref(),
        Some("fixture")
    );
    drop(first);

    let _next = TestApp::new();
    assert_eq!(read_webdav_password(account).unwrap(), None);
}

#[test]
fn test_app_should_release_pooled_database_before_next_fixture() {
    let app = TestApp::new();
    let database_path = app
        .app_data_dir()
        .join("libraries/fixture-cleanup/.myreader/myreader.db");
    std::fs::create_dir_all(database_path.parent().unwrap()).unwrap();
    tauri::async_runtime::block_on(my_reader_core::api::migrate_library_database(
        &database_path,
    ))
    .unwrap();
    assert!(database_path.exists());
    drop(app);

    let _next_app = TestApp::new();
    assert!(!database_path.exists());
}
