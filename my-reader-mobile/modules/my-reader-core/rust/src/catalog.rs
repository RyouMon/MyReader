use crate::types::{
    BookContent, BookDetail, BookEntry, BookFormat, BookSummary, ImportBookRequest, PaginatedBooks,
    UpdateBookMetadataRequest,
};
use my_reader_core::api::catalog::CatalogContext;

my_reader_bindings::mobile_service! {
    "services/catalog.rs";
    my_reader_core::api::catalog::CatalogContext;
    receiver(context: CatalogContext) => context;
    catalog_refresh_book_count = refresh_book_count;
    catalog_import_local_book = import_local_book;
    catalog_stage_remote_book_import = stage_remote_book_import;
    catalog_update_local_book_metadata = update_local_book_metadata;
    catalog_delete_local_book = delete_local_book;
}

my_reader_bindings::mobile_service! {
    "services/catalog.rs";
    my_reader_core::api::catalog::CatalogLibrary;
    receiver(context: CatalogContext) => context.resolve().await.map_err(crate::CoreFfiError::from_core)?;
    catalog_count_library_books = count_library_books;
    catalog_list_library_books = list_library_books;
    catalog_list_library_books_page = list_library_books_page;
    catalog_list_library_books_page_by_last_read = list_library_books_page_by_last_read;
    catalog_get_library_book_detail = get_library_book_detail;
    catalog_list_library_series_books = list_library_series_books;
    catalog_get_library_identity = get_library_identity;
    catalog_list_library_book_summaries = list_library_book_summaries;
    catalog_list_library_book_formats = list_library_book_formats;
    catalog_get_library_book_format = get_library_book_format;
}

my_reader_bindings::mobile_service! {
    "services/catalog.rs";
    my_reader_core::api::catalog::CatalogService;
    rename sidecar_root => sidecar_root_path;
    rename library_root => library_root_path;
    catalog_get_myreader_book_content = get_myreader_book_content(content_root => content_root_path);
    catalog_count_books = count_books;
    catalog_list_books = list_books;
    catalog_list_books_page = list_books_page;
    catalog_list_books_page_by_last_read = list_books_page_by_last_read;
    catalog_get_book_detail = get_book_detail;
    catalog_list_series_books = list_series_books;
    catalog_get_library_uuid = get_library_uuid;
    catalog_list_book_summaries = list_book_summaries;
    catalog_list_book_formats = list_book_formats;
    catalog_get_book_format = get_book_format;
}
