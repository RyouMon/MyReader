use my_reader_core::api::app_update::AppUpdateSnapshot;
use tauri::{AppHandle, State};

use crate::{error::AppError, services::app_update_service::DesktopAppUpdater};

my_reader_bindings::shared_api!(desktop updater);

#[tauri::command]
pub async fn open_app_update_installer<R: tauri::Runtime>(
    app: AppHandle<R>,
    updater: State<'_, DesktopAppUpdater>,
) -> Result<(), AppError> {
    updater.open_installer(&app).await
}
