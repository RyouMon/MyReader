use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, LazyLock, Mutex, Weak},
    time::Instant,
};

use opendal::Operator;
use tokio::sync::Mutex as AsyncMutex;

use crate::infrastructure::storage::transport;

use crate::{
    library::{self, LibraryContext},
    models::{
        AppConfig, BookSummary, CalibreSyncReport, Library, LibraryStorageConfig,
        LibrarySyncOptions, LibrarySyncReport, LibrarySyncScope, MyReaderSyncReport,
        RemoteCredential, SidecarSyncMode, SidecarSyncReport, SyncFailureDisposition,
        SyncFailureKind, SyncScheduleSnapshot,
    },
    repositories::calibre::CatalogRepository,
    sync::{
        exchange::{self, SyncObserver},
        persistence::{async_io as persistence, SyncScheduleState},
        scheduler::{
            SchedulerEvent, SchedulerPolicy, SchedulerState, SchedulerTransition, SyncExecution,
            SyncTiming,
        },
    },
    CoreError,
};

static SYNC_LOCKS: LazyLock<Mutex<HashMap<String, Weak<AsyncMutex<()>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub struct SyncCoordinator {
    policy: SchedulerPolicy,
    state: Mutex<SchedulerState>,
}

impl Default for SyncCoordinator {
    fn default() -> Self {
        Self::new(SchedulerPolicy::default())
    }
}

impl SyncCoordinator {
    pub fn new(policy: SchedulerPolicy) -> Self {
        Self {
            state: Mutex::new(SchedulerState::new(policy.clone())),
            policy,
        }
    }

    pub fn request(
        &self,
        library_id: &str,
        mode: SidecarSyncMode,
        reason: &str,
        timing: SyncTiming,
        now_ms: u64,
    ) -> SchedulerTransition {
        self.apply(SchedulerEvent::Request {
            library_id: library_id.to_owned(),
            mode,
            reason: reason.to_owned(),
            timing,
            now_ms,
        })
    }

    pub fn flush(&self, library_id: &str, reason: &str, now_ms: u64) -> SchedulerTransition {
        self.apply(SchedulerEvent::Flush {
            library_id: library_id.to_owned(),
            reason: reason.to_owned(),
            now_ms,
        })
    }

    pub async fn request_contextual_pull(
        &self,
        sidecar_root: &Path,
        library_id: &str,
        reason: &str,
        now_ms: u64,
    ) -> Result<SchedulerTransition, CoreError> {
        let started_at = tokio::time::Instant::now();
        let lock = library_sync_lock(sidecar_root)?;
        // Startup and manual syncs can run outside this coordinator.
        let _guard = lock.lock().await;
        let now_ms = now_ms
            .saturating_add(u64::try_from(started_at.elapsed().as_millis()).unwrap_or(u64::MAX));
        let Some(mode) = SyncService::effective_mode(
            sidecar_root,
            SidecarSyncMode::Full,
            sqlite_timestamp(now_ms)?,
            sqlite_timestamp(self.policy.pull_freshness_ms)?,
        )
        .await?
        else {
            return Ok(SchedulerTransition::default());
        };
        Ok(self.request(library_id, mode, reason, SyncTiming::Immediate, now_ms))
    }

    pub async fn recover_library(
        &self,
        sidecar_root: &Path,
        library_id: &str,
        now_ms: u64,
    ) -> Result<SchedulerTransition, CoreError> {
        let snapshot = SyncService::schedule_snapshot(sidecar_root).await?;
        self.apply(SchedulerEvent::Restore {
            library_id: library_id.to_owned(),
            next_retry_at: snapshot
                .next_retry_at
                .map(|value| u64::try_from(value.max(0)).unwrap_or_default()),
            retry_count: snapshot.transient_failure_count,
            suspended: snapshot.suspended_reason.is_some(),
        });
        if snapshot.suspended_reason.is_some()
            || !SyncService::has_pending_work(sidecar_root).await?
        {
            return Ok(SchedulerTransition::default());
        }
        Ok(self.request(
            library_id,
            SidecarSyncMode::PushOnly,
            "startup_recovery",
            SyncTiming::Immediate,
            now_ms,
        ))
    }

    pub fn begin(&self, library_id: &str, generation: u64) -> SchedulerTransition {
        self.apply(SchedulerEvent::Begin {
            library_id: library_id.to_owned(),
            generation,
        })
    }

    pub async fn effective_execution(
        &self,
        sidecar_root: &Path,
        mut execution: SyncExecution,
        now_ms: u64,
    ) -> Result<Option<SyncExecution>, CoreError> {
        match SyncService::effective_mode(
            sidecar_root,
            execution.mode,
            sqlite_timestamp(now_ms)?,
            sqlite_timestamp(self.policy.pull_freshness_ms)?,
        )
        .await?
        {
            Some(mode) => {
                execution.mode = mode;
                Ok(Some(execution))
            }
            None => Ok(None),
        }
    }

    pub fn complete(&self, library_id: &str, now_ms: u64) -> SchedulerTransition {
        self.apply(SchedulerEvent::Complete {
            library_id: library_id.to_owned(),
            now_ms,
        })
    }

    pub async fn fail(
        &self,
        sidecar_root: &Path,
        execution: SyncExecution,
        kind: SyncFailureKind,
        reason: &str,
        now_ms: u64,
        random_fraction: f64,
    ) -> Result<SchedulerTransition, CoreError> {
        match SyncService::classify_failure(kind) {
            SyncFailureDisposition::Retry => {
                let transition = self.apply(SchedulerEvent::Retry {
                    execution,
                    now_ms,
                    random_fraction,
                });
                if let Some(retry) = transition.retry.as_ref() {
                    SyncService::record_retry(
                        sidecar_root,
                        sqlite_timestamp(retry.next_retry_at)?,
                        retry.retry_count,
                    )
                    .await?;
                }
                Ok(transition)
            }
            SyncFailureDisposition::Suspend => {
                let transition = self.apply(SchedulerEvent::Suspend { execution });
                SyncService::record_suspension(sidecar_root, reason).await?;
                Ok(transition)
            }
        }
    }

    pub fn resume(&self, library_id: &str, now_ms: u64) -> SchedulerTransition {
        self.apply(SchedulerEvent::Resume {
            library_id: library_id.to_owned(),
            now_ms,
        })
    }

    pub fn wake_retry(&self, library_id: &str, now_ms: u64) -> SchedulerTransition {
        self.apply(SchedulerEvent::WakeRetry {
            library_id: library_id.to_owned(),
            now_ms,
        })
    }

    pub fn set_library_online(
        &self,
        library_id: &str,
        online: bool,
        now_ms: u64,
    ) -> SchedulerTransition {
        let transition = self.apply(SchedulerEvent::SetLibraryOnline {
            library_id: library_id.to_owned(),
            online,
            now_ms,
        });
        if online {
            self.wake_retry(library_id, now_ms)
        } else {
            transition
        }
    }

    pub fn dispose(&self) -> SchedulerTransition {
        self.apply(SchedulerEvent::Dispose)
    }

    pub fn safety_sweep_delay_ms(&self, random_fraction: f64) -> u64 {
        self.policy.safety_sweep_delay_ms(random_fraction)
    }

    fn apply(&self, event: SchedulerEvent) -> SchedulerTransition {
        self.state
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .apply(event)
    }
}

struct NoopObserver;

impl SyncObserver for NoopObserver {
    fn is_cancelled(&self) -> bool {
        false
    }

    fn on_progress(&self, _progress: exchange::SyncProgress) {}
}

fn sync_lock(database_path: &str) -> Arc<AsyncMutex<()>> {
    let mut locks = SYNC_LOCKS.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(lock) = locks.get(database_path).and_then(Weak::upgrade) {
        return lock;
    }
    let lock = Arc::new(AsyncMutex::new(()));
    locks.insert(database_path.to_owned(), Arc::downgrade(&lock));
    lock
}

