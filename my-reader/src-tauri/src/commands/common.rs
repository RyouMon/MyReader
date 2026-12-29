//! Shared helpers for the `commands::*` modules. Centralises two repeated boilerplate
//! patterns:
//!
//! - `config_snapshot` / `with_config_mut` — replace 30+ inline
//!   `state.lock().unwrap_or_else(|e| e.into_inner())` clones.
//! - `app_data_dir` — replace 15+ inline `app.path().app_data_dir().map_err(...)?` blocks,
//!   and eliminate the silent inconsistency between the two error-mapping forms (some
//!   sites used the bare `?`, producing a different `AppError` variant for the same
//!   failure). Every failure now maps to `AppError::Config("APP_DATA_DIR_ERROR: …")`.
//!
//! These helpers are intentionally `pub(crate)` — they are internal plumbing for the
//! command layer, not part of the crate's public API surface for integration tests.

pub(crate) use crate::utils::unix_epoch_millis;
use std::path::PathBuf;

use tauri::{AppHandle, Manager, Runtime, State};

use crate::commands::AppState;
use crate::error::AppError;
use crate::models::AppConfig;
use crate::services::sidecar_sync_scheduler::{
    SidecarSyncReason, SidecarSyncScheduler, SidecarSyncTiming,
};
use crate::services::sync_service::SidecarSyncMode;

/// Clone the current `AppConfig` out of managed state. Safe to call from `async` paths
/// since the lock is released before this returns (the snapshot is owned).
pub(crate) fn config_snapshot(state: &State<'_, AppState>) -> AppConfig {
    state.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Mutate the managed `AppConfig` under the lock. **Do not call across `.await`** —
/// `MutexGuard<AppConfig>` is not `Send`. After an async Core write, publish only
/// the affected fields so unrelated changes made during the await survive.
pub(crate) fn with_config_mut<F, R>(state: &State<'_, AppState>, f: F) -> R
where
    F: FnOnce(&mut AppConfig) -> R,
{
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    f(&mut guard)
}

/// Resolve `app_data_dir` with the canonical error mapping. Replaces both inline forms
/// (`map_err(...)` and bare `?`) so every command produces the same error shape.
pub(crate) fn app_data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, AppError> {
    app.path()
        .app_data_dir()
        .map_err(|e| AppError::Config(format!("APP_DATA_DIR_ERROR: {e}")))
}

pub(crate) fn schedule_sidecar_push<R: Runtime>(app: &AppHandle<R>, library_id: &str) {
    if let Some(scheduler) = app.try_state::<SidecarSyncScheduler>() {
        scheduler.request(
            library_id,
            SidecarSyncMode::PushOnly,
            SidecarSyncReason::LocalChange,
            SidecarSyncTiming::Debounced,
        );
    }
}

pub(crate) fn schedule_sidecar_pull<R: Runtime>(
    app: &AppHandle<R>,
    library_id: &str,
    reason: SidecarSyncReason,
) {
    if let Some(scheduler) = app.try_state::<SidecarSyncScheduler>() {
        scheduler.request(
            library_id,
            SidecarSyncMode::Full,
            reason,
            SidecarSyncTiming::Immediate,
        );
    }
}
