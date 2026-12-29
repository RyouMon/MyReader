use crate::error::AppError;
use crate::models::AppConfig;
use std::path::Path;

pub struct FavoriteBookService;

impl FavoriteBookService {
    pub async fn list_favorite_book_ids(sidecar_root: &str) -> Result<Vec<i64>, AppError> {
        my_reader_core::api::reading::ReadingService::list_favorite_book_ids(Path::new(
            sidecar_root,
        ))
        .await
        .map_err(Into::into)
    }

    pub async fn add_favorite_book_for_library(
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: Option<&str>,
        book_id: i64,
    ) -> Result<(), AppError> {
        Self::write_favorite_for_library(app_data_dir, config, library_id, book_id, true).await
    }

    pub async fn remove_favorite_book_for_library(
        app_data_dir: &Path,
        config: &AppConfig,
        library_id: Option<&str>,
        book_id: i64,
    ) -> Result<(), AppError> {
        Self::write_favorite_for_library(app_data_dir, config, library_id, book_id, false).await
    }
}

my_reader_bindings::desktop_library! {
    "services/reading.rs";
    my_reader_core::api::reading::ReadingService;
    impl FavoriteBookService;
    list_favorite_book_ids_for_library = list_favorite_book_ids;
    write_favorite_for_library = set_favorite_book;
}