pub(crate) fn library_sync_lock(sidecar_root: &Path) -> Result<Arc<AsyncMutex<()>>, CoreError> {
    Ok(sync_lock(&database_path(sidecar_root)?))
}

fn database_path(sidecar_root: &Path) -> Result<String, CoreError> {
    LibraryContext::database_path(sidecar_root)
}

fn sqlite_timestamp(timestamp: u64) -> Result<i64, CoreError> {
    i64::try_from(timestamp)
        .map_err(|_| CoreError::Sync("Timestamp exceeds SQLite INTEGER range".into()))
}

pub struct SyncService;

impl SyncService {
    pub fn scope_remote_root(base: Option<&str>, library: &str) -> Result<String, CoreError> {
        crate::infrastructure::storage::scope_remote_root(base, library)
    }

    /// Read the registration once off the caller's thread. A credential may only be
    /// used with the data source it was obtained for, including after a rebind.
    pub async fn registered_library_storage(
        config_path: &Path,
        library_id: &str,
        library_root: &str,
        data_source_id: Option<&str>,
        credential: Option<RemoteCredential>,
    ) -> Result<(Library, LibraryStorageConfig), CoreError> {
        let path = config_path.to_owned();
        let config = tokio::task::spawn_blocking(move || super::config::ConfigService::load(&path))
            .await
            .map_err(|error| CoreError::Config(error.to_string()))??
            .ok_or_else(|| CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        let library = config
            .libraries
            .iter()
            .find(|library| library.id == library_id)
            .ok_or_else(|| CoreError::LibraryNotFound(library_id.to_owned()))?;
        if (library.is_remote() && library.data_source_id.as_deref() != data_source_id)
            || (!library.is_remote() && (credential.is_some() || data_source_id.is_some()))
        {
            return Err(CoreError::Config("LIBRARY_DATASOURCE_MISMATCH".into()));
        }
        let storage =
            Self::storage_for_library(&config, library, library_root, credential.as_ref())?;
        Ok((library.clone(), storage))
    }

    pub fn resolve_library_storage(
        config: &AppConfig,
        library_id: &str,
        local_root_path: &str,
        credential: Option<&RemoteCredential>,
    ) -> Result<LibraryStorageConfig, CoreError> {
        let library = config
            .libraries
            .iter()
            .find(|library| library.id == library_id)
            .ok_or_else(|| CoreError::LibraryNotFound(library_id.to_owned()))?;
        Self::storage_for_library(config, library, local_root_path, credential)
    }

    fn storage_for_library(
        config: &AppConfig,
        library: &Library,
        local_root_path: &str,
        credential: Option<&RemoteCredential>,
    ) -> Result<LibraryStorageConfig, CoreError> {
        if !library.is_remote() {
            let root = local_root_path.trim();
            if root.is_empty() {
                return Err(CoreError::Config("LIBRARY_ROOT_PATH_REQUIRED".into()));
            }
            return Ok(LibraryStorageConfig::LocalDirect {
                root: root.to_owned(),
            });
        }

        let data_source_id = library
            .data_source_id
            .as_deref()
            .ok_or_else(|| CoreError::Config("LIBRARY_DATA_SOURCE_MISSING".into()))?;
        let source = config
            .data_sources
            .iter()
            .find(|source| source.id() == data_source_id)
            .ok_or_else(|| {
                CoreError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}"))
            })?;
        if library.source_type.as_ref() != Some(&source.source_type()) {
            return Err(CoreError::Config("LIBRARY_DATASOURCE_TYPE_MISMATCH".into()));
        }
        let credential =
            credential.ok_or_else(|| CoreError::Config("REMOTE_CREDENTIAL_REQUIRED".into()))?;
        let library_root = library.source_path.as_deref().unwrap_or_default();

        crate::infrastructure::storage::resolve_remote_storage(source, credential, library_root)
    }

    pub async fn sync_sidecar(
        sidecar_root: &Path,
        library_root: &Path,
        now_ms: i64,
        mode: SidecarSyncMode,
        storage: &LibraryStorageConfig,
    ) -> Result<SidecarSyncReport, CoreError> {
        Self::sync_sidecar_observed(
            sidecar_root,
            library_root,
            now_ms,
            mode,
            storage,
            &NoopObserver,
        )
        .await
    }

    pub async fn sync_sidecar_observed(
        sidecar_root: &Path,
        library_root: &Path,
        now_ms: i64,
        mode: SidecarSyncMode,
        storage: &LibraryStorageConfig,
        observer: &dyn SyncObserver,
    ) -> Result<SidecarSyncReport, CoreError> {
        let operator = transport::build_storage_operator(storage)?;
        Self::sync_sidecar_with_operator_observed(
            sidecar_root,
            library_root,
            now_ms,
            mode,
            &operator,
            is_remote_storage(storage),
            observer,
        )
        .await
    }

    pub(crate) async fn sync_sidecar_with_operator(
        sidecar_root: &Path,
        library_root: &Path,
        now_ms: i64,
        mode: SidecarSyncMode,
        operator: &Operator,
        remote_content: bool,
    ) -> Result<SidecarSyncReport, CoreError> {
        Self::sync_sidecar_with_operator_observed(
            sidecar_root,
            library_root,
            now_ms,
            mode,
            operator,
            remote_content,
            &NoopObserver,
        )
        .await
    }

    async fn sync_sidecar_with_operator_observed(
        sidecar_root: &Path,
        library_root: &Path,
        now_ms: i64,
        mode: SidecarSyncMode,
        operator: &Operator,
        remote_content: bool,
        observer: &dyn SyncObserver,
    ) -> Result<SidecarSyncReport, CoreError> {
        let _operation = crate::database::operation(sidecar_root)?;
        let started_at = tokio::time::Instant::now();
        let context = LibraryContext::open(sidecar_root).await?;
        let database_path = context.path();
        let lock = library_sync_lock(sidecar_root)?;
        let _guard = lock.lock().await;
        let identity = context.identity(library_root).await?;
        let remote_myreader = remote_content && library::read_myreader_marker(library_root).is_ok();
        let report = exchange::sync_database_with_operator_observed(
            database_path,
            operator,
            &identity,
            now_ms,
            mode,
            observer,
        )
        .await?;
        if remote_myreader {
            super::content::ContentService::retry_remote_deletes(sidecar_root, operator).await?;
            let document = persistence::inspect_for_sync(database_path, &identity).await?;
            super::content::ContentService::reconcile_myreader_catalog(
                sidecar_root,
                library_root,
                &document.projection.catalog_books,
            )
            .await?;
        }
        let completed_at = now_ms
            .saturating_add(i64::try_from(started_at.elapsed().as_millis()).unwrap_or(i64::MAX));
        persistence::mark_schedule_succeeded(
            database_path,
            (mode == SidecarSyncMode::Full).then_some(completed_at),
        )
        .await?;
        Ok(report)
    }

