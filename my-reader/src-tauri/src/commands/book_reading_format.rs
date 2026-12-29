use crate::services::book_reading_format_service::BookReadingFormatService;
use std::collections::BTreeMap;

my_reader_bindings::desktop_service! {
    "services/book_reading_format_service.rs";
    BookReadingFormatService;
    context library;
    list_book_reading_formats = list;
    set_book_reading_format = set;
}
