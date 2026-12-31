use std::{path::Path, sync::Arc};

use my_reader_core::api::content::{BookTransferService, BookUploadObserver, BookUploadProgress};

use crate::{
    storage::LibraryAccess,
    task_registry::{TaskRegistry, TaskSnapshot},
    types::{js_integer, BookUploadTaskProgress},
    CoreFfiError,
};

type BookUploadTaskState = TaskSnapshot<BookUploadTaskProgress>;

static BOOK_UPLOAD_TASKS: TaskRegistry<BookUploadTaskState> = TaskRegistry::new();

struct FfiBookUploadObserver {
    task_id: String,
    task: Arc<BookUploadTaskState>,
}

impl FfiBookUploadObserver {
    fn snapshot(
        &self,
        progress: BookUploadProgress,
    ) -> Result<BookUploadTaskProgress, CoreFfiError> {
        Ok(BookUploadTaskProgress {
            task_id: self.task_id.clone(),
            book_uuid: progress.book_uuid,
            completed: js_integer(progress.completed.into(), "completed")?,
            total: js_integer(progress.total.into(), "total")?,
        })
    }
}

impl BookUploadObserver for FfiBookUploadObserver {
    fn on_progress(&self, progress: BookUploadProgress) {
        self.task.publish(self.snapshot(progress));
    }
}

#[uniffi::export]
pub fn book_transfer_read_task_progress(task_id: String) -> Option<BookUploadTaskProgress> {
    BOOK_UPLOAD_TASKS.get(&task_id)?.read()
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
    let observer = FfiBookUploadObserver { task_id, task };
    let report = BookTransferService::upload_pending_books_observed(
        Path::new(&sidecar_root_path),
        Path::new(&access.library_root_path),
        &storage,
        &observer,
    )
    .await?;
    observer.task.check()?;
    Ok(report.completed_book_uuids)
}

fn create_book_upload_task(task_id: &str) -> Result<Arc<BookUploadTaskState>, CoreFfiError> {
    BOOK_UPLOAD_TASKS
        .register(task_id.to_owned(), TaskSnapshot::new(None))
        .ok_or_else(|| CoreFfiError::core(format!("Book upload task already exists: {task_id}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upload_keeps_the_first_conversion_error_until_the_task_finishes() {
        let id = "upload-unsafe-progress".to_string();
        let observer = FfiBookUploadObserver {
            task_id: id.clone(),
            task: create_book_upload_task(&id).unwrap(),
        };
        for total in [u64::MAX, 42] {
            observer.on_progress(BookUploadProgress {
                book_uuid: "book".into(),
                completed: 1,
                total,
            });
        }
        assert!(book_transfer_read_task_progress(id.clone()).is_none());
        assert!(matches!(observer.task.check(),
            Err(CoreFfiError::Core(message)) if message.contains("total")));
        assert!(book_transfer_release_task(id));
    }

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
