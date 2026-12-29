use tauri::{AppHandle, State};
use tracing::info;

use crate::commands::common;
use crate::commands::{AppState, PreparedBookSource};
use crate::error::AppError;
use crate::reader_ui_prefs::ReaderUiPreferences;
use crate::services::reader_service::ReaderService;
use crate::services::reader_window_service::ReaderWindowService;
use crate::streamer::StreamerState;

my_reader_bindings::desktop_service! {
    "services/reader_service.rs";
    ReaderService;
    context plain;
    write_epub_readium_manifest;
}

#[tauri::command]
pub fn set_reader_traffic_lights_visible<R: tauri::Runtime>(
    window: tauri::Window<R>,
    visible: bool,
    x: i32,
    y: i32,
    reposition: bool,
) -> Result<(), AppError> {
    ReaderWindowService::set_traffic_lights_visible(window, visible, x, y, reposition)
}

my_reader_bindings::desktop_service! {
    "services/reader_service.rs";
    ReaderService;
    context book;
    prepare_book_source = prepare_library_book_source;
}

#[tauri::command]
pub async fn close_book_streamer(
    streamer_state: State<'_, StreamerState>,
    library_id: String,
    book_id: i64,
) -> Result<(), AppError> {
    ReaderService::close_streamer(&streamer_state, &library_id, book_id).await;
    info!(
        "Closed EPUB streamer for library: {}, book: {}",
        library_id, book_id
    );
    Ok(())
}

my_reader_bindings::desktop_service! {
    "services/reader_service.rs";
    ReaderService;
    context snapshot;
    get_reader_ui_preferences;
}

#[tauri::command]
pub fn set_reader_ui_preferences<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    preferences: ReaderUiPreferences,
) -> Result<(), AppError> {
    info!("Start to set reader UI preferences.");
    let path = crate::config::config_path(&common::app_data_dir(&app)?);
    let (common_preferences, reader_ui) = preferences.to_core_preferences();
    common::with_config_mut(&state, |config| -> Result<(), AppError> {
        my_reader_core::api::config::ConfigService::write_desktop_preferences(
            &path,
            common_preferences,
            reader_ui,
        )?;
        ReaderService::set_reader_ui_preferences(config, preferences);
        Ok(())
    })?;
    info!("Success to set reader UI preferences.");
    Ok(())
}