    pub async fn sync_library(
        config_path: &Path,
        sidecar_root: &Path,
        library_root: &Path,
        library_id: &str,
        now_ms: i64,
        options: LibrarySyncOptions,
        storage: &LibraryStorageConfig,
    ) -> Result<LibrarySyncReport, CoreError> {
        Self::sync_library_observed(
            config_path,
            sidecar_root,
            library_root,
            library_id,
            now_ms,
            options,
            storage,
            &NoopObserver,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn sync_library_observed(
        config_path: &Path,
        sidecar_root: &Path,
        library_root: &Path,
        library_id: &str,
        now_ms: i64,
        options: LibrarySyncOptions,
        storage: &LibraryStorageConfig,
        observer: &dyn SyncObserver,
    ) -> Result<LibrarySyncReport, CoreError> {
        let config = super::config::ConfigService::load(config_path)?
            .ok_or_else(|| CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        let library = config
            .libraries
            .iter()
            .find(|library| library.id == library_id)
            .cloned()
            .ok_or_else(|| CoreError::LibraryNotFound(library_id.to_owned()))?;
        Self::sync_resolved_library_observed(
            config_path,
            sidecar_root,
            library_root,
            library,
            now_ms,
            options,
            storage,
            observer,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn sync_resolved_library_observed(
        config_path: &Path,
        sidecar_root: &Path,
        library_root: &Path,
        mut library: Library,
        now_ms: i64,
        options: LibrarySyncOptions,
        storage: &LibraryStorageConfig,
        observer: &dyn SyncObserver,
    ) -> Result<LibrarySyncReport, CoreError> {
        super::library::LibraryService::validate_registered_roots(
            config_path,
            &library,
            Some(sidecar_root),
            library_root,
        )?;
        let started_at = Instant::now();
        let operator = transport::build_storage_operator(storage)?;

        let myreader = if scope_has_myreader(options.scope) {
            match Self::sync_sidecar_with_operator_observed(
                sidecar_root,
                library_root,
                now_ms,
                options.sidecar_mode,
                &operator,
                is_remote_storage(storage),
                observer,
            )
            .await
            {
                Ok(report) => {
                    observer.on_sidecar_complete(&exchange::SyncReport {
                        reading_positions: report.reading_positions,
                        pushed: report.pushed,
                        pulled: report.pulled,
                    });
                    observer.on_progress(exchange::SyncProgress {
                        stage: exchange::SyncStage::SidecarComplete,
                        completed: 1,
                        total: 2,
                    });
                    MyReaderSyncReport {
                        skipped: false,
                        skip_reason: None,
                        mode: options.sidecar_mode,
                        pushed: report.pushed,
                        pulled: report.pulled,
                        error: None,
                        failure_kind: None,
                    }
                }
                Err(error) => MyReaderSyncReport {
                    skipped: true,
                    skip_reason: Some("error".into()),
                    mode: options.sidecar_mode,
                    pushed: 0,
                    pulled: 0,
                    failure_kind: Some(Self::failure_kind(&error)),
                    error: Some(error.to_string()),
                },
            }
        } else {
            MyReaderSyncReport {
                skipped: true,
                skip_reason: Some("not_applicable".into()),
                mode: options.sidecar_mode,
                pushed: 0,
                pulled: 0,
                error: None,
                failure_kind: None,
            }
        };

        if library.library_type == crate::models::LibraryType::MyReader && !myreader.skipped {
            library = super::catalog::refresh_managed_book_count(
                config_path,
                &library.id,
                sidecar_root,
                library_root,
            )
            .await?;
        }

        let (calibre, calibre_failure_kind) = if library.library_type
            == crate::models::LibraryType::Calibre
            && scope_has_calibre(options.scope)
        {
            observer.on_progress(exchange::SyncProgress {
                stage: exchange::SyncStage::Calibre,
                completed: 1,
                total: 2,
            });
            match sync_calibre(
                config_path,
                library.clone(),
                sidecar_root,
                library_root,
                options.force_calibre,
                &operator,
            )
            .await
            {
                Ok(report) => (report, None),
                Err(error) => {
                    let failure_kind = Some(Self::failure_kind(&error));
                    (
                        CalibreSyncReport {
                            skipped: true,
                            skip_reason: Some("error".into()),
                            changed: false,
                            library,
                            error: Some(error.to_string()),
                        },
                        failure_kind,
                    )
                }
            }
        } else {
            (
                CalibreSyncReport {
                    skipped: true,
                    skip_reason: Some("not_applicable".into()),
                    changed: false,
                    library,
                    error: None,
                },
                None,
            )
        };

        observer.on_progress(exchange::SyncProgress {
            stage: exchange::SyncStage::Complete,
            completed: 2,
            total: 2,
        });
        let (error, failure_kind) = if let Some(error) = myreader.error.clone() {
            (Some(error), myreader.failure_kind)
        } else {
            (calibre.error.clone(), calibre_failure_kind)
        };
        Ok(LibrarySyncReport {
            library_id: calibre.library.id.clone(),
            library_name: calibre.library.name.clone(),
            calibre,
            myreader,
            duration_ms: u64::try_from(started_at.elapsed().as_millis()).unwrap_or(u64::MAX),
            error,
            failure_kind,
        })
    }

    pub async fn has_pending_work(sidecar_root: &Path) -> Result<bool, CoreError> {
        let context = LibraryContext::open(sidecar_root).await?;
        exchange::has_publishable_database_work(context.path())
            .await
            .map_err(Into::into)
    }

    pub async fn effective_mode(
        sidecar_root: &Path,
        requested_mode: SidecarSyncMode,
        now_ms: i64,
        freshness_ms: i64,
    ) -> Result<Option<SidecarSyncMode>, CoreError> {
        if requested_mode == SidecarSyncMode::PushOnly {
            return Ok(Some(SidecarSyncMode::PushOnly));
        }
        let context = LibraryContext::open(sidecar_root).await?;
        let path = context.path();
        let last_pull = persistence::read_schedule_state(path)
            .await?
            .and_then(|state| state.last_successful_pull_at);
        let is_fresh = last_pull.is_some_and(|last_pull| {
            last_pull <= now_ms && now_ms.saturating_sub(last_pull) < freshness_ms
        });
        if !is_fresh {
            return Ok(Some(SidecarSyncMode::Full));
        }
        if exchange::has_publishable_database_work(path).await? {
            return Ok(Some(SidecarSyncMode::PushOnly));
        }
        Ok(None)
    }

    pub async fn schedule_snapshot(sidecar_root: &Path) -> Result<SyncScheduleSnapshot, CoreError> {
        let context = LibraryContext::open(sidecar_root).await?;
        let state = persistence::read_schedule_state(context.path()).await?;
        Ok(SyncScheduleSnapshot {
            last_successful_pull_at: state
                .as_ref()
                .and_then(|state| state.last_successful_pull_at),
            next_retry_at: state.as_ref().and_then(|state| state.next_retry_at),
            transient_failure_count: state
                .as_ref()
                .map_or(0, |state| state.transient_failure_count),
            suspended_reason: state.and_then(|state| state.suspended_reason),
        })
    }

    pub async fn record_retry(
        sidecar_root: &Path,
        next_retry_at: i64,
        failure_count: u32,
    ) -> Result<(), CoreError> {
        let context = LibraryContext::open(sidecar_root).await?;
        let path = context.path();
        let last_successful_pull_at = persistence::read_schedule_state(path)
            .await?
            .and_then(|state| state.last_successful_pull_at);
        Ok(persistence::write_schedule_state(
            path,
            &SyncScheduleState {
                last_successful_pull_at,
                next_retry_at: Some(next_retry_at),
                transient_failure_count: failure_count,
                suspended_reason: None,
            },
        )
        .await?)
    }

    pub async fn record_suspension(sidecar_root: &Path, reason: &str) -> Result<(), CoreError> {
        let context = LibraryContext::open(sidecar_root).await?;
        let path = context.path();
        let last_successful_pull_at = persistence::read_schedule_state(path)
            .await?
            .and_then(|state| state.last_successful_pull_at);
        Ok(persistence::write_schedule_state(
            path,
            &SyncScheduleState {
                last_successful_pull_at,
                next_retry_at: None,
                transient_failure_count: 0,
                suspended_reason: Some(reason.to_owned()),
            },
        )
        .await?)
    }

    /// Both Rust adapters use this policy, even when linked to different HTTP clients.
    pub fn request_failure_kind(
        status: Option<u16>,
        is_builder: bool,
        is_decode: bool,
    ) -> SyncFailureKind {
        match status {
            Some(401 | 403) => SyncFailureKind::Credential,
            Some(408 | 429) => SyncFailureKind::Connectivity,
            Some(400..=499) => SyncFailureKind::Configuration,
            _ if is_builder => SyncFailureKind::Configuration,
            _ if is_decode => SyncFailureKind::Unexpected,
            _ => SyncFailureKind::Connectivity,
        }
    }

    /// Classifies a sync failure without interpreting diagnostic text.
    pub fn failure_kind(error: &CoreError) -> SyncFailureKind {
        match error {
            CoreError::Request(error) => Self::request_failure_kind(
                error.status().map(|status| status.as_u16()),
                error.is_builder(),
                error.is_decode(),
            ),
            CoreError::StorageBackend(error) => match error.kind() {
                opendal::ErrorKind::PermissionDenied => SyncFailureKind::Credential,
                opendal::ErrorKind::ConfigInvalid
                | opendal::ErrorKind::NotFound
                | opendal::ErrorKind::Unsupported
                | opendal::ErrorKind::IsADirectory
                | opendal::ErrorKind::NotADirectory => SyncFailureKind::Configuration,
                opendal::ErrorKind::RateLimited => SyncFailureKind::Connectivity,
                // RetryLayer replaces the temporary flag with persistent. Known
                // permanent kinds are handled above; retry other failures later.
                _ if error.is_temporary() || error.is_persistent() => SyncFailureKind::Connectivity,
                _ => SyncFailureKind::Unexpected,
            },
            CoreError::Storage(_) => SyncFailureKind::Connectivity,
            CoreError::Config(_)
            | CoreError::NotFound(_)
            | CoreError::LibraryAlreadyExists
            | CoreError::LibraryNotFound(_)
            | CoreError::NoActiveLibrary
            | CoreError::MetadataDbNotFound(_)
            | CoreError::LibraryMarkerNotFound(_)
            | CoreError::LibraryRootNotEmpty
            | CoreError::LibraryFolderAlreadyExists
            | CoreError::DataSourceInUse(_) => SyncFailureKind::Configuration,
            CoreError::LibraryContainsMetadataDb => SyncFailureKind::DataIntegrity,
            CoreError::DataIntegrity(_) => SyncFailureKind::DataIntegrity,
            CoreError::Tts { kind, .. } => kind.failure_kind(),
            CoreError::Io(_)
            | CoreError::Database(_)
            | CoreError::Serialize(_)
            | CoreError::Sync(_) => SyncFailureKind::Unexpected,
        }
    }

    pub fn classify_failure(kind: SyncFailureKind) -> SyncFailureDisposition {
        match kind {
            SyncFailureKind::Connectivity => SyncFailureDisposition::Retry,
            SyncFailureKind::Configuration
            | SyncFailureKind::Credential
            | SyncFailureKind::DataIntegrity
            | SyncFailureKind::Unexpected => SyncFailureDisposition::Suspend,
        }
    }
}

fn scope_has_calibre(scope: LibrarySyncScope) -> bool {
    matches!(scope, LibrarySyncScope::All | LibrarySyncScope::Calibre)
}

fn scope_has_myreader(scope: LibrarySyncScope) -> bool {
    matches!(scope, LibrarySyncScope::All | LibrarySyncScope::Myreader)
}

async fn sync_calibre(
    config_path: &Path,
    mut library: Library,
    sidecar_root: &Path,
    library_root: &Path,
    force: bool,
    operator: &Operator,
) -> Result<CalibreSyncReport, CoreError> {
    drop(crate::database::operation(sidecar_root)?);
    let metadata = match operator.stat("metadata.db").await {
        Ok(metadata) => Some(metadata),
        Err(error) if error.kind() == opendal::ErrorKind::NotFound => None,
        Err(error) => return Err(error.into()),
    };
    let version = metadata.as_ref().map(metadata_version);
    if version.is_none() && !force {
        return Ok(CalibreSyncReport {
            skipped: true,
            skip_reason: Some("unchanged".into()),
            changed: false,
            library,
            error: None,
        });
    }
    if !force && version.is_some() && library.metadata_etag == version {
        return Ok(CalibreSyncReport {
            skipped: true,
            skip_reason: Some("unchanged".into()),
            changed: false,
            library,
            error: None,
        });
    }

    let old_books = if library_root.join("metadata.db").is_file() {
        match async {
            CatalogRepository::open(&library_root.to_string_lossy())
                .await?
                .get_book_summaries()
                .await
        }
        .await
        {
            Ok(books) => books,
            Err(CoreError::DataIntegrity(error)) if library.is_remote() => {
                tracing::warn!(%error, "Refreshing incompatible Calibre cache; retaining cached book files");
                Vec::new()
            }
            Err(error) => return Err(error),
        }
    } else {
        Vec::new()
    };
    let _operation = if library.is_remote() {
        library::metadata::download_and_validate_metadata(operator, "", library_root)
            .await?
            .1
    } else {
        crate::database::operation(sidecar_root)?
    };
    let (_, new_books) = CatalogRepository::inspect_library(library_root).await?;
    if library.is_remote() {
        evict_stale_book_files(sidecar_root, library_root, &old_books, &new_books).await;
    }
    library.book_count = u64::try_from(new_books.len()).unwrap_or(u64::MAX);
    library.metadata_etag = version;
    super::config::ConfigService::replace_library(config_path, library.clone())?;

    Ok(CalibreSyncReport {
        skipped: false,
        skip_reason: None,
        changed: true,
        library,
        error: None,
    })
}

fn metadata_version(metadata: &opendal::Metadata) -> String {
    metadata.etag().map(ToOwned::to_owned).unwrap_or_else(|| {
        format!(
            "{:?}-{}",
            metadata.last_modified(),
            metadata.content_length()
        )
    })
}

fn is_remote_storage(storage: &LibraryStorageConfig) -> bool {
    !matches!(storage, LibraryStorageConfig::LocalDirect { .. })
}

async fn evict_stale_book_files(
    sidecar_root: &Path,
    library_root: &Path,
    old_books: &[BookSummary],
    new_books: &[BookSummary],
) {
    let new_by_id = new_books
        .iter()
        .map(|book| (book.id, book))
        .collect::<HashMap<_, _>>();
    for old_book in old_books {
        match new_by_id.get(&old_book.id) {
            None => {
                evict_cached_file(
                    sidecar_root,
                    library_root,
                    &Path::new(&old_book.path)
                        .join("cover.jpg")
                        .to_string_lossy(),
                )
                .await;
                for path in &old_book.format_paths {
                    evict_cached_file(sidecar_root, library_root, path).await;
                }
            }
            Some(new_book) if old_book.path != new_book.path => {
                evict_cached_file(
                    sidecar_root,
                    library_root,
                    &Path::new(&old_book.path)
                        .join("cover.jpg")
                        .to_string_lossy(),
                )
                .await;
            }
            Some(_) => {}
        }
    }
}

async fn evict_cached_file(sidecar_root: &Path, library_root: &Path, relative_path: &str) {
    let Ok(relative_path) = crate::infrastructure::storage::normalize_remote_path(relative_path)
    else {
        return;
    };
    if relative_path.is_empty() {
        return;
    }
    match tokio::fs::remove_file(library_root.join(&relative_path)).await {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return,
    }
    let _ =
        super::content::ContentService::mark_file_remote_only(sidecar_root, &relative_path).await;
}

#[cfg(test)]
mod tests {
    use crate::database;
    use crate::sync::persistence;
    use std::sync::Mutex;

    use crate::models::{
        AppConfig, DataSource, Library, LibraryStorageConfig, LibrarySyncOptions, LibrarySyncScope,
        RemoteCredential,
    };
    use crate::sync::exchange::{SyncProgress, SyncReport};

    use super::*;

    const LIBRARY_UUID: &str = "018f2f8d-980b-40ef-b72e-c6e86cb7cc28";

    fn seed_calibre_database(root: &Path, book_ids: &[i64]) {
        std::fs::create_dir_all(root).unwrap();
        let connection = rusqlite::Connection::open(root.join("metadata.db")).unwrap();
        connection
            .execute_batch(include_str!("../../tests/fixtures/calibre_books.sql"))
            .unwrap();
        connection
            .execute_batch(
                "CREATE TABLE data (
                    id INTEGER PRIMARY KEY,
                    book INTEGER NOT NULL,
                    format TEXT NOT NULL,
                    uncompressed_size INTEGER NOT NULL,
                    name TEXT NOT NULL
                );
                CREATE TABLE library_id (
                    id INTEGER PRIMARY KEY,
                    uuid TEXT NOT NULL UNIQUE
                );",
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO library_id (id, uuid) VALUES (1, ?1)",
                [LIBRARY_UUID],
            )
            .unwrap();
        for (index, book_id) in book_ids.iter().copied().enumerate() {
            connection
                .execute(
                    "INSERT INTO books (
                        id, title, sort, path, has_cover, last_modified
                    ) VALUES (?1, ?2, ?2, ?3, 0, '2026-01-01')",
                    rusqlite::params![
                        book_id,
                        format!("Book {book_id}"),
                        format!("Author/Book {book_id}")
                    ],
                )
                .unwrap();
            connection
                .execute(
                    "INSERT INTO data (
                        id, book, format, uncompressed_size, name
                    ) VALUES (?1, ?2, 'EPUB', 100, ?3)",
                    rusqlite::params![index as i64 + 1, book_id, format!("Book {book_id}")],
                )
                .unwrap();
        }
    }

    fn count_calibre_books(root: &Path) -> usize {
        let connection = rusqlite::Connection::open(root.join("metadata.db")).unwrap();
        connection
            .query_row("SELECT COUNT(*) FROM books", [], |row| row.get::<_, i64>(0))
            .unwrap()
            .try_into()
            .unwrap()
    }

    fn seed_config(path: &Path) {
        let mut config = AppConfig::empty();
        config.libraries.push(Library {
            id: "library-1".into(),
            name: "Library".into(),
            path: "remote://library".into(),
            library_type: crate::models::LibraryType::Calibre,
            book_count: 1,
            metadata_uri: Some("file:///cache/metadata.db".into()),
            added_at: None,
            data_source_id: Some("source-1".into()),
            source_type: Some("webdav".into()),
            source_path: Some("/Library".into()),
            metadata_etag: None,
            security_scoped_bookmark: None,
        });
        crate::services::config::ConfigService::load_or_initialize(path, Some(config)).unwrap();
    }

    fn all_sync_options() -> LibrarySyncOptions {
        LibrarySyncOptions {
            scope: LibrarySyncScope::All,
            force_calibre: false,
            sidecar_mode: SidecarSyncMode::Full,
        }
    }

    #[tokio::test]
    async fn resolving_storage_yields_to_the_caller_while_a_config_write_holds_the_lock() {
        use crate::services::config::ConfigService;
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("config.json");
        seed_config(&config);
        let writer_path = config.clone();
        let (locked, ready) = std::sync::mpsc::channel();
        let (release, resume) = std::sync::mpsc::channel();
        let writer = std::thread::spawn(move || {
            ConfigService::mutate_config(&writer_path, |state| {
                locked.send(()).unwrap();
                resume
                    .recv_timeout(std::time::Duration::from_secs(5))
                    .unwrap();
                state.libraries.clear();
                state.active_library_id = None;
                Ok(())
            })
            .unwrap()
        });
        ready.recv().unwrap();
        let mut resolution = Box::pin(SyncService::registered_library_storage(
            &config,
            "library-1",
            "/cache",
            Some("source-1"),
            None,
        ));
        assert!(futures::poll!(&mut resolution).is_pending());
        release.send(()).unwrap();
        writer.join().unwrap();
        assert!(matches!(
            resolution.await,
            Err(CoreError::LibraryNotFound(_))
        ));
    }

    struct OrderObserver {
        library_root: std::path::PathBuf,
        count_at_sidecar_completion: Mutex<Option<usize>>,
    }

    impl SyncObserver for OrderObserver {
        fn is_cancelled(&self) -> bool {
            false
        }

        fn on_progress(&self, _progress: SyncProgress) {}

        fn on_sidecar_complete(&self, _report: &SyncReport) {
            *self.count_at_sidecar_completion.lock().unwrap() =
                Some(count_calibre_books(&self.library_root));
        }
    }

    #[test]
    fn should_scope_webdav_storage_to_library_when_data_source_has_root() {
        let mut config = AppConfig::empty();
        config.data_sources.push(DataSource::Webdav {
            id: "source-1".into(),
            name: "WebDAV".into(),
            enabled: true,
            endpoint: "https://example.com/dav".into(),
            username: "reader".into(),
            root_path: Some("/Reading/".into()),
            has_password: true,
            credential_reference: None,
            readonly: None,
            created_at: None,
        });
        config.libraries.push(Library {
            id: "library-1".into(),
            name: "Library".into(),
            path: "file:///cached/library".into(),
            library_type: crate::models::LibraryType::Calibre,
            book_count: 0,
            metadata_uri: None,
            added_at: None,
            data_source_id: Some("source-1".into()),
            source_type: Some("webdav".into()),
            source_path: Some("/Calibre/Library/".into()),
            metadata_etag: None,
            security_scoped_bookmark: None,
        });

        let storage = SyncService::resolve_library_storage(
            &config,
            "library-1",
            "/runtime/library",
            Some(&RemoteCredential::Webdav {
                password: "secret".into(),
            }),
        )
        .unwrap();

        assert_eq!(
            storage,
            LibraryStorageConfig::Webdav {
                endpoint: "https://example.com/dav".into(),
                username: "reader".into(),
                password: "secret".into(),
                root: Some("/Reading/Calibre/Library".into()),
            }
        );
    }

    #[test]
    fn should_scope_onedrive_storage_to_library_when_data_source_root_is_empty() {
        let mut config = AppConfig::empty();
        config.data_sources.push(DataSource::Onedrive {
            id: "source-1".into(),
            name: "OneDrive".into(),
            enabled: true,
            client_id: "client".into(),
            tenant_id: Some("consumers".into()),
            display_name: None,
            email: None,
            root_path: None,
            has_refresh_token: true,
            credential_reference: None,
            readonly: None,
            created_at: None,
        });
        config.libraries.push(Library {
            id: "library-1".into(),
            name: "Library".into(),
            path: "file:///cached/library".into(),
            library_type: crate::models::LibraryType::Calibre,
            book_count: 0,
            metadata_uri: None,
            added_at: None,
            data_source_id: Some("source-1".into()),
            source_type: Some("onedrive".into()),
            source_path: Some("/Calibre/Library/".into()),
            metadata_etag: None,
            security_scoped_bookmark: None,
        });

        let storage = SyncService::resolve_library_storage(
            &config,
            "library-1",
            "/runtime/library",
            Some(&RemoteCredential::Onedrive {
                access_token: "token".into(),
            }),
        )
        .unwrap();

        assert_eq!(
            storage,
            LibraryStorageConfig::Onedrive {
                access_token: "token".into(),
                root: Some("/Calibre/Library".into()),
            }
        );
    }

    #[test]
    fn should_use_runtime_root_when_local_library_path_is_resolved_by_platform() {
        let mut config = AppConfig::empty();
        config.libraries.push(Library {
            id: "library-1".into(),
            name: "Library".into(),
            path: "file:///stale/sandbox/library".into(),
            library_type: crate::models::LibraryType::Calibre,
            book_count: 0,
            metadata_uri: None,
            added_at: None,
            data_source_id: None,
            source_type: Some("local".into()),
            source_path: None,
            metadata_etag: None,
            security_scoped_bookmark: None,
        });

        let storage = SyncService::resolve_library_storage(
            &config,
            "library-1",
            "/current/sandbox/library",
            None,
        )
        .unwrap();

        assert_eq!(
            storage,
            LibraryStorageConfig::LocalDirect {
                root: "/current/sandbox/library".into(),
            }
        );
    }

    #[tokio::test]
    async fn should_sync_calibre_without_legacy_book_columns() {
        let app = tempfile::tempdir().unwrap();
        let cache = app.path().join("libraries/library-1");
        let local_library = cache.as_path();
        let remote_library = tempfile::tempdir().unwrap();
        seed_calibre_database(local_library, &[1]);
        seed_calibre_database(remote_library.path(), &[1, 2]);
        let config_path = app.path().join("config.json");
        seed_config(&config_path);

        let report = crate::api::sync::SyncService::sync_library(
            &config_path,
            local_library,
            local_library,
            "library-1",
            1_000,
            all_sync_options(),
            &LibraryStorageConfig::LocalDirect {
                root: remote_library.path().to_string_lossy().into_owned(),
            },
        )
        .await
        .unwrap();

        assert_eq!(report.calibre.error, None);
        assert_eq!(report.myreader.error, None);
        assert!(report.calibre.changed);
        assert_eq!(report.calibre.library.book_count, 2);
        let summaries = crate::api::catalog::CatalogService::list_book_summaries(local_library)
            .await
            .unwrap();
        assert_eq!(summaries.len(), 2);
        assert_eq!(summaries[1].format_paths, ["Author/Book 2/Book 2.epub"]);
    }

    #[tokio::test]
    async fn should_sync_sidecar_before_calibre_when_scope_is_all() {
        let app = tempfile::tempdir().unwrap();
        let cache = app.path().join("libraries/library-1");
        let local_library = cache.as_path();
        let remote_library = tempfile::tempdir().unwrap();
        seed_calibre_database(local_library, &[1]);
        seed_calibre_database(remote_library.path(), &[1, 2]);
        let config_path = app.path().join("config.json");
        seed_config(&config_path);
        let observer = OrderObserver {
            library_root: local_library.to_owned(),
            count_at_sidecar_completion: Mutex::new(None),
        };

        let report = SyncService::sync_library_observed(
            &config_path,
            local_library,
            local_library,
            "library-1",
            1_000,
            all_sync_options(),
            &LibraryStorageConfig::LocalDirect {
                root: remote_library.path().to_string_lossy().into_owned(),
            },
            &observer,
        )
        .await
        .unwrap();

        assert_eq!(
            *observer.count_at_sidecar_completion.lock().unwrap(),
            Some(1)
        );
        assert_eq!(count_calibre_books(local_library), 2);
        assert!(report.calibre.changed);
        assert_eq!(report.myreader.error, None);
    }

    #[tokio::test]
    async fn should_sync_myreader_document_and_skip_calibre_stage_for_owned_library() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let library_root = directory.path().join("My Library");
        let sidecars = directory.path().join("libraries");
        let (_, library) = crate::services::library::LibraryService::create_local_myreader(
            &config_path,
            crate::models::LocalLibraryRequest {
                library_root_path: library_root.to_string_lossy().into_owned(),
                path: library_root.to_string_lossy().into_owned(),
                source_path: None,
                sidecar_container_parent_path: Some(sidecars.to_string_lossy().into_owned()),
                name: None,
                metadata_uri: None,
                added_at: None,
                security_scoped_bookmark: None,
            },
            100,
        )
        .await
        .unwrap();
        let marker =
            crate::services::library::LibraryService::read_myreader_marker(&library_root).unwrap();
        let sidecar_root = sidecars.join(&library.id);

        let report = SyncService::sync_library(
            &config_path,
            &sidecar_root,
            &library_root,
            &library.id,
            200,
            all_sync_options(),
            &LibraryStorageConfig::LocalDirect {
                root: library_root.to_string_lossy().into_owned(),
            },
        )
        .await
        .unwrap();

        assert_eq!(report.myreader.error, None);
        assert!(report.myreader.pushed > 0);
        assert!(report.calibre.skipped);
        assert_eq!(
            report.calibre.skip_reason.as_deref(),
            Some("not_applicable")
        );
        assert!(library_root
            .join(".myreader/automerge")
            .join(marker.library_uuid)
            .is_dir());
        assert!(!library_root.join("metadata.db").exists());
    }

    #[tokio::test]
    async fn should_update_myreader_book_count_when_sidecar_sync_completes() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let library_root = directory.path().join("My Library");
        let sidecars = directory.path().join("libraries");
        let (_, library) = crate::services::library::LibraryService::create_local_myreader(
            &config_path,
            crate::models::LocalLibraryRequest {
                library_root_path: library_root.to_string_lossy().into_owned(),
                path: library_root.to_string_lossy().into_owned(),
                source_path: None,
                sidecar_container_parent_path: Some(sidecars.to_string_lossy().into_owned()),
                name: None,
                metadata_uri: None,
                added_at: None,
                security_scoped_bookmark: None,
            },
            100,
        )
        .await
        .unwrap();
        let sidecar_root = sidecars.join(&library.id);
        let source_file = directory.path().join("Book.epub");
        tokio::fs::write(&source_file, b"epub-content")
            .await
            .unwrap();
        let catalog = crate::services::catalog::CatalogContext {
            config_path: config_path.display().to_string(),
            library_id: library.id.clone(),
            sidecar_root_path: sidecar_root.display().to_string(),
            content_root_path: library_root.display().to_string(),
        };
        let imported = catalog
            .import_local_book(crate::models::ImportBookRequest {
                source_file_path: source_file.to_string_lossy().into_owned(),
                source_file_name: None,
                title: Some("Book".into()),
                authors: vec!["Author".into()],
                recorded_at_ms: 200,
                consume_source_file: false,
            })
            .await
            .unwrap();
        let storage = LibraryStorageConfig::LocalDirect {
            root: library_root.to_string_lossy().into_owned(),
        };

        let imported_report = SyncService::sync_library(
            &config_path,
            &sidecar_root,
            &library_root,
            &library.id,
            300,
            all_sync_options(),
            &storage,
        )
        .await
        .unwrap();

        assert_eq!(imported_report.calibre.library.book_count, 1);
        let imported_config = crate::services::config::ConfigService::load(&config_path)
            .unwrap()
            .unwrap();
        assert_eq!(imported_config.libraries[0].book_count, 1);

        catalog.delete_local_book(imported.id, 400).await.unwrap();

        let deleted_report = SyncService::sync_library(
            &config_path,
            &sidecar_root,
            &library_root,
            &library.id,
            500,
            all_sync_options(),
            &storage,
        )
        .await
        .unwrap();

        assert_eq!(deleted_report.calibre.library.book_count, 0);
        let deleted_config = crate::services::config::ConfigService::load(&config_path)
            .unwrap()
            .unwrap();
        assert_eq!(deleted_config.libraries[0].book_count, 0);
    }

