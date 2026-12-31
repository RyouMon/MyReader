use crate::error::AppError;
use crate::models::{BookFileStateDto, FileStateDto, FileStateRequestDto};
use crate::services::download_service::DownloadService;

my_reader_bindings::desktop_service! {
    "services/download_service.rs";
    DownloadService;
    context library;
    check_book_file_state = check_file_state_with_active_download;
    check_book_file_states = check_file_states_with_active_download;
    download_book_file = enqueue_book_file_download;
    delete_local_book_file;
    cancel_book_download;
}
