use crate::types::PaginatedBooks;
use my_reader_core::api::catalog::CatalogContext;

my_reader_bindings::mobile_records! {
    "models/catalog.rs";
    input CatalogQuery;
    output CatalogCover;
    output CatalogFacet;
    output CatalogNavigation;
}

my_reader_bindings::mobile_service! {
    "services/catalog.rs";
    my_reader_core::api::catalog::CatalogLibrary;
    receiver(context: CatalogContext) => context.resolve().await.map_err(crate::CoreFfiError::from_core)?;
    catalog_navigation;
    catalog_query_books = query_library_books;
}

#[cfg(test)]
mod tests {
    use super::{catalog_query_books, CatalogContext, CatalogQuery};
    use crate::catalog::{catalog_get_library_book_detail, catalog_import_local_book};
    use crate::library::library_create_managed_local_myreader;
    use crate::types::{ImportBookRequest, ManagedLocalLibraryRequest};
    use crate::CoreFfiError;

    #[tokio::test]
    async fn imported_book_keeps_its_id_and_formats_across_query_and_flattened_detail() {
        let documents = tempfile::tempdir().unwrap();
        let config_path = documents.path().join("config.json").display().to_string();
        let libraries = documents.path().join("libraries");
        let result = library_create_managed_local_myreader(
            config_path.clone(),
            ManagedLocalLibraryRequest {
                libraries_root_path: libraries.display().to_string(),
                libraries_root_uri: None,
                name: "Travel".into(),
                added_at: Some(1.0),
            },
            100.0,
        )
        .await
        .unwrap();
        let root = libraries.join(&result.library.id).display().to_string();
        let context = CatalogContext {
            config_path,
            library_id: result.library.id,
            content_root_path: root.clone(),
            sidecar_root_path: root,
        };
        let source = documents.path().join("Journey.epub");
        std::fs::write(&source, b"book content").unwrap();
        let imported = catalog_import_local_book(
            context.clone(),
            ImportBookRequest {
                source_file_path: source.display().to_string(),
                source_file_name: None,
                title: Some("Journey".into()),
                authors: vec!["Traveler".into()],
                recorded_at_ms: 200.0,
                consume_source_file: false,
            },
        )
        .await
        .unwrap();
        let page = catalog_query_books(
            context.clone(),
            CatalogQuery {
                authors: imported.authors.clone(),
                tags: vec![],
                series: vec![],
                search: None,
                book_ids: Some(vec![imported.id]),
                sort_by: None,
                offset: 0.0,
                limit: Some(1.0),
            },
        )
        .await
        .unwrap();
        assert_eq!(page.total, 1.0);
        assert_eq!(page.items[0].id, imported.id);
        assert_eq!(page.items[0].readable_formats, ["EPUB"]);
        let detail = catalog_get_library_book_detail(context, imported.id)
            .await
            .unwrap();
        assert_eq!(detail.id, imported.id);
        assert_eq!(detail.title, "Journey");
        assert_eq!(detail.preferred_format.as_deref(), Some("EPUB"));
        assert_eq!(detail.format_sizes[0].format, "EPUB");
        assert_eq!(detail.format_sizes[0].size_bytes, 12.0);
    }

    #[test]
    fn catalog_request_rejects_unsafe_book_ids_and_invalid_page_sizes() {
        let request = CatalogQuery {
            authors: vec![],
            tags: vec![],
            series: vec![],
            search: None,
            book_ids: Some(vec![2.0, 9_007_199_254_740_992.0]),
            sort_by: None,
            offset: 0.0,
            limit: Some(20.0),
        };
        assert!(matches!(
            my_reader_core::models::CatalogQuery::try_from(request.clone()),
            Err(CoreFfiError::Core(message)) if message == "bookId must be a safe integer number"
        ));
        let request = CatalogQuery {
            book_ids: None,
            limit: Some(-1.0),
            ..request
        };
        assert!(matches!(
            my_reader_core::models::CatalogQuery::try_from(request),
            Err(CoreFfiError::Core(message)) if message == "limit must be a non-negative safe integer number"
        ));
    }
}
