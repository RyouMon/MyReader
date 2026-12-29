use tauri::{AppHandle, State};
use tracing::{error, info};

use crate::commands::common;
use crate::commands::AppState;
use crate::error::AppError;
use crate::models::{AppConfig, LibraryInfo};
use crate::services::library_service::LibraryService;
use crate::services::sidecar_sync_scheduler::SidecarSyncReason;

static LIBRARY_ADD_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

my_reader_bindings::desktop_service! {
    "services/library_service.rs";
    LibraryService;
    context library;
    list_libraries = list_libraries;
    refresh_webdav_library = refresh_webdav_library;
    refresh_onedrive_library = refresh_onedrive_library;
    refresh_remote_library = refresh_remote_library;
    refresh_library = refresh_library;
}

async fn register_library<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &State<'_, AppState>,
    push: bool,
    operation: impl AsyncFnOnce(&std::path::Path, &mut AppConfig) -> Result<LibraryInfo, AppError>,
) -> Result<LibraryInfo, AppError> {
    let _add_guard = LIBRARY_ADD_LOCK.lock().await;
    let app_data_dir = common::app_data_dir(app)?;
    let mut config = common::config_snapshot(state);
    let info = operation(&app_data_dir, &mut config).await?;
    common::with_config_mut(state, |current| *current = config.clone());
    common::persist_config(app, &config)?;
    if push {
        common::schedule_sidecar_push(app, &info.id);
    }
    Ok(info)
}

my_reader_bindings::desktop_service! {
    "services/library_service.rs";
    LibraryService;
    context register;
    push create_myreader_library = create_myreader_library_with_scope_sync;
    push create_default_myreader_library = create_default_myreader_library_with_scope_sync;
    open_myreader_library = open_myreader_library_with_scope_sync;
    create_remote_myreader_library = create_remote_myreader_library_with_scope_sync;
    open_remote_myreader_library = open_remote_myreader_library_with_scope_sync;
    add_library = add_library_with_scope_sync;
    add_webdav_library = add_webdav_library_with_scope_sync;
    add_onedrive_library = add_onedrive_library_with_scope_sync;
    add_remote_library = add_remote_library_with_scope_sync;
}

#[tauri::command]
pub async fn remove_library<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), AppError> {
    info!("Start to remove library. id: \"{id}\"");
    let _add_guard = LIBRARY_ADD_LOCK.lock().await;
    let result = async {
        let app_data_dir = common::app_data_dir(&app)?;
        let mut config = common::config_snapshot(&state);
        LibraryService::remove_library(&app_data_dir, &id, &mut config).await?;
        common::with_config_mut(&state, |current| {
            current.libraries = config.libraries;
            current.active_library_id = config.active_library_id;
        });
        Ok(())
    }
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
        })?;
        let snapshot = common::config_snapshot(&state);
        common::persist_config(&app, &snapshot)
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
