use std::sync::LazyLock;

use crate::{
    types::{DownloadTask, EnqueuedDownloadTask},
    CoreFfiError,
};

static DOWNLOAD_COORDINATOR: LazyLock<my_reader_core::api::content::DownloadCoordinator> =
    LazyLock::new(|| {
        my_reader_core::api::content::DownloadCoordinator::new(2)
            .expect("mobile download concurrency must be positive")
    });

my_reader_bindings::mobile_service! {
    "services/download.rs";
    my_reader_core::api::content::DownloadCoordinator;
    receiver() => &*DOWNLOAD_COORDINATOR;
    plain download_find_active = find_active;
    plain download_claim_ready = claim_ready;
    plain download_claim = claim;
    plain download_mark_started = mark_started;
    sync download_report_progress = report_progress;
    plain download_complete = complete;
    plain download_fail = fail;
    plain download_cancel = cancel;
    plain download_list = tasks;
    plain download_release = release;
    plain download_clear_finished = clear_finished;
}

#[uniffi::export]
pub fn download_enqueue(
    id: String,
    library_id: String,
    book_id: Option<String>,
    format: Option<String>,
    relative_path: String,
    label: String,
) -> Result<EnqueuedDownloadTask, CoreFfiError> {
    Ok(DOWNLOAD_COORDINATOR
        .enqueue(my_reader_core::models::DownloadTaskRequest {
            id,
            library_id,
            book_id,
            format,
            relative_path,
            dedupe_key: None,
            label,
        })
        .map_err(CoreFfiError::from_core)?
        .into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exported_queue_deduplicates_and_rejects_invalid_progress_before_mutation() {
        let enqueue = |id: &str| {
            download_enqueue(
                id.into(),
                "queue-library".into(),
                Some("book".into()),
                Some("epub".into()),
                "Book.epub".into(),
                "Book".into(),
            )
            .unwrap()
        };
        let queued = enqueue("download-a");
        let id = queued.task.id;
        assert!(queued.inserted);
        assert_eq!(queued.task.status.0, "queued");
        let duplicate = enqueue("download-b");
        assert!(!duplicate.inserted);
        assert_eq!(duplicate.task.id, id);

        assert_eq!(download_claim(id.clone()).unwrap().status.0, "starting");
        assert!(download_report_progress(id.clone(), 1.5, 3.0).is_err());
        assert_eq!(download_list()[0].status.0, "starting");
        let progress = download_report_progress(id.clone(), 2., 4.)
            .unwrap()
            .unwrap();
        assert_eq!(progress.status.0, "downloading");
        assert_eq!(progress.progress, 0.5);
        assert!(download_cancel(id.clone()));
        assert!(download_find_active("queue-library".into(), "Book.epub".into()).is_none());
        assert_eq!(download_complete(id.clone()).unwrap().status.0, "cancelled");
        assert!(download_release(id));
    }
}