    #[tokio::test]
    async fn should_continue_calibre_when_sidecar_data_is_damaged() {
        let app = tempfile::tempdir().unwrap();
        let cache = app.path().join("libraries/library-1");
        let local_library = cache.as_path();
        let remote_library = tempfile::tempdir().unwrap();
        seed_calibre_database(local_library, &[1]);
        seed_calibre_database(remote_library.path(), &[1, 2]);
        let invalid_object = remote_library
            .path()
            .join(".myreader")
            .join("automerge")
            .join(LIBRARY_UUID)
            .join("incremental")
            .join("not-a-content-hash");
        std::fs::create_dir_all(invalid_object.parent().unwrap()).unwrap();
        std::fs::write(invalid_object, b"damaged").unwrap();
        let config_path = app.path().join("config.json");
        seed_config(&config_path);

        let report = SyncService::sync_library(
            &config_path,
            local_library,
            local_library,
            "library-1",
            1_000,
            all_sync_options(),
            &LibraryStorageConfig::LocalDirect {
                root: remote_library.path().to_string_lossy().into_owned(),
            },
        )
        .await
        .unwrap();

        assert_eq!(count_calibre_books(local_library), 2);
        assert!(report.calibre.changed);
        assert!(report.myreader.error.is_some());
        assert_eq!(
            report.myreader.failure_kind,
            Some(SyncFailureKind::DataIntegrity)
        );
        assert_eq!(report.failure_kind, Some(SyncFailureKind::DataIntegrity));
    }

