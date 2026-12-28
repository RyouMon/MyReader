use std::collections::BTreeMap;

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::commands::{common, AppState};
use crate::error::AppError;
use crate::services::library_service::LibraryService;
use crate::services::reading_statistics_service::ReadingStatisticsService;

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ReadingStatisticsDto {
    pub days: BTreeMap<String, i64>,
    pub total_duration_seconds: i64,
    pub longest_streak_days: u32,
    pub completed_books: u32,
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn add_reading_session_interval<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: Option<String>,
    id: String,
    book_id: i64,
    format: String,
    local_day: String,
    started_at: f64,
    duration_seconds: i64,
    updated_at: f64,
) -> Result<(), AppError> {
    let app_data_dir = common::app_data_dir(&app)?;
    let config = common::config_snapshot(&state);
    let library = LibraryService::resolve_library(library_id.as_deref(), &config)?;
    ReadingStatisticsService::add_session_interval_for_library(
        &app_data_dir,
        &config,
        Some(&library.id),
        &id,
        book_id,
        &format,
        &local_day,
        started_at,
        duration_seconds,
        updated_at,
    )
    .await?;
    common::schedule_sidecar_push(&app, &library.id);
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn get_reading_statistics<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: Option<String>,
    start_day: String,
    end_day: String,
) -> Result<ReadingStatisticsDto, AppError> {
    let app_data_dir = common::app_data_dir(&app)?;
    let config = common::config_snapshot(&state);
    let stats = ReadingStatisticsService::get_reading_statistics_for_library(
        &app_data_dir,
        &config,
        library_id.as_deref(),
        &start_day,
        &end_day,
    )
    .await?;
    Ok(ReadingStatisticsDto {
        days: stats.days,
        total_duration_seconds: stats.total_duration_seconds,
        longest_streak_days: stats.longest_streak_days,
        completed_books: u32::try_from(stats.completed_books).unwrap_or(u32::MAX),
    })
}
