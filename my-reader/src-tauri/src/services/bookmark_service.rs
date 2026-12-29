use crate::models::ReaderBookmarkDto;
use my_reader_core::models::ReaderBookmark;

pub struct BookmarkService;

fn bookmark_dto(library_id: &str, bookmark: ReaderBookmark) -> ReaderBookmarkDto {
    ReaderBookmarkDto {
        library_id: library_id.to_owned(),
        bookmark,
    }
}

my_reader_bindings::shared_api!(service bookmark);