    #[tokio::test]
    async fn should_evict_removed_book_files_when_remote_calibre_changes() {
        let app = tempfile::tempdir().unwrap();
        let cache = app.path().join("libraries/library-1");
        let local_library = cache.as_path();
        let remote_library = tempfile::tempdir().unwrap();
        seed_calibre_database(local_library, &[1]);
        seed_calibre_database(remote_library.path(), &[2]);
        let removed_book_root = local_library.join("Author/Book 1");
        std::fs::create_dir_all(&removed_book_root).unwrap();
        let cover = removed_book_root.join("cover.jpg");
        let format = removed_book_root.join("Book 1.epub");
        std::fs::write(&cover, b"cover").unwrap();
        std::fs::write(&format, b"book").unwrap();
        let config_path = app.path().join("config.json");
        seed_config(&config_path);

        SyncService::sync_library(
            &config_path,
            local_library,
            local_library,
            "library-1",
            1_000,
            all_sync_options(),
            &LibraryStorageConfig::LocalDirect {
                root: remote_library.path().to_string_lossy().into_owned(),
            },
        )
        .await
        .unwrap();

        assert!(!cover.exists());
        assert!(!format.exists());
        let state = crate::services::content::ContentService::get_file_state(
            local_library,
            "Author/Book 1/Book 1.epub",
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(state.local_state.as_str(), "remote_only");
    }

    fn begin_execution(coordinator: &SyncCoordinator) -> crate::sync::scheduler::SyncExecution {
        let scheduled = coordinator.request(
            "library-1",
            SidecarSyncMode::Full,
            "app_foregrounded",
            crate::sync::scheduler::SyncTiming::Immediate,
            1_000,
        );
        coordinator
            .begin("library-1", scheduled.schedules[0].generation)
            .execution
            .expect("execution should begin")
    }

    #[tokio::test]
    async fn should_pull_when_no_successful_pull_exists() {
        let directory = tempfile::tempdir().unwrap();

        let mode =
            SyncService::effective_mode(directory.path(), SidecarSyncMode::Full, 1_000, 30_000)
                .await
                .unwrap();

        assert_eq!(mode, Some(SidecarSyncMode::Full));
    }

    #[tokio::test]
    async fn should_skip_when_pull_is_fresh_and_no_work_is_pending() {
        let directory = tempfile::tempdir().unwrap();
        database::open_db(directory.path().to_str().unwrap())
            .await
            .unwrap();
        let path = database_path(directory.path()).unwrap();
        persistence::mark_schedule_succeeded(&path, Some(1_000)).unwrap();

        let mode =
            SyncService::effective_mode(directory.path(), SidecarSyncMode::Full, 2_000, 30_000)
                .await
                .unwrap();

        assert_eq!(mode, None);
    }

    #[test]
    fn should_retry_when_failure_can_recover_automatically() {
        assert_eq!(
            SyncService::classify_failure(SyncFailureKind::Connectivity),
            SyncFailureDisposition::Retry
        );
        assert_eq!(
            SyncService::classify_failure(SyncFailureKind::Credential),
            SyncFailureDisposition::Suspend
        );
        assert_eq!(
            SyncService::classify_failure(SyncFailureKind::Unexpected),
            SyncFailureDisposition::Suspend
        );
    }

    #[test]
    fn should_classify_core_errors_when_a_sync_phase_fails() {
        assert_eq!(
            SyncService::failure_kind(&CoreError::Storage("network unavailable".into())),
            SyncFailureKind::Connectivity
        );
        assert_eq!(
            SyncService::failure_kind(&CoreError::Config("invalid endpoint".into())),
            SyncFailureKind::Configuration
        );
        assert_eq!(
            SyncService::failure_kind(&CoreError::DataIntegrity("missing change".into())),
            SyncFailureKind::DataIntegrity
        );
    }

    #[test]
    fn http_failures_only_retry_transient_or_transport_errors() {
        use SyncFailureKind::{Configuration, Connectivity, Credential, Unexpected};
        for (status, expected) in [
            (401, Credential),
            (403, Credential),
            (404, Configuration),
            (408, Connectivity),
            (429, Connectivity),
            (503, Connectivity),
        ] {
            assert_eq!(
                SyncService::request_failure_kind(Some(status), false, false),
                expected
            );
        }
        assert_eq!(
            SyncService::request_failure_kind(None, true, false),
            Configuration
        );
        assert_eq!(
            SyncService::request_failure_kind(None, false, true),
            Unexpected
        );
        assert_eq!(
            SyncService::request_failure_kind(None, false, false),
            Connectivity
        );
    }

    #[test]
    fn should_preserve_storage_failure_semantics_across_sync_errors() {
        use opendal::{Error, ErrorKind};
        use std::error::Error as _;

        for (source, expected) in [
            (
                Error::new(ErrorKind::Unexpected, "credential text").set_temporary(),
                SyncFailureKind::Connectivity,
            ),
            (
                Error::new(ErrorKind::Unexpected, "retry exhausted").set_persistent(),
                SyncFailureKind::Connectivity,
            ),
            (
                Error::new(ErrorKind::PermissionDenied, "network text").set_persistent(),
                SyncFailureKind::Credential,
            ),
            (
                Error::new(ErrorKind::ConfigInvalid, "network text").set_persistent(),
                SyncFailureKind::Configuration,
            ),
            (
                Error::new(ErrorKind::RateLimited, "slow down"),
                SyncFailureKind::Connectivity,
            ),
            (
                Error::new(ErrorKind::Unexpected, "network text"),
                SyncFailureKind::Unexpected,
            ),
        ] {
            let error = CoreError::from(crate::sync::SyncError::from(source));
            assert_eq!(SyncService::failure_kind(&error), expected);
            assert!(error.source().unwrap().is::<opendal::Error>());
        }
    }

    #[tokio::test]
    async fn should_recover_by_http_failure_kind_when_remote_sync_fails() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        for (status, expected) in [
            ("503 Service Unavailable", SyncFailureKind::Connectivity),
            ("429 Too Many Requests", SyncFailureKind::Connectivity),
            ("401 Unauthorized", SyncFailureKind::Credential),
            ("403 Forbidden", SyncFailureKind::Credential),
            ("400 Bad Request", SyncFailureKind::Unexpected),
        ] {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let server = tokio::spawn(async move {
                loop {
                    let (mut connection, _) = listener.accept().await.unwrap();
                    let mut request = vec![0; 4096];
                    if connection.read(&mut request).await.unwrap() == 0 {
                        continue;
                    }
                    connection
                        .write_all(
                            format!(
                                "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                            )
                            .as_bytes(),
                        )
                        .await
                        .unwrap();
                }
            });
            let app = tempfile::tempdir().unwrap();
            let cache = app.path().join("libraries/library-1");
            let library = cache.as_path();
            seed_calibre_database(library, &[1]);
            let config_path = app.path().join("config.json");
            seed_config(&config_path);

            let result = SyncService::sync_library(
                &config_path,
                library,
                library,
                "library-1",
                1_000,
                all_sync_options(),
                &LibraryStorageConfig::Webdav {
                    endpoint: format!("http://{address}"),
                    username: "reader".into(),
                    password: "secret".into(),
                    root: None,
                },
            )
            .await;
            server.abort();
            let report = result.unwrap();
            assert!(report.calibre.error.is_some());
            assert!(report.myreader.error.is_some());
            assert_eq!(report.failure_kind, Some(expected), "{status}: {report:?}");
            assert_eq!(
                report.myreader.failure_kind,
                Some(expected),
                "{status}: {report:?}"
            );

            let coordinator = SyncCoordinator::default();
            let transition = coordinator
                .fail(
                    library,
                    begin_execution(&coordinator),
                    report.failure_kind.unwrap(),
                    "remote failure",
                    2_000,
                    0.5,
                )
                .await
                .unwrap();
            let snapshot = SyncService::schedule_snapshot(library).await.unwrap();
            if expected == SyncFailureKind::Connectivity {
                assert!(transition.retry.is_some());
                assert!(snapshot.next_retry_at.is_some());
                assert_eq!(snapshot.suspended_reason, None);
            } else {
                assert!(transition.retry.is_none());
                assert_eq!(snapshot.next_retry_at, None);
                assert!(snapshot.suspended_reason.is_some());
            }
        }
    }

    #[tokio::test]
    async fn should_persist_retry_when_connectivity_failure_occurs() {
        let directory = tempfile::tempdir().unwrap();
        let coordinator = SyncCoordinator::default();
        let execution = begin_execution(&coordinator);

        let transition = coordinator
            .fail(
                directory.path(),
                execution,
                SyncFailureKind::Connectivity,
                "network unavailable",
                2_000,
                0.5,
            )
            .await
            .unwrap();
        let snapshot = SyncService::schedule_snapshot(directory.path())
            .await
            .unwrap();

        assert_eq!(transition.retry.unwrap().next_retry_at, 3_000);
        assert_eq!(snapshot.next_retry_at, Some(3_000));
        assert_eq!(snapshot.transient_failure_count, 1);
        assert_eq!(snapshot.suspended_reason, None);
    }

    #[tokio::test]
    async fn should_persist_suspension_when_configuration_failure_occurs() {
        let directory = tempfile::tempdir().unwrap();
        let coordinator = SyncCoordinator::default();
        let execution = begin_execution(&coordinator);

        let transition = coordinator
            .fail(
                directory.path(),
                execution,
                SyncFailureKind::Configuration,
                "missing WebDAV URL",
                2_000,
                0.5,
            )
            .await
            .unwrap();
        let snapshot = SyncService::schedule_snapshot(directory.path())
            .await
            .unwrap();

        assert!(transition.retry.is_none());
        assert_eq!(
            snapshot.suspended_reason.as_deref(),
            Some("missing WebDAV URL")
        );
    }

    #[tokio::test]
    async fn should_skip_contextual_pull_when_recent_pull_is_fresh() {
        let directory = tempfile::tempdir().unwrap();
        database::open_db(directory.path().to_str().unwrap())
            .await
            .unwrap();
        let path = database_path(directory.path()).unwrap();
        persistence::mark_schedule_succeeded(&path, Some(1_000)).unwrap();
        let coordinator = SyncCoordinator::default();

        let transition = coordinator
            .request_contextual_pull(directory.path(), "library-1", "app_foregrounded", 2_000)
            .await
            .unwrap();

        assert!(transition.schedules.is_empty());
    }

    #[tokio::test]
    async fn should_recheck_contextual_pull_after_an_independent_sync_finishes() {
        for completed_pull_at in [Some(91_000), None] {
            let directory = tempfile::tempdir().unwrap();
            let context = LibraryContext::open(directory.path()).await.unwrap();
            let coordinator = SyncCoordinator::default();
            let lock = library_sync_lock(directory.path()).unwrap();
            let running_sync = lock.lock().await;
            let mut request = Box::pin(coordinator.request_contextual_pull(
                directory.path(),
                "library-1",
                "safety_sweep",
                1_000,
            ));
            assert!(futures::poll!(&mut request).is_pending());
            tokio::time::pause();
            tokio::time::advance(std::time::Duration::from_secs(90)).await;
            tokio::time::resume();
            if let Some(completed_at) = completed_pull_at {
                persistence::mark_schedule_succeeded(context.path(), Some(completed_at)).unwrap();
            }
            drop(running_sync);

            let transition = request.await.unwrap();
            assert_eq!(
                transition.schedules.is_empty(),
                completed_pull_at.is_some(),
                "only a successful concurrent pull can satisfy the waiting check"
            );
        }
    }

    #[tokio::test]
    async fn should_skip_queued_pull_when_running_sync_outlasts_freshness_window() {
        let sidecar = tempfile::tempdir().unwrap();
        let library = tempfile::tempdir().unwrap();
        let remote = tempfile::tempdir().unwrap();
        seed_calibre_database(library.path(), &[1]);
        LibraryContext::open(sidecar.path()).await.unwrap();
        let operator = transport::build_storage_operator(&LibraryStorageConfig::LocalDirect {
            root: remote.path().to_string_lossy().into_owned(),
        })
        .unwrap();
        let coordinator = SyncCoordinator::default();
        begin_execution(&coordinator);
        let lock = library_sync_lock(sidecar.path()).unwrap();
        let guard = lock.lock().await;
        let started_at = tokio::time::Instant::now();
        let mut sync = Box::pin(SyncService::sync_sidecar_with_operator(
            sidecar.path(),
            library.path(),
            1_000,
            SidecarSyncMode::Full,
            &operator,
            false,
        ));
        assert!(futures::poll!(&mut sync).is_pending());
        tokio::time::pause();
        tokio::time::advance(std::time::Duration::from_secs(90)).await;
        tokio::time::resume();
        let queued = coordinator.request(
            "library-1",
            SidecarSyncMode::Full,
            "safety_sweep",
            SyncTiming::Immediate,
            91_000,
        );
        assert!(
            queued.schedules.is_empty(),
            "the first sync is still running"
        );
        drop(guard);
        sync.await.unwrap();
        let completed_at = 1_000 + u64::try_from(started_at.elapsed().as_millis()).unwrap();
        let pending = coordinator.complete("library-1", completed_at);
        let execution = coordinator
            .begin("library-1", pending.schedules[0].generation)
            .execution
            .unwrap();

        assert!(
            coordinator
                .effective_execution(sidecar.path(), execution, completed_at)
                .await
                .unwrap()
                .is_none(),
            "a completed pull must remain fresh even when the sync took over a minute"
        );
        assert!(coordinator
            .complete("library-1", completed_at)
            .schedules
            .is_empty());
        let later = coordinator
            .request_contextual_pull(
                sidecar.path(),
                "library-1",
                "safety_sweep",
                completed_at + 30_000,
            )
            .await
            .unwrap();
        assert_eq!(
            later.schedules.len(),
            1,
            "future remote checks must still run"
        );
    }

    #[tokio::test]
    async fn should_wake_retry_when_library_reconnects() {
        let directory = tempfile::tempdir().unwrap();
        let coordinator = SyncCoordinator::default();
        let execution = begin_execution(&coordinator);
        coordinator
            .fail(
                directory.path(),
                execution,
                SyncFailureKind::Connectivity,
                "network unavailable",
                2_000,
                1.0,
            )
            .await
            .unwrap();
        coordinator.set_library_online("library-1", false, 2_100);

        let transition = coordinator.set_library_online("library-1", true, 2_200);

        assert_eq!(transition.schedules[0].deadline, 2_200);
    }
}
