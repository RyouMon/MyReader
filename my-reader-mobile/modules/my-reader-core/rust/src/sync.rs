use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

use my_reader_core::api::sync::{SyncCoordinator, SyncService, SyncStage};

use crate::{
    storage::LibraryAccess,
    task_registry::{TaskRegistry, TaskSnapshot},
    types::{
        required_i64, LibrarySyncReport, LibrarySyncScope, SchedulerTransition, SidecarSyncMode,
        SidecarSyncReport, SyncExecution, SyncFailureKind, SyncTaskProgress, SyncTiming,
    },
    CoreFfiError,
};

struct SyncTaskState {
    cancelled: AtomicBool,
    progress: TaskSnapshot<SyncTaskProgress>,
    sidecar_report: TaskSnapshot<SidecarSyncReport>,
}

static SYNC_TASKS: TaskRegistry<SyncTaskState> = TaskRegistry::new();
static SYNC_COORDINATORS: TaskRegistry<SyncCoordinator> = TaskRegistry::new();

struct FfiSyncObserver {
    task: Arc<SyncTaskState>,
}

// Task lifecycle also includes platform-only names (cancelling, *_failed).
// The stages reported by Core use the same Serde spelling as desktop events.
fn stage_name(stage: SyncStage) -> String {
    let serde_json::Value::String(tag) = serde_json::json!(stage) else {
        unreachable!("sync stages serialize as strings")
    };
    tag
}

impl my_reader_core::api::sync::SyncObserver for FfiSyncObserver {
    fn is_cancelled(&self) -> bool {
        self.task.cancelled.load(Ordering::Relaxed)
    }

    fn on_progress(&self, progress: my_reader_core::api::sync::SyncProgress) {
        let (Ok(completed), Ok(total)) = (
            u32::try_from(progress.completed),
            u32::try_from(progress.total),
        ) else {
            self.task.progress.publish(Err(CoreFfiError::sync(
                "Sync progress exceeds the u32 range",
            )));
            return;
        };
        self.task.progress.update(|current| {
            current.stage = stage_name(progress.stage);
            current.completed = completed;
            current.total = total;
        });
    }

    fn on_sidecar_complete(&self, report: &my_reader_core::api::sync::SyncReport) {
        self.task.sidecar_report.publish(report.clone().try_into());
    }
}

#[uniffi::export]
pub fn sync_create_coordinator(coordinator_id: String) -> bool {
    SYNC_COORDINATORS
        .register(coordinator_id, SyncCoordinator::default())
        .is_some()
}

my_reader_bindings::mobile_service! {
    "services/sync.rs";
    my_reader_core::api::sync::SyncCoordinator;
    receiver(coordinator_id: String) => sync_coordinator(&coordinator_id)?;
    rename sidecar_root => sidecar_root_path;
    sync sync_safety_sweep_delay_ms = safety_sweep_delay_ms;
    sync sync_request = request;
    sync sync_flush = flush;
    sync_recover = recover_library;
    sync_request_contextual_pull = request_contextual_pull;
    sync sync_begin = begin;
    sync_effective_execution = effective_execution;
    sync sync_complete = complete;
    sync sync_resume = resume;
    sync_fail = fail(kind => failure_kind);
    sync sync_set_library_online = set_library_online;
}

#[uniffi::export]
pub fn sync_dispose_coordinator(
    coordinator_id: String,
) -> Result<SchedulerTransition, CoreFfiError> {
    let coordinator = SYNC_COORDINATORS.remove(&coordinator_id).ok_or_else(|| {
        CoreFfiError::sync(format!(
            "Sync coordinator is not registered: {coordinator_id}"
        ))
    })?;
    coordinator.dispose().try_into()
}

#[uniffi::export]
pub fn sync_read_task_progress(task_id: String) -> Option<SyncTaskProgress> {
    SYNC_TASKS.get(&task_id)?.progress.read()
}

#[uniffi::export]
pub fn sync_read_task_sidecar_report(task_id: String) -> Option<SidecarSyncReport> {
    SYNC_TASKS.get(&task_id)?.sidecar_report.read()
}

#[uniffi::export]
pub fn sync_cancel_task(task_id: String) -> bool {
    if let Some(task) = SYNC_TASKS.get(&task_id) {
        task.cancelled.store(true, Ordering::Relaxed);
        task.progress
            .update(|progress| progress.stage = "cancelling".to_owned());
        true
    } else {
        false
    }
}

