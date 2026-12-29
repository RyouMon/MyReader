pub use my_reader_core::models::{
    AppPreferences, BookIdentifier, LocalLibraryRequest, ManagedLocalLibraryRequest,
    RemoteDirectoryEntry, RemoteLibraryRequest, SecurityScopedBookmark,
};

use my_reader_core::models;

use crate::CoreFfiError;

const JS_SAFE_INTEGER_MAX: f64 = 9_007_199_254_740_991.0;

#[derive(Debug, Clone)]
pub struct ReaderLocatorJson(pub String);

uniffi::custom_newtype!(ReaderLocatorJson, String);

#[derive(Debug, Clone)]
pub struct DownloadTaskStatus(pub String);

uniffi::custom_newtype!(DownloadTaskStatus, String);

#[derive(Debug, Clone)]
pub struct FileLocalState(pub String);

uniffi::custom_newtype!(FileLocalState, String);

#[derive(Debug, Clone)]
pub struct SidecarSyncMode(pub String);

uniffi::custom_newtype!(SidecarSyncMode, String);

#[derive(Debug, Clone)]
pub struct LibrarySyncScope(pub String);

uniffi::custom_newtype!(LibrarySyncScope, String);

#[derive(Debug, Clone)]
pub struct SyncTiming(pub String);

uniffi::custom_newtype!(SyncTiming, String);

#[derive(Debug, Clone)]
pub struct SyncFailureKind(pub String);

uniffi::custom_newtype!(SyncFailureKind, String);

