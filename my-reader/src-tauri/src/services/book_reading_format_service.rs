use std::collections::BTreeMap;

pub struct BookReadingFormatService;

my_reader_bindings::desktop_library! {
    "services/content.rs";
    my_reader_core::api::content::ContentService;
    impl BookReadingFormatService;
    required;
    list = list_reading_formats;
    set = set_reading_format;
}
