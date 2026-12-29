use tauri::{AppHandle, Manager, State};
use tracing::info;

use crate::commands::common;
use crate::commands::AppState;
use crate::error::AppError;
use crate::models::{BookDetail, BookEntry, ImportBookOutcome, LibraryConfig, PaginatedBooks};
use crate::services::book_service::BookService;
use crate::services::book_transfer_scheduler::BookTransferScheduler;
use crate::services::library_service::LibraryService;

fn resolve_library<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &State<'_, AppState>,
    library_id: Option<&str>,
) -> Result<(std::path::PathBuf, LibraryConfig), AppError> {
    let app_data_dir = common::app_data_dir(app)?;
    let config = common::config_snapshot(state);
    let library = LibraryService::resolve_library(library_id, &config)?;
    Ok((app_data_dir, library))
}

my_reader_bindings::desktop_service! {
    "services/book_service.rs";
    BookService;
    context book;
    get_books = get_library_books;
    required query_catalog_books = query_catalog_books;
    required get_catalog_navigation = catalog_navigation;
    required list_pending_book_uploads = pending_book_upload_uuids;
    required has_local_only_books = has_local_only_books;
    get_books_page = get_library_books_page;
    get_book_detail = get_library_book_detail;
    get_series_books = get_library_series_books;
}

#[tauri::command]
pub async fn import_book<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: Option<String>,
    source_file_path: String,
    title: Option<String>,
    authors: Vec<String>,
) -> Result<ImportBookOutcome, AppError> {
    let started_at = std::time::Instant::now();
    info!("Start to import book. library id: {library_id:?}");
    let (app_data_dir, library) = resolve_library(&app, &state, library_id.as_deref())?;
    let result = BookService::import_book(
        &crate::config::config_path(&app_data_dir),
        &library,
        &app_data_dir,
        my_reader_core::models::ImportBookRequest {
            source_file_path,
            source_file_name: None,
            title,
            authors,
            recorded_at_ms: common::unix_epoch_millis(),
            consume_source_file: false,
        },
    )
    .await?;
    info!(
        "Success to import book. library id: \"{}\", duration: {} ms",
        library.id,
        started_at.elapsed().as_millis()
    );
    if library.is_remote() {
        if let Some(scheduler) = app.try_state::<BookTransferScheduler>() {
            if let Some(book_uuid) = result.book.as_ref().and_then(|book| book.uuid.as_deref()) {
                scheduler.request_book(library.id, book_uuid);
            } else {
                scheduler.request(library.id);
            }
        }
    } else {
        common::schedule_sidecar_push(&app, &library.id);
    }
    Ok(result)
}

#[tauri::command]
pub fn request_book_upload(
    state: State<'_, AppState>,
    scheduler: State<'_, BookTransferScheduler>,
    library_id: String,
    book_uuid: String,
) -> Result<(), AppError> {
    let config = common::config_snapshot(&state);
    BookService::request_book_upload(&config, &scheduler, &library_id, &book_uuid)
}

// A missing field uses serde's default (None). An explicit null clears the field.
fn deserialize_patch_field<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de>,
{
    serde::Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Default, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BookMetadataPatchInput {
    #[serde(default, deserialize_with = "deserialize_patch_field")]
    #[specta(type = Option<String>)]
    pub comment: Option<Option<String>>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default, deserialize_with = "deserialize_patch_field")]
    #[specta(type = Option<String>)]
    pub series: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_patch_field")]
    #[specta(type = Option<f64>)]
    pub series_index: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_patch_field")]
    #[specta(type = Option<String>)]
    pub publisher: Option<Option<String>>,
}

#[tauri::command]
pub async fn update_book_metadata<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: Option<String>,
    book_id: i64,
    title: String,
    authors: Vec<String>,
    patch: Option<BookMetadataPatchInput>,
) -> Result<BookEntry, AppError> {
    let (app_data_dir, library) = resolve_library(&app, &state, library_id.as_deref())?;
    let patch = patch.unwrap_or_default();
    let result = BookService::update_local_book_metadata(
        &crate::config::config_path(&app_data_dir),
        &library,
        &app_data_dir,
        my_reader_core::models::UpdateBookMetadataRequest {
            book_id,
            title,
            authors,
            comment: patch.comment,
            tags: patch.tags,
            series: patch.series,
            series_index: patch.series_index,
            publisher: patch.publisher,
            recorded_at_ms: common::unix_epoch_millis(),
        },
    )
    .await?;
    common::schedule_sidecar_push(&app, &library.id);
    Ok(result)
}

#[tauri::command]
pub async fn delete_book<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: Option<String>,
    book_id: i64,
) -> Result<(), AppError> {
    let (app_data_dir, library) = resolve_library(&app, &state, library_id.as_deref())?;
    BookService::delete_local_book(
        &crate::config::config_path(&app_data_dir),
        &library,
        &app_data_dir,
        book_id,
        common::unix_epoch_millis(),
    )
    .await?;
    common::schedule_sidecar_push(&app, &library.id);
    Ok(())
}
