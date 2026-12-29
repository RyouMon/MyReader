use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_specta::Event;
use tracing::{debug, error, info};

use crate::commands::common;
use crate::commands::AppState;
use crate::error::AppError;
use crate::models::{JsonAny, ReadingProgressDto};
use crate::services::library_service::LibraryService;
use crate::services::progress_service::ProgressService;
use my_reader_core::models::ReadingPositionCandidate;

#[derive(Debug, Clone, Serialize, specta::Type, Event)]
#[tauri_specta(event_name = "reading_progress")]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReadingProgressChangedPayload {
    library_id: String,
    book_id: i64,
    format: String,
    locator: serde_json::Value,
    display_progression: Option<f64>,
}

fn emit_reading_progress_changed<R: tauri::Runtime>(
    app: &AppHandle<R>,
    library_id: &str,
    book_id: i64,
    format: &str,
    locator: &serde_json::Value,
    display_progression: Option<f64>,
) {
    let payload = ReadingProgressChangedPayload {
        library_id: library_id.to_string(),
        book_id,
        format: format.to_string(),
        locator: locator.clone(),
        display_progression,
    };
    if let Err(e) = payload.emit(app) {
        debug!("Failed to emit reading progress event. error: {e}");
    }
}

my_reader_bindings::desktop_service! {
    "services/progress_service.rs";
    ProgressService;
    context library;
    get_reading_progress = get_reading_progress_for_library;
    list_reading_progress = list_reading_progress_for_library;
    list_reading_position_candidates = list_reading_position_candidates_for_library;
}

#[tauri::command]
pub async fn set_reading_progress<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: Option<String>,
    book_id: i64,
    format: String,
    locator: JsonAny,
    display_progression: Option<f64>,
) -> Result<(), AppError> {
    info!(
        "Start to set reading progress. library id: {library_id:?}, book id: {book_id}, format: \"{}\"",
        format
    );
    let app_data_dir = common::app_data_dir(&app)?;
    let config = common::config_snapshot(&state);
    let resolved_library = LibraryService::resolve_library(library_id.as_deref(), &config)?;

    let result = ProgressService::set_reading_progress_for_library(
        &app_data_dir,
        &config,
        Some(&resolved_library.id),
        book_id,
        &format,
        &locator.0,
        display_progression,
    )
    .await;

    match &result {
        Ok(()) => info!("Success to set reading progress. book id: {book_id}, format: \"{format}\""),
        Err(err) => error!(
            "Failed to set reading progress. requested library id: {library_id:?}, book id: {book_id}, format: \"{}\", error: {err}",
            format
        ),
    }

    if result.is_ok() {
        common::schedule_sidecar_push(&app, &resolved_library.id);
        emit_reading_progress_changed(
            &app,
            &resolved_library.id,
            book_id,
            &format,
            &locator.0,
            display_progression,
        );
    }

    result
}
