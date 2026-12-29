use tauri::{AppHandle, State};
use tracing::{error, info};

use crate::commands::common;
use crate::commands::AppState;
use crate::error::AppError;
use crate::models::{AppConfig, LibraryInfo};
use crate::services::library_service::LibraryService;
use crate::services::sidecar_sync_scheduler::SidecarSyncReason;

static LIBRARY_ADD_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

my_reader_bindings::shared_api!(desktop registration, refresh);

my_reader_bindings::desktop_service! {
    "services/library_service.rs";
    LibraryService;
    context library;
    list_libraries = list_libraries;
    refresh_webdav_library = refresh_webdav_library;
    refresh_onedrive_library = refresh_onedrive_library;
    refresh_library = refresh_library;
}

// Core persists the registry. Refresh it under the same state lock as
// switch_library, since a switch can occur on either side of the Core commit.
async fn update_library_registry<R: tauri::Runtime, T>(
    app: &AppHandle<R>,
    state: &State<'_, AppState>,
    operation: impl AsyncFnOnce(&std::path::Path, &mut AppConfig) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let _add_guard = LIBRARY_ADD_LOCK.lock().await;
    let app_data_dir = common::app_data_dir(app)?;
    let mut config = common::config_snapshot(state);
    let result = operation(&app_data_dir, &mut config).await?;
    let path = crate::config::config_path(&app_data_dir);
    common::with_config_mut(state, |current| {
        let committed = my_reader_core::api::config::ConfigService::load(&path)?
            .ok_or_else(|| AppError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        current.libraries = committed.libraries.iter().map(Into::into).collect();
        current.active_library_id = committed.active_library_id;
        Ok(result)
    })
}

async fn register_library<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &State<'_, AppState>,
    push: bool,
    operation: impl AsyncFnOnce(&std::path::Path, &mut AppConfig) -> Result<LibraryInfo, AppError>,
) -> Result<LibraryInfo, AppError> {
    let info = update_library_registry(app, state, operation).await?;
    if push {
        common::schedule_sidecar_push(app, &info.id);
    }
    Ok(info)
}

my_reader_bindings::desktop_service! {
    "services/library_service.rs";
    LibraryService;
    context register;
    push create_default_myreader_library = create_default_myreader_library_with_scope_sync;
    add_webdav_library = add_webdav_library_with_scope_sync;
    add_onedrive_library = add_onedrive_library_with_scope_sync;
}

#[tauri::command]
pub async fn remove_library<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), AppError> {
    info!("Start to remove library. id: \"{id}\"");
    let result = update_library_registry(&app, &state, async |dir, config| {
        LibraryService::remove_library(dir, &id, config).await
    })
    .await;
    match &result {
        Ok(()) => info!("Success to remove library. id: \"{id}\""),
        Err(err) => error!("Failed to remove library. id: \"{id}\", error: {err}"),
    }
    result
}

#[tauri::command]
pub fn switch_library<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), AppError> {
    info!("Start to switch active library. id: \"{id}\"");
    let result = (|| {
        let app_data_dir = common::app_data_dir(&app)?;
        common::with_config_mut(&state, |config| {
            LibraryService::switch_library(&app_data_dir, &id, config)
        })
    })();
    match &result {
        Ok(()) => {
            common::schedule_sidecar_pull(&app, &id, SidecarSyncReason::LibraryActivated);
            info!("Success to switch active library. id: \"{id}\"");
        }
        Err(err) => error!("Failed to switch active library. id: \"{id}\", error: {err}"),
    }
    result
}

#[tauri::command]
pub fn get_active_library_id(state: State<'_, AppState>) -> Result<Option<String>, AppError> {
    info!("Start to get active library id.");
    let result = common::config_snapshot(&state).active_library_id;
    info!("Success to get active library id. active library id: {result:?}");
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{reader, source};
    use crate::reader_ui_prefs::ReaderUiPreferences;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    use tauri::Manager;

    fn test_app(dir: &std::path::Path) -> tauri::App<tauri::test::MockRuntime> {
        let mut context = mock_context(noop_assets());
        context.config_mut().identifier = dir.to_string_lossy().into_owned();
        let config: AppConfig = serde_json::from_value(serde_json::json!({
            "libraries": [
                {"id":"first", "name":"First", "path":dir.join("first")},
                {"id":"second", "name":"Second", "path":dir.join("second")}
            ],
            "activeLibraryId": "first"
        }))
        .unwrap();
        let app = mock_builder()
            .manage(AppState::new(config))
            .build(context)
            .unwrap();
        assert_eq!(common::app_data_dir(app.handle()).unwrap(), dir);
        app
    }

    #[tokio::test]
    async fn removal_drops_a_selection_made_before_the_core_commit() {
        let directory = tempfile::tempdir().unwrap();
        let app = test_app(directory.path());
        let app = app.handle();
        let state = app.state::<AppState>();
        let path = crate::config::config_path(directory.path());

        update_library_registry(app, &state, async |_, snapshot| {
            switch_library(app.clone(), app.state(), "second".into())?;
            let removed =
                my_reader_core::api::library::LibraryService::remove(&path, "second").await?;
            snapshot.apply_core_config(&removed);
            Ok(())
        })
        .await
        .unwrap();

        for config in [
            crate::config::load_config(&path).unwrap(),
            common::config_snapshot(&state),
        ] {
            assert_eq!(config.active_library_id.as_deref(), Some("first"));
            assert_eq!(config.libraries.len(), 1);
        }
    }

    #[tokio::test]
    async fn registration_preserves_preferences_and_sources_committed_during_the_await() {
        let directory = tempfile::tempdir().unwrap();
        let app = test_app(directory.path());
        let app = app.handle();
        let state = app.state::<AppState>();
        let path = crate::config::config_path(directory.path());

        let added = register_library(app, &state, false, async |dir, snapshot| {
            let library = LibraryService::create_myreader_library(
                dir,
                &dir.join("books").to_string_lossy(),
                Some("Books"),
                1,
                snapshot,
            )
            .await?;

            // Commit other commands after Core has returned its registry snapshot,
            // before the async registration publishes it to managed state.
            switch_library(app.clone(), app.state(), "second".into())?;
            source::add_local_data_source(
                app.clone(),
                app.state(),
                source::NewLocalDataSourceInput {
                    name: "Downloads".into(),
                    root_path: dir.to_string_lossy().into_owned(),
                },
            )?;
            reader::set_reader_ui_preferences(
                app.clone(),
                app.state(),
                ReaderUiPreferences {
                    app_theme: "dark".into(),
                    library_view_mode: "list".into(),
                    ..Default::default()
                },
            )?;
            Ok(library)
        })
        .await
        .unwrap();

        let database = directory
            .path()
            .join("libraries")
            .join(&added.id)
            .join(".myreader/myreader.db");
        let _closed = my_reader_core::api::close_library_database(&database)
            .await
            .unwrap();
        for config in [
            crate::config::load_config(&path).unwrap(),
            common::config_snapshot(&state),
        ] {
            assert_eq!(config.active_library_id.as_deref(), Some("second"));
            assert!(config
                .libraries
                .iter()
                .any(|library| library.id == added.id));
            assert_eq!(config.reader_ui.app_theme, "dark");
            assert_eq!(config.reader_ui.library_view_mode, "list");
            assert_eq!(config.data_sources.len(), 1);
            assert_eq!(config.data_sources[0].name, "Downloads");
        }
    }
}
