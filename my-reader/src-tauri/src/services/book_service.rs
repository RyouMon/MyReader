use crate::error::AppError;
use std::path::Path;

use crate::models::{
    AppConfig, BookDetail, BookEntry, ImportBookOutcome, LibraryConfig, PaginatedBooks,
};
use crate::services::book_transfer_scheduler::BookTransferScheduler;
use crate::services::library_service::LibraryService;
use crate::utils::paths::{library_catalog, library_sidecar_path};

pub struct BookService;

fn catalog_context(
    config_path: &Path,
    lib: &LibraryConfig,
    app_data_dir: &Path,
) -> my_reader_core::api::catalog::CatalogContext {
    let catalog = library_catalog(lib, app_data_dir);
    my_reader_core::api::catalog::CatalogContext {
        config_path: config_path.display().to_string(),
        library_id: lib.id.clone(),
        sidecar_root_path: catalog.sidecar_root.display().to_string(),
        content_root_path: catalog.content_root.display().to_string(),
    }
}

my_reader_bindings::desktop_library! {
    "services/catalog.rs";
    my_reader_core::api::catalog::CatalogLibrary;
    impl BookService;
    query_catalog_books = query_library_books;
    catalog_navigation;
    get_library_books = list_library_books;
    get_library_books_page_by_last_read = list_library_books_page_by_last_read;
    get_library_book_detail;
    get_library_series_books = list_library_series_books;
}

impl BookService {
    pub async fn pending_book_upload_uuids(
        lib: &LibraryConfig,
        app_data_dir: &Path,
    ) -> Result<Vec<String>, AppError> {
        if !lib.is_remote() || !lib.is_myreader() {
            return Ok(Vec::new());
        }
        Ok(
            my_reader_core::api::content::BookTransferService::pending_book_uuids(
                &library_sidecar_path(lib, app_data_dir),
            )
            .await?,
        )
    }

    pub async fn has_local_only_books(
        lib: &LibraryConfig,
        app_data_dir: &Path,
    ) -> Result<bool, AppError> {
        if !lib.is_remote() || !lib.is_myreader() {
            return Ok(false);
        }
        Ok(
            my_reader_core::api::content::BookTransferService::has_local_only_books(
                &library_sidecar_path(lib, app_data_dir),
            )
            .await?,
        )
    }

    pub async fn get_library_books_page(
        lib: &LibraryConfig,
        app_data_dir: &Path,
        offset: usize,
        limit: usize,
        sort_by: Option<&str>,
        search: Option<&str>,
    ) -> Result<PaginatedBooks, AppError> {
        if sort_by == Some("lastRead") {
            return Self::get_library_books_page_by_last_read(
                lib,
                app_data_dir,
                offset,
                limit,
                search,
            )
            .await;
        }
        Ok(library_catalog(lib, app_data_dir)
            .list_library_books_page(offset, limit, sort_by, search)
            .await?)
    }

    pub async fn import_book(
        config_path: &Path,
        lib: &LibraryConfig,
        app_data_dir: &Path,
        request: my_reader_core::models::ImportBookRequest,
    ) -> Result<ImportBookOutcome, AppError> {
        let context = catalog_context(config_path, lib, app_data_dir);
        let book = if lib.is_remote() {
            context.stage_remote_book_import(request).await?
        } else {
            context.import_local_book(request).await?
        };
        Ok(ImportBookOutcome {
            queued: false,
            book: Some(book),
        })
    }

    pub fn request_book_upload(
        config: &AppConfig,
        scheduler: &BookTransferScheduler,
        library_id: &str,
        book_uuid: &str,
    ) -> Result<(), AppError> {
        let library = LibraryService::resolve_library(Some(library_id), config)?;
        if !library.is_remote() || !library.is_myreader() {
            return Err(AppError::Config("REMOTE_MYREADER_LIBRARY_REQUIRED".into()));
        }
        let book_uuid = book_uuid.trim();
        if book_uuid.is_empty() {
            return Err(AppError::Config("BOOK_UUID_REQUIRED".into()));
        }
        scheduler.request_book(library.id, book_uuid);
        Ok(())
    }

    pub async fn update_local_book_metadata(
        config_path: &Path,
        lib: &LibraryConfig,
        app_data_dir: &Path,
        request: my_reader_core::models::UpdateBookMetadataRequest,
    ) -> Result<BookEntry, AppError> {
        Ok(catalog_context(config_path, lib, app_data_dir)
            .update_local_book_metadata(request)
            .await?)
    }

    pub async fn delete_local_book(
        config_path: &Path,
        lib: &LibraryConfig,
        app_data_dir: &Path,
        book_id: i64,
        recorded_at_ms: i64,
    ) -> Result<(), AppError> {
        Ok(catalog_context(config_path, lib, app_data_dir)
            .delete_local_book(book_id, recorded_at_ms)
            .await?)
    }

    pub async fn get_books(lib_path: &str) -> Result<Vec<BookEntry>, AppError> {
        Ok(my_reader_core::api::catalog::CatalogService::list_books(Path::new(lib_path)).await?)
    }

    pub async fn get_books_page(
        lib_path: &str,
        offset: usize,
        limit: usize,
        sort_by: Option<&str>,
        search: Option<&str>,
    ) -> Result<PaginatedBooks, AppError> {
        Ok(
            my_reader_core::api::catalog::CatalogService::list_books_page(
                Path::new(lib_path),
                offset,
                limit,
                sort_by,
                search,
            )
            .await?,
        )
    }

    pub async fn get_books_page_by_last_read(
        lib_path: &str,
        sidecar_root: &str,
        offset: usize,
        limit: usize,
        search: Option<&str>,
    ) -> Result<PaginatedBooks, AppError> {
        Ok(
            my_reader_core::api::catalog::CatalogService::list_books_page_by_last_read(
                Path::new(lib_path),
                Path::new(sidecar_root),
                offset,
                limit,
                search,
            )
            .await?,
        )
    }

    pub async fn get_book_detail(lib_path: &str, book_id: i64) -> Result<BookDetail, AppError> {
        Ok(
            my_reader_core::api::catalog::CatalogService::get_book_detail(
                Path::new(lib_path),
                book_id,
            )
            .await?,
        )
    }

    pub async fn get_series_books(
        lib_path: &str,
        series_name: &str,
        exclude_book_id: Option<i64>,
    ) -> Result<Vec<BookEntry>, AppError> {
        Ok(
            my_reader_core::api::catalog::CatalogService::list_series_books(
                Path::new(lib_path),
                series_name,
                exclude_book_id,
            )
            .await?,
        )
    }

    pub async fn get_book_cover_bytes(
        lib_path: &str,
        book_path: &str,
    ) -> Result<Option<Vec<u8>>, AppError> {
        Ok(
            my_reader_core::api::catalog::CatalogService::get_book_cover_bytes(
                Path::new(lib_path),
                book_path,
            )
            .await?,
        )
    }
}
