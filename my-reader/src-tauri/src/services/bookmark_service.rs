use crate::models::ReaderBookmarkDto;
use my_reader_core::models::ReaderBookmark;

pub struct BookmarkService;

fn bookmark_dto(library_id: &str, bookmark: ReaderBookmark) -> ReaderBookmarkDto {
    ReaderBookmarkDto {
        library_id: library_id.to_owned(),
        bookmark,
    }
}

my_reader_bindings::desktop_library! {
    "services/reading.rs";
    my_reader_core::api::reading::ReadingService;
    impl BookmarkService;
    project ReaderBookmark => ReaderBookmarkDto, bookmark_dto;
    list_for_library = list_reader_bookmarks;
    add_for_library = add_reader_bookmark;
    delete_for_library = remove_reader_bookmark;
}
