use crate::types::{
    AppConfig, LibraryResult, LocalLibraryRequest, ManagedLocalLibraryRequest, RemoteCredential,
    RemoteLibraryRequest,
};
#[cfg(test)]
use crate::CoreFfiError;

use my_reader_core::models;

impl From<(models::AppConfig, models::Library)> for LibraryResult {
    fn from((config, library): (models::AppConfig, models::Library)) -> Self {
        Self {
            config: config.into(),
            library: library.into(),
        }
    }
}

my_reader_bindings::mobile_service! {
    "services/library.rs";
    my_reader_core::api::library::LibraryService;
    library_remove = remove(path => config_path, id => library_id);
    library_switch = switch(path => config_path, id => library_id);
    direct ManagedLocalLibraryRequest, LocalLibraryRequest, RemoteLibraryRequest;
    returns LibraryResult;
    library_create_managed_local_myreader = create_managed_local_myreader;
    library_create_local_myreader = create_local_myreader;
    library_open_local_myreader = open_local_myreader;
    library_create_remote_myreader = create_remote_myreader;
    library_open_remote_myreader = open_remote_myreader;
    library_add_local = add_local;
    library_add_remote = add_remote;
    library_refresh_remote = refresh_remote;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{catalog_list_library_books, catalog_refresh_book_count};
    use crate::reading::reading_list_favorite_book_ids;
    use my_reader_core::api::catalog::CatalogContext;

    #[tokio::test]
    async fn library_remove_closes_the_current_sandbox_and_rejects_late_reads() {
        let documents = tempfile::tempdir().unwrap();
        let config_path = documents.path().join("config.json").display().to_string();
        let libraries = documents.path().join("libraries");
        let result = library_create_managed_local_myreader(
            config_path.clone(),
            ManagedLocalLibraryRequest {
                libraries_root_path: libraries.display().to_string(),
                libraries_root_uri: Some("file:///previous-sandbox/Documents/libraries".into()),
                name: "Travel".into(),
                added_at: Some(1.0),
            },
            100.0,
        )
        .await
        .unwrap();
        let container = libraries.join(&result.library.id);
        let root = container.display().to_string();
        let context = CatalogContext {
            config_path: config_path.clone(),
            library_id: result.library.id.clone(),
            content_root_path: root.clone(),
            sidecar_root_path: root.clone(),
        };
        assert_eq!(
            catalog_refresh_book_count(context.clone()).await.unwrap(),
            0.0
        );
        reading_list_favorite_book_ids(root.clone()).await.unwrap();

        let config = library_remove(config_path, result.library.id)
            .await
            .unwrap();

        assert!(config.libraries.is_empty());
        assert!(config.active_library_id.is_none());
        assert!(!container.exists());
        assert!(matches!(
            catalog_list_library_books(context).await,
            Err(CoreFfiError::LibraryNotFound(_))
        ));
        assert!(matches!(
            reading_list_favorite_book_ids(root).await,
            Err(CoreFfiError::NotFound(_))
        ));
        assert!(!container.exists());
    }
}
