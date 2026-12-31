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
use my_reader_lib::commands::AppState;
use my_reader_lib::models::AppConfig;
use my_reader_lib::services::app_update_service::DesktopAppUpdater;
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
        let specta_builder = my_reader_lib::specta_builder::<MockRuntime>();

        let mut context = mock_context(noop_assets());
        context.config_mut().identifier = TEST_APP_IDENTIFIER.into();
        let app = mock_builder()
            .invoke_handler(specta_builder.invoke_handler())
            .build(context)
            .expect("mock app should build");
        specta_builder
            .mount_events(&app)
            .expect("mock events should mount");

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
        app.manage(DesktopAppUpdater::default());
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
