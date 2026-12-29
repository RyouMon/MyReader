use std::{
    path::Path,
    sync::{Arc, Mutex},
};

use my_reader_core::api::content::{BookTransferService, BookUploadObserver, BookUploadProgress};

use crate::{
    storage::LibraryAccess, task_registry::TaskRegistry, types::BookUploadTaskProgress,
    CoreFfiError,
};

type BookUploadTaskState = Mutex<Option<BookUploadTaskProgress>>;

static BOOK_UPLOAD_TASKS: TaskRegistry<BookUploadTaskState> = TaskRegistry::new();

struct FfiBookUploadObserver {
    task_id: String,
    task: Arc<BookUploadTaskState>,
}

impl BookUploadObserver for FfiBookUploadObserver {
    fn on_progress(&self, progress: BookUploadProgress) {
        *self.task.lock().unwrap_or_else(|error| error.into_inner()) =
            Some(BookUploadTaskProgress {
                task_id: self.task_id.clone(),
                book_uuid: progress.book_uuid,
                completed: progress.completed as f64,
                total: progress.total as f64,
            });
    }
}

#[uniffi::export]
pub fn book_transfer_read_task_progress(task_id: String) -> Option<BookUploadTaskProgress> {
    BOOK_UPLOAD_TASKS.get(&task_id).and_then(|task| {
        task.lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    })
}

#[uniffi::export]
pub fn book_transfer_release_task(task_id: String) -> bool {
    BOOK_UPLOAD_TASKS.remove(&task_id).is_some()
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn book_transfer_run_pending_uploads(
    task_id: String,
    access: LibraryAccess,
    sidecar_root_path: String,
) -> Result<Vec<String>, CoreFfiError> {
    let task = create_book_upload_task(&task_id)?;
    let (_, storage) = access.resolve(Some(&sidecar_root_path)).await?;
    BookTransferService::upload_pending_books_observed(
        Path::new(&sidecar_root_path),
        Path::new(&access.library_root_path),
        &storage,
        &FfiBookUploadObserver { task_id, task },
    )
    .await
    .map(|report| report.completed_book_uuids)
    .map_err(CoreFfiError::from_core)
}

fn create_book_upload_task(task_id: &str) -> Result<Arc<BookUploadTaskState>, CoreFfiError> {
    BOOK_UPLOAD_TASKS
        .register(task_id.to_owned(), Mutex::new(None))
        .ok_or_else(|| CoreFfiError::core(format!("Book upload task already exists: {task_id}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upload_progress_detaches_when_a_task_is_released() {
        let id = "upload-progress".to_string();
        let observer = FfiBookUploadObserver {
            task_id: id.clone(),
            task: create_book_upload_task(&id).unwrap(),
        };
        assert!(create_book_upload_task(&id).is_err());
        let progress = BookUploadProgress {
            book_uuid: "book".into(),
            completed: 12,
            total: 42,
        };
        observer.on_progress(progress.clone());
        let published = book_transfer_read_task_progress(id.clone()).unwrap();
        assert_eq!(published.book_uuid, "book");
        assert_eq!((published.completed, published.total), (12., 42.));
        assert!(book_transfer_release_task(id.clone()));
        create_book_upload_task(&id).unwrap();
        observer.on_progress(progress);
        assert!(book_transfer_read_task_progress(id.clone()).is_none());
        assert!(book_transfer_release_task(id));
    }
}