#[uniffi::export]
pub fn sync_release_task(task_id: String) -> bool {
    SYNC_TASKS.remove(&task_id).is_some()
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn sync_run_library(
    task_id: String,
    access: LibraryAccess,
    sidecar_root_path: String,
    now_ms: f64,
    scope: LibrarySyncScope,
    force_calibre: bool,
    mode: SidecarSyncMode,
) -> Result<LibrarySyncReport, CoreFfiError> {
    let task = create_sync_task(&task_id)?;
    let (library, storage) = access.resolve(Some(&sidecar_root_path)).await?;
    let report = SyncService::sync_resolved_library_observed(
        Path::new(&access.config_path),
        Path::new(&sidecar_root_path),
        Path::new(&access.library_root_path),
        library,
        required_i64(now_ms, "nowMs")?,
        my_reader_core::models::LibrarySyncOptions {
            scope: scope.try_into()?,
            force_calibre,
            sidecar_mode: mode.try_into()?,
        },
        &storage,
        &FfiSyncObserver { task: task.clone() },
    )
    .await;

    report
        .map_err(CoreFfiError::from_core)
        .and_then(|report| {
            task.progress.check()?;
            task.sidecar_report.check()?;
            report.try_into()
        })
        .inspect_err(|_error| {
            task.progress.update(|progress| {
                progress.stage = if task.cancelled.load(Ordering::Relaxed) {
                    "cancelled".to_owned()
                } else {
                    format!("{}_failed", progress.stage)
                };
            });
        })
}

fn create_sync_task(task_id: &str) -> Result<Arc<SyncTaskState>, CoreFfiError> {
    let task = SyncTaskState {
        cancelled: AtomicBool::new(false),
        progress: TaskSnapshot::new(Some(SyncTaskProgress {
            task_id: task_id.to_owned(),
            stage: stage_name(SyncStage::Preparing),
            completed: 0,
            total: 0,
        })),
        sidecar_report: TaskSnapshot::new(None),
    };
    SYNC_TASKS
        .register(task_id.to_owned(), task)
        .ok_or_else(|| CoreFfiError::sync(format!("Sync task already exists: {task_id}")))
}

fn sync_coordinator(coordinator_id: &str) -> Result<Arc<SyncCoordinator>, CoreFfiError> {
    SYNC_COORDINATORS.get(coordinator_id).ok_or_else(|| {
        CoreFfiError::sync(format!(
            "Sync coordinator is not registered: {coordinator_id}"
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use my_reader_core::api::sync::{SyncObserver, SyncProgress, SyncReport, SyncStage};

    #[test]
    fn exported_coordinator_keeps_pending_intents_on_duplicate_registration() {
        let id = "sync-coordinator".to_string();
        assert!(sync_create_coordinator(id.clone()));
        let request = |reason: &str| {
            sync_request(
                id.clone(),
                "library".into(),
                SidecarSyncMode("push_only".into()),
                reason.into(),
                SyncTiming("immediate".into()),
                1234.,
            )
            .unwrap()
        };
        let first = request("opened");
        assert!(!sync_create_coordinator(id.clone()));
        let second = request("changed");
        let begin = |generation| sync_begin(id.clone(), "library".into(), generation);
        assert!(begin(f64::NAN).is_err());
        assert!(begin(first.schedules[0].generation)
            .unwrap()
            .execution
            .is_none());
        let execution = begin(second.schedules[0].generation)
            .unwrap()
            .execution
            .unwrap();
        assert_eq!(execution.mode.0, "push_only");
        assert_eq!(execution.reasons, ["changed", "opened"]);
        let core = my_reader_core::api::sync::SyncExecution::try_from(execution).unwrap();
        assert_eq!(core.mode, my_reader_core::models::SidecarSyncMode::PushOnly);
        sync_dispose_coordinator(id.clone()).unwrap();
        assert!(matches!(
            sync_complete(id, "library".into(), 1235.),
            Err(CoreFfiError::Sync(_))
        ));
    }

    #[test]
    #[cfg(target_pointer_width = "64")]
    fn progress_does_not_saturate_an_overflowing_count() {
        let id = "sync-unsafe-progress".to_string();
        let observer = FfiSyncObserver {
            task: create_sync_task(&id).unwrap(),
        };
        observer.on_progress(SyncProgress {
            stage: SyncStage::SidecarComplete,
            completed: 1,
            total: usize::MAX,
        });
        assert!(sync_read_task_progress(id.clone()).is_none());
        assert!(matches!(
            observer.task.progress.check(),
            Err(CoreFfiError::Sync(_))
        ));
        assert!(sync_release_task(id));
    }

    #[test]
    fn sidecar_reports_do_not_publish_rounded_book_ids() {
        let id = "sync-unsafe-report".to_string();
        let observer = FfiSyncObserver {
            task: create_sync_task(&id).unwrap(),
        };
        observer.on_sidecar_complete(&SyncReport {
            reading_positions: vec![my_reader_core::models::SyncedReadingPosition {
                book_id: i64::MAX,
                format: "EPUB".into(),
                operation_id: "op".into(),
                locator: serde_json::Value::Null,
                recorded_at: 1,
            }],
            pushed: 0,
            pulled: 1,
        });
        assert!(sync_read_task_sidecar_report(id.clone()).is_none());
        assert!(matches!(observer.task.sidecar_report.check(),
            Err(CoreFfiError::Core(message)) if message.contains("bookId")));
        assert!(sync_release_task(id));
    }

    #[test]
    fn released_sync_task_cannot_publish_into_a_reused_id() {
        let id = "sync-progress".to_string();
        let observer = FfiSyncObserver {
            task: create_sync_task(&id).unwrap(),
        };
        assert!(create_sync_task(&id).is_err());
        observer.on_progress(SyncProgress {
            stage: SyncStage::SidecarComplete,
            completed: 1,
            total: 2,
        });
        assert_eq!(
            sync_read_task_progress(id.clone()).unwrap().stage,
            "sidecar_complete"
        );
        observer.on_sidecar_complete(&SyncReport {
            reading_positions: Vec::new(),
            pushed: 2,
            pulled: 1,
        });
        assert_eq!(
            sync_read_task_sidecar_report(id.clone()).unwrap().pushed,
            2.
        );
        assert!(sync_cancel_task(id.clone()));
        assert!(observer.is_cancelled());
        assert_eq!(
            sync_read_task_progress(id.clone()).unwrap().stage,
            "cancelling"
        );
        assert!(sync_release_task(id.clone()));
        assert!(!sync_cancel_task(id.clone()));
        create_sync_task(&id).unwrap();
        observer.on_progress(SyncProgress {
            stage: SyncStage::Complete,
            completed: 1,
            total: 1,
        });
        assert_eq!(
            sync_read_task_progress(id.clone()).unwrap().stage,
            "preparing"
        );
        assert!(sync_read_task_sidecar_report(id.clone()).is_none());
        assert!(sync_release_task(id));
    }
}
