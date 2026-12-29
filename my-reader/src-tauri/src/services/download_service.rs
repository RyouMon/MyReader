use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::AsyncReadExt;
use my_reader_core::api::content::{DownloadCancellation, DownloadCoordinator};
use my_reader_core::models::{DownloadTaskRequest, FileLocalState};
use tauri::{AppHandle, Emitter, Runtime};
use tauri_specta::Event;
use tokio::io::AsyncWriteExt;
use tracing::{debug, info, warn};

use crate::error::{AppError, ErrorKind};
use crate::models::{
    AppConfig, BookFileStateDto, FileStateDto, FileStateRequestDto, LibraryConfig,
};
use crate::services::library_service::LibraryService;
use crate::storage::from_data_source;
use crate::utils::paths::{
    compute_book_relative_path, library_catalog, library_root_path, library_sidecar_path,
};

const DOWNLOAD_CHUNK_SIZE: usize = 256 * 1024;
const DOWNLOAD_EVENT_THROTTLE_BYTES: u64 = 256 * 1024;

#[derive(Debug, Clone, Copy, serde::Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    RemoteOnly,
    Starting,
    Downloading,
    Done,
    Error,
    Cancelled,
}

/// Progress payload emitted during book file downloads.
#[derive(Debug, Clone, serde::Serialize, specta::Type, Event)]
#[tauri_specta(event_name = "download_progress")]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
    pub library_id: String,
    pub book_id: i64,
    pub format: String,
    pub status: DownloadStatus,
    pub bytes_written: i64,
    pub total_bytes: Option<i64>,
    pub error: Option<String>,
    pub failure: Option<ErrorKind>,
}

#[allow(clippy::too_many_arguments)]
fn emit_download_progress<R: Runtime>(
    app: &AppHandle<R>,
    library_id: &str,
    book_id: i64,
    format: &str,
    status: DownloadStatus,
    bytes_written: u64,
    total_bytes: Option<u64>,
    error: Option<&AppError>,
) {
    let event_name = format!("download_progress/{library_id}/{book_id}/{format}");
    let payload = DownloadProgressPayload {
        library_id: library_id.to_string(),
        book_id,
        format: format.to_string(),
        status,
        bytes_written: bytes_written as i64,
        total_bytes: total_bytes.map(|v| v as i64),
        error: error.map(ToString::to_string),
        failure: error.map(AppError::as_kind),
    };
    if let Err(e) = payload.emit(app) {
        debug!("Failed to emit global download progress event. error: {e}");
    }
    if let Err(e) = app.emit(&event_name, payload) {
        debug!("Failed to emit download progress event. event: \"{event_name}\", error: {e}");
    }
}

fn is_cancelled(cancellation: &Option<DownloadCancellation>) -> bool {
    cancellation
        .as_ref()
        .is_some_and(DownloadCancellation::is_cancelled)
}

struct BookDownloadTarget<'a> {
    local_path: &'a Path,
    sidecar_root: &'a Path,
    book_relative_path: &'a str,
}

/// Adapts the shared download coordinator to Tauri events and background tasks.
#[derive(Clone)]
pub struct DownloadService {
    coordinator: Arc<DownloadCoordinator>,
}

impl DownloadService {
    fn locally_available_state(local_state: &str) -> bool {
        matches!(local_state, "present" | "local_only" | "dirty_push")
    }

    pub fn new() -> Self {
        Self {
            coordinator: Arc::new(
                DownloadCoordinator::new(usize::MAX)
                    .expect("desktop download concurrency must be positive"),
            ),
        }
    }

    pub fn register_download_task(
        &self,
        request: DownloadTaskRequest,
    ) -> Result<Option<(String, DownloadCancellation)>, AppError> {
        let enqueued = self.coordinator.enqueue(request)?;
        if !enqueued.inserted {
            return Ok(None);
        }
        let task_id = enqueued.task.id;
        if self.coordinator.claim(&task_id).is_none() && !self.coordinator.is_cancelled(&task_id) {
            self.coordinator.release(&task_id);
            return Ok(None);
        }
        let Some(cancellation) = self.coordinator.cancellation_token(&task_id) else {
            self.coordinator.release(&task_id);
            return Err(AppError::Task(format!(
                "DOWNLOAD_CANCELLATION_TOKEN_MISSING: {task_id}"
            )));
        };
        Ok(Some((task_id, cancellation)))
    }

    pub fn release_download_task(&self, task_id: &str) -> bool {
        self.coordinator.release(task_id)
    }

