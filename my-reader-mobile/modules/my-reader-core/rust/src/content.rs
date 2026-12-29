use crate::types::{
    BookCoverThumbnailCache, BookCoverThumbnailCachePatch, DownloadedFile, FileState,
    FileStateUpdate, ReadingFormat,
};

my_reader_bindings::mobile_service! {
    "services/content.rs";
    my_reader_core::api::content::ContentService;
    rename sidecar_root => sidecar_root_path;
    rename library_root => library_root_path;
    map BTreeMap => ReadingFormat;
    content_list_reading_formats = list_reading_formats;
    content_set_reading_format = set_reading_format;
    content_get_file_state = get_file_state;
    content_list_file_states = list_file_states;
    content_upsert_file_state = upsert_file_state;
    content_delete_file_state = delete_file_state;
    content_finalize_downloaded_file = finalize_downloaded_file;
    content_finalize_verified_downloaded_file = finalize_verified_downloaded_file;
    content_install_verified_downloaded_file = install_verified_downloaded_file;
    content_mark_file_remote_only = mark_file_remote_only;
    content_mark_file_source_missing = mark_file_source_missing;
    content_list_cover_thumbnail_cache = list_cover_thumbnail_cache;
    content_upsert_cover_thumbnail_cache = upsert_cover_thumbnail_cache;
    content_delete_cover_thumbnail_cache = delete_cover_thumbnail_cache;
    content_clear_cover_thumbnail_cache = clear_cover_thumbnail_cache;
}