my_reader_bindings::mobile_records! {
    "models/catalog.rs";
    direct BookIdentifier;
    output PaginatedBooks;
    output BookEntry;
    output BookDetail;
    output FormatSize;
    output BookSummary;
    output BookFormat;
    output BookContent;
    input ImportBookRequest;
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct ReadingFormat {
    pub book_id: String,
    pub format: String,
}

impl From<(String, String)> for ReadingFormat {
    fn from((book_id, format): (String, String)) -> Self {
        Self { book_id, format }
    }
}

my_reader_bindings::mobile_records! {
    "models/content.rs";
    output FileState with is_locally_available after local_state;
    input FileStateUpdate;
    output DownloadedFile;
    output BookCoverThumbnailCache;
    input BookCoverThumbnailCachePatch;
}

impl From<FileLocalState> for models::FileLocalState {
    fn from(value: FileLocalState) -> Self {
        value.0.into()
    }
}

my_reader_bindings::mobile_records! {
    "models/download.rs";
    output DownloadTask;
    output EnqueuedDownloadTask;
}

impl From<models::DownloadTaskStatus> for DownloadTaskStatus {
    fn from(value: models::DownloadTaskStatus) -> Self {
        Self(value.as_str().to_owned())
    }
}

my_reader_bindings::mobile_records! {
    "models/reading.rs";
    map BTreeMap => ReadingDay;
    output ReadingStatistics;
    output ReadingPosition;
    output ReadingPositionCandidate;
    output ReaderBookmark;
    output ReaderAnnotation;
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct ReadingDay {
    pub day: String,
    pub duration_seconds: f64,
}

impl From<(String, i64)> for ReadingDay {
    fn from((day, duration_seconds): (String, i64)) -> Self {
        Self {
            day,
            duration_seconds: duration_seconds as f64,
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct AppConfig {
    pub schema_version: u32,
    pub device_id: Option<String>,
    pub preferences: AppPreferences,
    pub data_sources: Vec<DataSource>,
    pub libraries: Vec<Library>,
    pub active_library_id: Option<String>,
    pub mobile_json: Option<String>,
}

my_reader_bindings::mobile_variants! {
    "models/app_config.rs";
    both DataSource "data source" {
        account_id, kind, id, name, enabled, root_path, readonly, created_at,
        endpoint, username, has_password, credential_reference, client_id, tenant_id,
        display_name, email, has_refresh_token, root_folder_id, bucket, region,
        virtual_host_style, has_credentials,
    }
}

my_reader_bindings::mobile_records! {
    "models/app_config.rs";
    direct SecurityScopedBookmark;
    map LibraryType => String;
    map LibrarySourceType => String;
    both Library;
}

my_reader_bindings::mobile_records! {
    "models/storage.rs";
    output RemoteFileStat;
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct LibraryResult {
    pub config: AppConfig,
    pub library: Library,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct UpdateBookMetadataRequest {
    pub book_id: f64,
    pub title: String,
    pub authors: Vec<String>,
    #[uniffi(default = None)]
    pub comment: Option<String>,
    #[uniffi(default = None)]
    pub tags: Option<Vec<String>>,
    #[uniffi(default = None)]
    pub series: Option<String>,
    #[uniffi(default = None)]
    pub series_index: Option<f64>,
    #[uniffi(default = None)]
    pub publisher: Option<String>,
    pub recorded_at_ms: f64,
}

my_reader_bindings::mobile_variants! {
    "models/storage.rs";
    input RemoteCredential "credential" {
        kind, password, access_token, access_key_id, secret_access_key, session_token,
    }
}

my_reader_bindings::mobile_records! {
    "models/sync.rs";
    output SyncedReadingPosition;
    output SidecarSyncReport;
    output MyReaderSyncReport;
    output CalibreSyncReport;
    output LibrarySyncReport;
}

my_reader_bindings::mobile_records! {
    "sync/scheduler.rs";
    map SyncMode => SidecarSyncMode;
    both SyncExecution = my_reader_core::api::sync::SyncExecution;
    output ScheduledSync = my_reader_core::api::sync::ScheduledSync;
    output RetrySchedule = my_reader_core::api::sync::RetrySchedule;
    output SchedulerTransition = my_reader_core::api::sync::SchedulerTransition;
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct SyncTaskProgress {
    pub task_id: String,
    pub stage: String,
    pub completed: u32,
    pub total: u32,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct BookUploadTaskProgress {
    pub task_id: String,
    pub book_uuid: String,
    pub completed: f64,
    pub total: f64,
}

impl From<models::FileLocalState> for FileLocalState {
    fn from(value: models::FileLocalState) -> Self {
        Self(value.into())
    }
}

impl From<models::AppConfig> for AppConfig {
    fn from(value: models::AppConfig) -> Self {
        Self {
            schema_version: value.schema_version,
            device_id: value.device_id,
            preferences: value.preferences,
            data_sources: value.data_sources.into_iter().map(Into::into).collect(),
            libraries: value.libraries.into_iter().map(Into::into).collect(),
            active_library_id: value.active_library_id,
            mobile_json: value
                .mobile
                .map(|mobile| serde_json::to_string(&mobile).expect("JSON value is serializable")),
        }
    }
}

impl TryFrom<AppConfig> for models::AppConfig {
    type Error = CoreFfiError;

    fn try_from(value: AppConfig) -> Result<Self, Self::Error> {
        Ok(Self {
            schema_version: value.schema_version,
            device_id: value.device_id,
            preferences: value.preferences,
            data_sources: value
                .data_sources
                .into_iter()
                .map(TryInto::try_into)
                .collect::<Result<_, _>>()?,
            libraries: value
                .libraries
                .into_iter()
                .map(TryInto::try_into)
                .collect::<Result<_, _>>()?,
            active_library_id: value.active_library_id,
            tts: Default::default(),
            llm: Default::default(),
            desktop: None,
            mobile: value
                .mobile_json
                .map(|mobile| {
                    serde_json::from_str(&mobile).map_err(|error| {
                        CoreFfiError::core(format!("INVALID_MOBILE_CONFIG: {error}"))
                    })
                })
                .transpose()?,
            extensions: Default::default(),
        })
    }
}

fn normalize_optional_patch_text(value: Option<String>) -> Option<Option<String>> {
    value.map(|raw| {
        let trimmed = raw.trim();
        (!trimmed.is_empty()).then(|| trimmed.to_owned())
    })
}

impl TryFrom<UpdateBookMetadataRequest> for models::UpdateBookMetadataRequest {
    type Error = CoreFfiError;

    fn try_from(value: UpdateBookMetadataRequest) -> Result<Self, Self::Error> {
        let series = normalize_optional_patch_text(value.series);
        let series_index = match (&series, value.series_index) {
            (Some(None), _) => Some(None),
            (_, Some(index)) if index.is_finite() => Some(Some(index)),
            (Some(Some(_)), None) => Some(None),
            _ => None,
        };
        Ok(Self {
            book_id: required_i64(value.book_id, "bookId")?,
            title: value.title,
            authors: value.authors,
            comment: normalize_optional_patch_text(value.comment),
            tags: value.tags,
            series,
            series_index,
            publisher: normalize_optional_patch_text(value.publisher),
            recorded_at_ms: required_i64(value.recorded_at_ms, "recordedAtMs")?,
        })
    }
}

impl From<models::UnsupportedLibraryType> for CoreFfiError {
    fn from(error: models::UnsupportedLibraryType) -> Self {
        Self::core(error.to_string())
    }
}

pub(crate) fn parse_library_type(value: &str) -> Result<models::LibraryType, CoreFfiError> {
    Ok(value.to_owned().try_into()?)
}

impl TryFrom<LibrarySyncScope> for models::LibrarySyncScope {
    type Error = CoreFfiError;

    fn try_from(value: LibrarySyncScope) -> Result<Self, Self::Error> {
        match value.0.as_str() {
            "all" => Ok(Self::All),
            "calibre" => Ok(Self::Calibre),
            "myreader" => Ok(Self::Myreader),
            scope => Err(CoreFfiError::sync(format!(
                "Unsupported library sync scope: {scope}"
            ))),
        }
    }
}

impl From<models::SyncFailureKind> for SyncFailureKind {
    fn from(value: models::SyncFailureKind) -> Self {
        Self(
            match value {
                models::SyncFailureKind::Connectivity => "connectivity",
                models::SyncFailureKind::Configuration => "configuration",
                models::SyncFailureKind::Credential => "credential",
                models::SyncFailureKind::DataIntegrity => "data_integrity",
                models::SyncFailureKind::Unexpected => "unexpected",
            }
            .to_owned(),
        )
    }
}

impl From<models::SidecarSyncMode> for SidecarSyncMode {
    fn from(value: models::SidecarSyncMode) -> Self {
        Self(
            match value {
                models::SidecarSyncMode::PushOnly => "push_only",
                models::SidecarSyncMode::Full => "full",
            }
            .to_owned(),
        )
    }
}

impl TryFrom<SidecarSyncMode> for models::SidecarSyncMode {
    type Error = CoreFfiError;

    fn try_from(value: SidecarSyncMode) -> Result<Self, Self::Error> {
        match value.0.as_str() {
            "push_only" => Ok(Self::PushOnly),
            "full" => Ok(Self::Full),
            mode => Err(CoreFfiError::sync(format!(
                "Unsupported sidecar sync mode: {mode}"
            ))),
        }
    }
}

impl TryFrom<SyncTiming> for my_reader_core::api::sync::SyncTiming {
    type Error = CoreFfiError;

    fn try_from(value: SyncTiming) -> Result<Self, Self::Error> {
        match value.0.as_str() {
            "debounced" => Ok(Self::Debounced),
            "immediate" => Ok(Self::Immediate),
            timing => Err(CoreFfiError::sync(format!(
                "Unsupported sync timing: {timing}"
            ))),
        }
    }
}

impl TryFrom<SyncFailureKind> for models::SyncFailureKind {
    type Error = CoreFfiError;

    fn try_from(value: SyncFailureKind) -> Result<Self, Self::Error> {
        match value.0.as_str() {
            "connectivity" => Ok(Self::Connectivity),
            "configuration" => Ok(Self::Configuration),
            "credential" => Ok(Self::Credential),
            "data_integrity" => Ok(Self::DataIntegrity),
            "unexpected" => Ok(Self::Unexpected),
            kind => Err(CoreFfiError::sync(format!(
                "Unsupported sync failure kind: {kind}"
            ))),
        }
    }
}

pub fn required_i64(value: f64, field: &str) -> Result<i64, CoreFfiError> {
    if value.is_finite()
        && value.fract() == 0.0
        && (-JS_SAFE_INTEGER_MAX..=JS_SAFE_INTEGER_MAX).contains(&value)
    {
        Ok(value as i64)
    } else {
        Err(CoreFfiError::core(format!(
            "{field} must be a safe integer number"
        )))
    }
}

pub fn required_u64(value: f64, field: &str) -> Result<u64, CoreFfiError> {
    if value.is_finite() && value.fract() == 0.0 && (0.0..=JS_SAFE_INTEGER_MAX).contains(&value) {
        Ok(value as u64)
    } else {
        Err(CoreFfiError::core(format!(
            "{field} must be a non-negative safe integer number"
        )))
    }
}

pub fn required_usize(value: f64, field: &str) -> Result<usize, CoreFfiError> {
    let value = required_u64(value, field)?;
    usize::try_from(value)
        .map_err(|_| CoreFfiError::core(format!("{field} is outside the supported range")))
}

pub fn required_string(value: Option<String>, field: &str) -> Result<String, CoreFfiError> {
    value.ok_or_else(|| CoreFfiError::core(format!("{field} is required")))
}

#[cfg(test)]
mod tests {
    use super::{parse_library_type, required_i64, required_u64, JS_SAFE_INTEGER_MAX};
    use crate::CoreFfiError;

    #[test]
    fn file_states_keep_the_native_string_contract() {
        for wire in [
            "present",
            "local_only",
            "dirty_push",
            "remote_only",
            "downloading",
            "source_missing",
            "remote_delete_pending",
            "future_state",
        ] {
            let update = super::FileStateUpdate {
                local_state: super::FileLocalState(wire.into()),
                local_sha256: None,
                local_size: Some(42.0),
                local_mtime: Some(1234.0),
            };
            let core: my_reader_core::models::FileStateUpdate = update.try_into().unwrap();
            let core = my_reader_core::models::FileState {
                id: "file".into(),
                path: "Book.epub".into(),
                local_state: core.local_state,
                local_sha256: core.local_sha256,
                local_size: core.local_size,
                local_mtime: core.local_mtime,
                updated_at: 1.25,
            };
            let native = super::FileState::from(core);
            assert_eq!(native.local_state.0, wire);
            assert_eq!(
                native.is_locally_available,
                matches!(wire, "present" | "local_only" | "dirty_push")
            );
            assert_eq!(native.local_size, Some(42.0));
            assert_eq!(native.local_mtime, Some(1234.0));
        }
    }

    #[test]
    fn library_sources_keep_the_native_string_contract() {
        for wire in [
            Some("local"),
            Some("webdav"),
            Some("onedrive"),
            Some("future_backend"),
            None,
        ] {
            let core: my_reader_core::models::Library = serde_json::from_value(serde_json::json!({
                "id": "library", "name": "Library", "path": "/library", "sourceType": wire
            }))
            .unwrap();
            let native = super::Library::from(core.clone());
            assert_eq!(native.source_type.as_deref(), wire);
            assert_eq!(
                my_reader_core::models::Library::try_from(native).unwrap(),
                core
            );
        }
    }

    #[test]
    fn should_accept_boundary_when_number_is_a_javascript_safe_integer() {
        assert_eq!(
            required_i64(JS_SAFE_INTEGER_MAX, "value").expect("safe integer"),
            9_007_199_254_740_991
        );
        assert_eq!(
            required_u64(JS_SAFE_INTEGER_MAX, "value").expect("safe integer"),
            9_007_199_254_740_991
        );
    }

    #[test]
    fn should_reject_fraction_when_number_is_not_an_integer() {
        let error = required_i64(1.5, "bookId").expect_err("fraction must fail");

        assert!(matches!(
            error,
            CoreFfiError::Core(message) if message == "bookId must be a safe integer number"
        ));
    }

    #[test]
    fn should_reject_value_when_number_exceeds_javascript_safe_integer_range() {
        let error =
            required_u64(JS_SAFE_INTEGER_MAX + 1.0, "nowMs").expect_err("unsafe integer must fail");

        assert!(matches!(
            error,
            CoreFfiError::Core(message)
                if message == "nowMs must be a non-negative safe integer number"
        ));
    }

    #[test]
    fn should_preserve_supported_library_types_and_reject_unknown_values() {
        assert_eq!(
            parse_library_type("calibre").unwrap(),
            my_reader_core::models::LibraryType::Calibre
        );
        assert_eq!(
            parse_library_type("myreader").unwrap(),
            my_reader_core::models::LibraryType::MyReader
        );
        assert!(matches!(
            parse_library_type("other").unwrap_err(),
            CoreFfiError::Core(message) if message == "Unsupported library type: other"
        ));
    }
}