    pub fn is_download_active(&self, library_id: &str, relative_path: &str) -> bool {
        self.coordinator.is_active(library_id, relative_path)
    }

    pub fn cancel_download_path(&self, library_id: &str, relative_path: &str) -> bool {
        self.coordinator.cancel_by_key(library_id, relative_path)
    }

    pub fn start(
        &self,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Option<DownloadCancellation> {
        let key = Self::book_download_key(book_id, format);
        self.register_download_task(DownloadTaskRequest {
            id: format!("{library_id}:{key}"),
            library_id: library_id.to_owned(),
            book_id: Some(book_id.to_string()),
            format: Some(Self::normalize_format(format)),
            relative_path: key.clone(),
            dedupe_key: Some(key),
            label: String::new(),
        })
        .ok()
        .flatten()
        .map(|(_, cancellation)| cancellation)
    }

    pub fn is_active(&self, library_id: &str, book_id: i64, format: &str) -> bool {
        self.is_download_active(library_id, &Self::book_download_key(book_id, format))
    }

    pub fn cancel(&self, library_id: &str, book_id: i64, format: &str) -> bool {
        self.cancel_download_path(library_id, &Self::book_download_key(book_id, format))
    }

    pub fn finish(&self, library_id: &str, book_id: i64, format: &str) {
        self.release_download_task(&format!(
            "{library_id}:{}",
            Self::book_download_key(book_id, format)
        ));
    }

    /// Enqueue a book file download. Returns an empty string immediately; the actual
    /// download runs in a background task. If a download for the same key is already
    /// active, this is a no-op deduplication.
    pub async fn enqueue_book_file_download<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Result<String, AppError> {
        let fmt = format.to_uppercase();
        if self.is_active(library_id, book_id, &fmt) {
            info!(
                "Download already in progress, return existing path. library id: \"{}\", book id: {}, format: \"{}\"",
                library_id, book_id, fmt
            );
            return Ok(String::new());
        }
        let lib = Self::resolve_remote_library(config, library_id)?;
        let lib_root = library_root_path(&lib, app_data_dir);
        let file_path = Self::resolve_book_file_path(app_data_dir, &lib, book_id, &fmt).await?;
        let relative_path = compute_book_relative_path(&file_path, &lib_root)?;
        let registered = self.register_download_task(DownloadTaskRequest {
            id: format!("{library_id}:{relative_path}"),
            library_id: library_id.to_owned(),
            book_id: Some(book_id.to_string()),
            format: Some(fmt.clone()),
            relative_path,
            dedupe_key: Some(Self::book_download_key(book_id, &fmt)),
            label: String::new(),
        })?;
        let Some((task_id, cancellation)) = registered else {
            info!(
                "Download already in progress, return existing path. library id: \"{}\", book id: {}, format: \"{}\"",
                library_id, book_id, fmt
            );
            return Ok(String::new());
        };

        emit_download_progress(
            app,
            library_id,
            book_id,
            &fmt,
            DownloadStatus::Starting,
            0,
            None,
            None,
        );

        let app_clone = app.clone();
        let app_data_dir = app_data_dir.to_path_buf();
        let config = config.clone();
        let library_id_clone = library_id.to_string();
        let fmt_clone = fmt.clone();
        let service_clone = self.clone();

        tauri::async_runtime::spawn(async move {
            let result = DownloadService::execute_download(
                &app_clone,
                &app_data_dir,
                &config,
                &library_id_clone,
                book_id,
                &fmt,
                cancellation,
            )
            .await;

            if let Err(e) = &result {
                if !matches!(e, AppError::Config(msg) if msg.starts_with("BOOK_DOWNLOAD_CANCELLED"))
                {
                    DownloadService::emit_download_error(
                        &app_clone,
                        &library_id_clone,
                        book_id,
                        &fmt_clone,
                        e,
                    );
                }
            }

            match &result {
                Ok(_) => {
                    service_clone.coordinator.complete(&task_id);
                }
                Err(error) if !service_clone.coordinator.is_cancelled(&task_id) => {
                    service_clone.coordinator.fail(&task_id, error.to_string());
                }
                Err(_) => {}
            }
            service_clone.coordinator.release(&task_id);
            result
        });

        Ok(String::new())
    }

    /// Check file state and overlay any currently active in-memory download.
    pub async fn check_file_state_with_active_download(
        &self,
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Result<FileStateDto, AppError> {
        let fmt = Self::normalize_format(format);
        let mut dto =
            Self::check_file_state(app_data_dir, config, library_id, book_id, &fmt).await?;
        if !Self::locally_available_state(&dto.local_state)
            && self
                .coordinator
                .is_active(library_id, &Self::book_download_key(book_id, &fmt))
        {
            dto.local_state = "downloading".into();
        }
        Ok(dto)
    }

    /// Check a batch of file states and overlay any currently active in-memory downloads.
    pub async fn check_file_states_with_active_download(
        &self,
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        requests: &[FileStateRequestDto],
    ) -> Result<Vec<BookFileStateDto>, AppError> {
        let mut rows = Self::check_file_states(app_data_dir, config, library_id, requests).await?;
        for row in &mut rows {
            if !Self::locally_available_state(&row.local_state)
                && self.coordinator.is_active(
                    library_id,
                    &Self::book_download_key(row.book_id, &row.format),
                )
            {
                row.local_state = "downloading".into();
            }
        }
        Ok(rows)
    }

    /// Cancel a remote library download and broadcast the terminal state.
    pub fn cancel_book_download<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Result<bool, AppError> {
        let fmt = Self::normalize_format(format);
        Self::resolve_remote_library(config, library_id)?;
        let cancelled =
            self.cancel_download_path(library_id, &Self::book_download_key(book_id, &fmt));
        if cancelled {
            Self::emit_download_status(app, library_id, book_id, &fmt, DownloadStatus::Cancelled);
        }
        Ok(cancelled)
    }

    /// Delete a remote library's local cached file and broadcast the remote-only state.
    pub async fn delete_local_book_file<R: Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Result<(), AppError> {
        let fmt = Self::normalize_format(format);
        Self::delete_local_file(app_data_dir, config, library_id, book_id, &fmt).await?;
        Self::emit_download_status(app, library_id, book_id, &fmt, DownloadStatus::RemoteOnly);
        Ok(())
    }

    pub fn emit_download_status<R: Runtime>(
        app: &AppHandle<R>,
        library_id: &str,
        book_id: i64,
        format: &str,
        status: DownloadStatus,
    ) {
        emit_download_progress(app, library_id, book_id, format, status, 0, None, None);
    }

    /// Emit a download error event to the frontend.
    pub fn emit_download_error<R: Runtime>(
        app: &AppHandle<R>,
        library_id: &str,
        book_id: i64,
        format: &str,
        error: &AppError,
    ) {
        emit_download_progress(
            app,
            library_id,
            book_id,
            format,
            DownloadStatus::Error,
            0,
            None,
            Some(error),
        );
    }

    /// Check whether a book file already exists locally in the library container.
    pub async fn is_book_file_present(local_path: &Path) -> bool {
        match tokio::fs::metadata(local_path).await {
            Ok(meta) => meta.is_file() && meta.len() > 0,
            Err(_) => false,
        }
    }

    /// Normalize a book format string to uppercase.
    fn normalize_format(format: &str) -> String {
        format.to_uppercase()
    }

    fn book_download_key(book_id: i64, format: &str) -> String {
        format!("book:{book_id}:{}", Self::normalize_format(format))
    }

    async fn get_stored_file_state(
        sidecar_root: &Path,
        path: &str,
    ) -> Result<Option<my_reader_core::models::FileState>, AppError> {
        Ok(
            my_reader_core::api::content::ContentService::get_file_state(sidecar_root, path)
                .await?,
        )
    }

    /// Resolve a library and reject file mutations against original local Calibre files.
    fn resolve_remote_library(
        config: &AppConfig,
        library_id: &str,
    ) -> Result<LibraryConfig, AppError> {
        let lib = LibraryService::resolve_library(Some(library_id), config)?;
        if !lib.is_remote() {
            return Err(AppError::Config(
                "LOCAL_LIBRARY_FILE_ACTION_NOT_ALLOWED".into(),
            ));
        }
        Ok(lib)
    }

    /// Resolve the absolute local path for a specific book format.
    pub async fn resolve_book_file_path(
        app_data_dir: &Path,
        lib: &LibraryConfig,
        book_id: i64,
        format: &str,
    ) -> Result<PathBuf, AppError> {
        let catalog = library_catalog(lib, app_data_dir);
        let book_format = catalog
            .get_library_book_format(book_id, format)
            .await?
            .ok_or_else(|| {
                AppError::NotFound(format!(
                    "BOOK_FORMAT_NOT_FOUND: book={book_id}, format={format}"
                ))
            })?;
        Ok(catalog.content_root.join(book_format.relative_path))
    }

    /// Resolve an existing, complete local book file for native file actions.
    pub async fn resolve_available_book_file_path(
        &self,
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Result<PathBuf, AppError> {
        let state = self
            .check_file_state_with_active_download(
                app_data_dir,
                config,
                library_id,
                book_id,
                format,
            )
            .await?;
        if !Self::locally_available_state(&state.local_state) {
            return Err(AppError::NotFound("BOOK_FILE_NOT_AVAILABLE_LOCALLY".into()));
        }

        let lib = LibraryService::resolve_library(Some(library_id), config)?;
        // Keep Windows verbatim prefixes consistent until after the containment check.
        let root = std::fs::canonicalize(library_root_path(&lib, app_data_dir))?;
        let path = std::fs::canonicalize(root.join(state.path))?;
        if !path.starts_with(&root) {
            return Err(AppError::Config("BOOK_FILE_OUTSIDE_LIBRARY".into()));
        }
        Ok(dunce::simplified(&path).to_path_buf())
    }

    /// Build an OpenDAL operator for a remote library's data source.
    pub async fn build_operator_for_library(
        lib: &LibraryConfig,
        config: &AppConfig,
    ) -> Result<opendal::Operator, AppError> {
        let data_source_id = lib
            .data_source_id
            .as_deref()
            .ok_or_else(|| AppError::Config("REMOTE_LIBRARY_MISSING_DATASOURCE".into()))?;
        let source = config
            .data_sources
            .iter()
            .find(|s| s.id == data_source_id)
            .cloned()
            .ok_or_else(|| AppError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}")))?;
        from_data_source(&source).await
    }

    /// Check the local cache state of a book file.
    pub async fn check_file_state(
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Result<FileStateDto, AppError> {
        let format = Self::normalize_format(format);
        let lib = LibraryService::resolve_library(Some(library_id), config)?;
        let lib_root = library_root_path(&lib, app_data_dir);
        let file_path = Self::resolve_book_file_path(app_data_dir, &lib, book_id, &format).await?;
        let relative_path = compute_book_relative_path(&file_path, &lib_root)?;
        let sidecar_root = library_sidecar_path(&lib, app_data_dir);

        let row = Self::get_stored_file_state(&sidecar_root, &relative_path).await?;

        let present = Self::is_book_file_present(&file_path).await
            && (!lib.is_remote() || row.as_ref().is_some_and(|r| r.is_locally_available()));
        let local_state = if present {
            row.as_ref()
                .map(|state| state.local_state.as_str())
                .unwrap_or("present")
        } else if row
            .as_ref()
            .is_some_and(|state| state.local_state == FileLocalState::SourceMissing)
        {
            "source_missing"
        } else {
            "remote_only"
        };

        Ok(FileStateDto {
            path: relative_path,
            local_state: local_state.to_string(),
            local_size: if present {
                row.and_then(|r| r.local_size)
            } else {
                None
            },
        })
    }

    /// Check the local cache state of multiple book files using one Calibre DB
    /// connection and one sidecar file_state query.
    pub async fn check_file_states(
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        requests: &[FileStateRequestDto],
    ) -> Result<Vec<BookFileStateDto>, AppError> {
        if requests.is_empty() {
            return Ok(Vec::new());
        }

        let lib = LibraryService::resolve_library(Some(library_id), config)?;
        let catalog = library_catalog(&lib, app_data_dir);
        let normalized_requests: Vec<_> = requests
            .iter()
            .map(|item| FileStateRequestDto {
                book_id: item.book_id,
                format: Self::normalize_format(&item.format),
            })
            .collect();
        let file_paths = catalog
            .get_library_book_file_paths(&normalized_requests)
            .await?;

        let mut relative_paths = Vec::with_capacity(normalized_requests.len());
        let mut resolved_requests = Vec::with_capacity(normalized_requests.len());
        for FileStateRequestDto { book_id, format } in normalized_requests {
            let key = (book_id, format.clone());
            let file_path = file_paths.get(&key).cloned().ok_or_else(|| {
                AppError::NotFound(format!(
                    "BOOK_FORMAT_NOT_FOUND: book={}, format={}",
                    book_id, format
                ))
            })?;
            let relative_path = compute_book_relative_path(&file_path, &catalog.content_root)?;
            relative_paths.push(relative_path.clone());
            resolved_requests.push((book_id, format, file_path, relative_path));
        }

        let rows_by_path = if lib.is_remote() {
            my_reader_core::api::content::ContentService::get_file_states(
                &catalog.sidecar_root,
                &relative_paths,
            )
            .await?
        } else {
            HashMap::new()
        };

        let mut result = Vec::with_capacity(resolved_requests.len());
        for (book_id, format, file_path, relative_path) in resolved_requests {
            let row = rows_by_path.get(&relative_path);
            let present = Self::is_book_file_present(&file_path).await
                && (!lib.is_remote() || row.is_some_and(|row| row.is_locally_available()));
            result.push(BookFileStateDto {
                book_id,
                format,
                path: relative_path,
                local_state: if present {
                    row.map(|state| state.local_state.as_str())
                        .unwrap_or("present")
                } else if row
                    .is_some_and(|state| state.local_state == FileLocalState::SourceMissing)
                {
                    "source_missing"
                } else {
                    "remote_only"
                }
                .to_string(),
                local_size: if present {
                    row.and_then(|row| row.local_size)
                } else {
                    None
                },
            });
        }

        Ok(result)
    }

    /// Delete a locally cached book file and reset its state to remote_only.
    pub async fn delete_local_file(
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
    ) -> Result<(), AppError> {
        let format = Self::normalize_format(format);
        let lib = Self::resolve_remote_library(config, library_id)?;
        let lib_root = library_root_path(&lib, app_data_dir);
        let file_path = Self::resolve_book_file_path(app_data_dir, &lib, book_id, &format).await?;
        let relative_path = compute_book_relative_path(&file_path, &lib_root)?;
        let sidecar_root = library_sidecar_path(&lib, app_data_dir);

        if tokio::fs::try_exists(&file_path).await.unwrap_or(false) {
            tokio::fs::remove_file(&file_path)
                .await
                .map_err(|e| AppError::Config(format!("BOOK_FILE_DELETE_FAILED: {e}")))?;
        }

        my_reader_core::api::content::ContentService::mark_file_remote_only(
            &sidecar_root,
            &relative_path,
        )
        .await?;
        Ok(())
    }

    /// Execute a full download workflow: resolve paths, build operator for remote libraries,
    /// and stream the file into the local container. This is intended to run inside the
    /// detached task spawned by the `download_book_file` command.
    #[allow(clippy::too_many_arguments)]
    pub async fn execute_download<R: Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: &str,
        book_id: i64,
        format: &str,
        cancellation: DownloadCancellation,
    ) -> Result<String, AppError> {
        let format = Self::normalize_format(format);
        let lib = Self::resolve_remote_library(config, library_id)?;
        let file_path = Self::resolve_book_file_path(app_data_dir, &lib, book_id, &format).await?;

        let lib_root = library_root_path(&lib, app_data_dir);
        let relative_path = compute_book_relative_path(&file_path, &lib_root)?;
        let sidecar_root = library_sidecar_path(&lib, app_data_dir);
        let op = Self::build_operator_for_library(&lib, config).await?;
        let expected_content = if lib.is_myreader() {
            Some(
                my_reader_core::api::catalog::CatalogService::get_myreader_book_content(
                    &sidecar_root,
                    &lib_root,
                    book_id,
                    &format,
                )
                .await?,
            )
        } else {
            None
        };

        Self::download_book_file(
            app,
            &op,
            lib.source_path.as_deref(),
            &file_path,
            &relative_path,
            library_id,
            book_id,
            &format,
            &sidecar_root,
            expected_content.as_ref(),
            Some(cancellation),
        )
        .await
        .map(|p| p.to_string_lossy().to_string())
    }

    /// Download a single book file from remote storage into the local container.
    /// Emits progress events on a Tauri channel.
    #[allow(clippy::too_many_arguments)]
    pub async fn download_book_file<R: Runtime>(
        app: &AppHandle<R>,
        op: &opendal::Operator,
        source_path: Option<&str>,
        local_path: &Path,
        book_relative_path: &str,
        library_id: &str,
        book_id: i64,
        format: &str,
        sidecar_root: &Path,
        expected_content: Option<&my_reader_core::models::BookContent>,
        cancellation: Option<DownloadCancellation>,
    ) -> Result<PathBuf, AppError> {
        let relative_local = book_relative_path.replace('\\', "/");
        info!(
            "Start to download book file. library id: \"{}\", book id: {}, format: \"{}\", local: \"{}\", relative: \"{}\"",
            library_id, book_id, format, local_path.display(), relative_local
        );

        // Errors and cancellation are emitted by the caller (download command) so
        // that setup failures before this service is reached are also reported to
        // the frontend without duplicate events.
        let result = Self::download_book_file_inner(
            app,
            op,
            source_path,
            local_path,
            &relative_local,
            library_id,
            book_id,
            format,
            sidecar_root,
            expected_content,
            cancellation,
        )
        .await;

        if result.is_err() {
            if let Err(cleanup_err) =
                Self::reset_failed_download(local_path, sidecar_root, &relative_local).await
            {
                warn!(
                    "Failed to reset failed book download. path: \"{}\", error: {cleanup_err}",
                    local_path.display()
                );
            }
        }

        result
    }

    #[allow(clippy::too_many_arguments)]
    async fn download_book_file_inner<R: Runtime>(
        app: &AppHandle<R>,
        op: &opendal::Operator,
        source_path: Option<&str>,
        local_path: &Path,
        book_relative_path: &str,
        library_id: &str,
        book_id: i64,
        format: &str,
        sidecar_root: &Path,
        expected_content: Option<&my_reader_core::models::BookContent>,
        cancellation: Option<DownloadCancellation>,
    ) -> Result<PathBuf, AppError> {
        if let Some(local_size) =
            Self::cached_book_file_size(local_path, sidecar_root, book_relative_path).await?
        {
            info!(
                "Book file already present locally, skip download. library id: \"{}\", book id: {}, format: \"{}\"",
                library_id, book_id, format
            );
            emit_download_progress(
                app,
                library_id,
                book_id,
                format,
                DownloadStatus::Done,
                local_size,
                Some(local_size),
                None,
            );
            return Ok(local_path.to_path_buf());
        }

        let remote_path = my_reader_core::api::content::ContentService::resolve_remote_file_path(
            source_path,
            book_relative_path,
        )?;
        info!(
            "Resolved remote book file path. library id: \"{}\", book id: {}, format: \"{}\", remote: \"{}\"",
            library_id, book_id, format, remote_path
        );

        let target = BookDownloadTarget {
            local_path,
            sidecar_root,
            book_relative_path,
        };
        let (async_reader, total_bytes) = Self::prepare_book_stream(
            op,
            &remote_path,
            &target,
            expected_content,
            &cancellation,
            |status, bytes, total| {
                emit_download_progress(app, library_id, book_id, format, status, bytes, total, None)
            },
        )
        .await?;

        let partial_path = partial_download_path(local_path);
        let bytes_written = Self::stream_book_file(
            async_reader,
            &partial_path,
            sidecar_root,
            book_relative_path,
            &cancellation,
            total_bytes,
            |status, bytes, total| {
                emit_download_progress(app, library_id, book_id, format, status, bytes, total, None)
            },
        )
        .await?;

        Self::install_book_download(
            &partial_path,
            local_path,
            sidecar_root,
            book_relative_path,
            expected_content,
        )
        .await?;

        emit_download_progress(
            app,
            library_id,
            book_id,
            format,
            DownloadStatus::Done,
            bytes_written,
            total_bytes,
            None,
        );

        info!(
            "Success to download book file. library id: \"{}\", book id: {}, format: \"{}\", bytes: {}",
            library_id, book_id, format, bytes_written
        );

        Ok(local_path.to_path_buf())
    }

    async fn cached_book_file_size(
        local_path: &Path,
        sidecar_root: &Path,
        book_relative_path: &str,
    ) -> Result<Option<u64>, AppError> {
        let row = Self::get_stored_file_state(sidecar_root, book_relative_path).await?;
        let sidecar_present = row.as_ref().is_some_and(|r| r.is_locally_available());
        if !sidecar_present || !Self::is_book_file_present(local_path).await {
            return Ok(None);
        }
        let local_size = tokio::fs::metadata(local_path)
            .await
            .map(|m| m.len())
            .unwrap_or(0);
        Ok(Some(local_size))
    }

    async fn prepare_book_stream(
        op: &opendal::Operator,
        remote_path: &str,
        target: &BookDownloadTarget<'_>,
        expected_content: Option<&my_reader_core::models::BookContent>,
        cancellation: &Option<DownloadCancellation>,
        on_progress: impl Fn(DownloadStatus, u64, Option<u64>),
    ) -> Result<(opendal::FuturesAsyncReader, Option<u64>), AppError> {
        let BookDownloadTarget {
            local_path,
            sidecar_root,
            book_relative_path,
        } = *target;
        // Ensure parent directory exists.
        if let Some(parent) = local_path.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| AppError::Config(format!("BOOK_FILE_CACHE_DIR_FAILED: {e}")))?;
        }

        // Try to get total size for progress reporting.
        let total_bytes = Self::remote_book_size(
            op,
            remote_path,
            sidecar_root,
            book_relative_path,
            expected_content,
        )
        .await?;

        Self::check_cancelled_before_transfer(
            cancellation,
            local_path,
            sidecar_root,
            book_relative_path,
            total_bytes,
            || on_progress(DownloadStatus::Cancelled, 0, total_bytes),
        )
        .await?;

        on_progress(DownloadStatus::Starting, 0, total_bytes);

        let reader = Self::open_remote_book(
            op,
            remote_path,
            sidecar_root,
            book_relative_path,
            expected_content,
        )
        .await?;

        Self::check_cancelled_before_transfer(
            cancellation,
            local_path,
            sidecar_root,
            book_relative_path,
            total_bytes,
            || on_progress(DownloadStatus::Cancelled, 0, total_bytes),
        )
        .await?;

        let async_reader = reader
            .into_futures_async_read(..)
            .await
            .map_err(|e| AppError::Config(format!("REMOTE_BOOK_FILE_READER_FAILED: {e}")))?;

        Self::check_cancelled_before_transfer(
            cancellation,
            local_path,
            sidecar_root,
            book_relative_path,
            total_bytes,
            || on_progress(DownloadStatus::Cancelled, 0, total_bytes),
        )
        .await?;

        Ok((async_reader, total_bytes))
    }

    async fn check_cancelled_before_transfer(
        cancellation: &Option<DownloadCancellation>,
        local_path: &Path,
        sidecar_root: &Path,
        book_relative_path: &str,
        total_bytes: Option<u64>,
        on_cancel: impl FnOnce(),
    ) -> Result<(), AppError> {
        if !is_cancelled(cancellation) {
            return Ok(());
        }
        Self::handle_cancel(local_path, sidecar_root, book_relative_path, 0, total_bytes).await?;
        on_cancel();
        Err(AppError::Config("BOOK_DOWNLOAD_CANCELLED".into()))
    }

    async fn remote_book_size(
        op: &opendal::Operator,
        remote_path: &str,
        sidecar_root: &Path,
        book_relative_path: &str,
        expected_content: Option<&my_reader_core::models::BookContent>,
    ) -> Result<Option<u64>, AppError> {
        let total_bytes = match op.stat(remote_path).await {
            Ok(meta) => {
                if let Some(expected) = expected_content {
                    if i64::try_from(meta.content_length()).ok() != Some(expected.size) {
                        return Err(AppError::DataIntegrity(
                            "REMOTE_BOOK_FILE_SIZE_MISMATCH".into(),
                        ));
                    }
                }
                Some(meta.content_length())
            }
            Err(error)
                if expected_content.is_some() && error.kind() == opendal::ErrorKind::NotFound =>
            {
                my_reader_core::api::content::ContentService::mark_file_source_missing(
                    sidecar_root,
                    book_relative_path,
                )
                .await?;
                return Err(AppError::NotFound(format!(
                    "REMOTE_BOOK_FILE_NOT_FOUND: {remote_path}"
                )));
            }
            Err(e) => {
                warn!("Failed to stat remote book file before download. remote: \"{remote_path}\", error: {e}");
                None
            }
        };
        Ok(total_bytes)
    }

    async fn open_remote_book(
        op: &opendal::Operator,
        remote_path: &str,
        sidecar_root: &Path,
        book_relative_path: &str,
        expected_content: Option<&my_reader_core::models::BookContent>,
    ) -> Result<opendal::Reader, AppError> {
        let reader = match op.reader(remote_path).await {
            Ok(reader) => reader,
            Err(error)
                if expected_content.is_some() && error.kind() == opendal::ErrorKind::NotFound =>
            {
                my_reader_core::api::content::ContentService::mark_file_source_missing(
                    sidecar_root,
                    book_relative_path,
                )
                .await?;
                return Err(AppError::NotFound(format!(
                    "REMOTE_BOOK_FILE_NOT_FOUND: {remote_path}"
                )));
            }
            Err(error) => {
                return Err(AppError::Config(format!(
                    "REMOTE_BOOK_FILE_OPEN_FAILED: {error} ({remote_path})"
                )));
            }
        };
        Ok(reader)
    }

    async fn stream_book_file(
        mut async_reader: impl futures::AsyncRead + Unpin,
        partial_path: &Path,
        sidecar_root: &Path,
        book_relative_path: &str,
        cancellation: &Option<DownloadCancellation>,
        total_bytes: Option<u64>,
        on_progress: impl Fn(DownloadStatus, u64, Option<u64>),
    ) -> Result<u64, AppError> {
        let mut file = tokio::fs::File::create(partial_path)
            .await
            .map_err(|e| AppError::Config(format!("BOOK_FILE_CACHE_CREATE_FAILED: {e}")))?;

        let mut buf = vec![0u8; DOWNLOAD_CHUNK_SIZE];
        let mut bytes_written: u64 = 0;
        let mut last_reported: u64 = 0;
        loop {
            if is_cancelled(cancellation) {
                drop(file);
                Self::handle_cancel(
                    partial_path,
                    sidecar_root,
                    book_relative_path,
                    bytes_written,
                    total_bytes,
                )
                .await?;
                on_progress(DownloadStatus::Cancelled, bytes_written, total_bytes);
                return Err(AppError::Config("BOOK_DOWNLOAD_CANCELLED".into()));
            }

            let n = async_reader
                .read(&mut buf)
                .await
                .map_err(|e| AppError::Config(format!("REMOTE_BOOK_FILE_READ_FAILED: {e}")))?;
            if n == 0 {
                break;
            }
            file.write_all(&buf[..n])
                .await
                .map_err(|e| AppError::Config(format!("BOOK_FILE_CACHE_WRITE_FAILED: {e}")))?;
            bytes_written += n as u64;

            if bytes_written - last_reported >= DOWNLOAD_EVENT_THROTTLE_BYTES {
                on_progress(DownloadStatus::Downloading, bytes_written, total_bytes);
                last_reported = bytes_written;
            }
        }

        file.flush()
            .await
            .map_err(|e| AppError::Config(format!("BOOK_FILE_CACHE_FLUSH_FAILED: {e}")))?;
        drop(file);

        Ok(bytes_written)
    }

    async fn install_book_download(
        partial_path: &Path,
        local_path: &Path,
        sidecar_root: &Path,
        book_relative_path: &str,
        expected_content: Option<&my_reader_core::models::BookContent>,
    ) -> Result<(), AppError> {
        if let Some(expected) = expected_content {
            my_reader_core::api::content::ContentService::install_verified_downloaded_file(
                sidecar_root,
                book_relative_path,
                partial_path,
                local_path,
                expected.size,
                &expected.sha256,
            )
            .await?;
        } else {
            if local_path.exists() {
                tokio::fs::remove_file(local_path).await?;
            }
            tokio::fs::rename(partial_path, local_path).await?;
            my_reader_core::api::content::ContentService::finalize_downloaded_file(
                sidecar_root,
                book_relative_path,
                local_path,
            )
            .await?;
        }
        Ok(())
    }

    async fn reset_failed_download(
        local_path: &Path,
        sidecar_root: &Path,
        book_relative_path: &str,
    ) -> Result<(), AppError> {
        for path in [local_path.to_path_buf(), partial_download_path(local_path)] {
            if tokio::fs::try_exists(&path).await.unwrap_or(false) {
                if let Err(e) = tokio::fs::remove_file(&path).await {
                    warn!(
                        "Failed to remove partial downloaded file after error. path: \"{}\", error: {e}",
                        path.display()
                    );
                }
            }
        }
        let source_missing = Self::get_stored_file_state(sidecar_root, book_relative_path)
            .await?
            .is_some_and(|state| state.local_state == FileLocalState::SourceMissing);
        if !source_missing {
            my_reader_core::api::content::ContentService::mark_file_remote_only(
                sidecar_root,
                book_relative_path,
            )
            .await?;
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn handle_cancel(
        local_path: &Path,
        sidecar_root: &Path,
        book_relative_path: &str,
        _bytes_written: u64,
        _total_bytes: Option<u64>,
    ) -> Result<(), AppError> {
        if tokio::fs::try_exists(local_path).await.unwrap_or(false) {
            if let Err(e) = tokio::fs::remove_file(local_path).await {
                warn!(
                    "Failed to remove partial downloaded file after cancel. path: \"{}\", error: {e}",
                    local_path.display()
                );
            }
        }
        my_reader_core::api::content::ContentService::mark_file_remote_only(
            sidecar_root,
            book_relative_path,
        )
        .await?;
        Ok(())
    }
}

fn partial_download_path(local_path: &Path) -> PathBuf {
    let extension = local_path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| format!("{value}.part"))
        .unwrap_or_else(|| "part".into());
    local_path.with_extension(extension)
}

impl Default for DownloadService {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_format_should_convert_to_uppercase() {
        assert_eq!(DownloadService::normalize_format("epub"), "EPUB");
        assert_eq!(DownloadService::normalize_format("Epub"), "EPUB");
        assert_eq!(DownloadService::normalize_format("PDF"), "PDF");
    }
}
