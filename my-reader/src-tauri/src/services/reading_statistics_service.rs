use my_reader_core::models::ReadingStatistics;
use std::path::Path;

use crate::error::AppError;
use crate::models::AppConfig;
use crate::services::library_service::LibraryService;
use crate::utils::paths::{library_root_path, library_sidecar_path};

pub struct ReadingStatisticsService;

fn timestamp(value: f64, name: &str) -> Result<i64, AppError> {
    const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
    if !(0.0..=MAX_SAFE_INTEGER).contains(&value) || value.fract() != 0.0 {
        return Err(AppError::Config(format!("INVALID_{name}")));
    }
    Ok(value as i64)
}

impl ReadingStatisticsService {
    #[allow(clippy::too_many_arguments)]
    pub async fn add_session_interval_for_library(
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: Option<&str>,
        id: &str,
        book_id: i64,
        format: &str,
        local_day: &str,
        started_at: f64,
        duration_seconds: i64,
        updated_at: f64,
    ) -> Result<(), AppError> {
        let started_at = timestamp(started_at, "READING_SESSION_STARTED_AT")?;
        let updated_at = timestamp(updated_at, "READING_SESSION_UPDATED_AT")?;
        let library = LibraryService::resolve_library(library_id, config)?;
        my_reader_core::api::reading::ReadingService::add_reading_session_interval(
            &library_sidecar_path(&library, app_data_dir),
            &library_root_path(&library, app_data_dir),
            id,
            book_id,
            format,
            local_day,
            started_at,
            duration_seconds,
            updated_at,
        )
        .await?;
        Ok(())
    }
}

my_reader_bindings::shared_api!(service statistics);
