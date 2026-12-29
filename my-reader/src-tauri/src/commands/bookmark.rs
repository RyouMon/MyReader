use crate::models::ReaderBookmarkDto;
use crate::services::bookmark_service::BookmarkService;

my_reader_bindings::desktop_service! {
    "services/bookmark_service.rs";
    BookmarkService;
    context library;
    list_reader_bookmarks = list_for_library;
    push add_reader_bookmark = add_for_library;
    push delete_reader_bookmark = delete_for_library;
}
