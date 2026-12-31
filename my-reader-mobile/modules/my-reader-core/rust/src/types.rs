pub use my_reader_core::models::{
    AppPreferences, BookIdentifier, FileLocalState, LibrarySourceType, LocalLibraryRequest,
    ManagedLocalLibraryRequest, RemoteDirectoryEntry, RemoteLibraryRequest, SecurityScopedBookmark,
};

use my_reader_core::models;

use crate::CoreFfiError;

const JS_SAFE_INTEGER_MAX: f64 = 9_007_199_254_740_991.0;

pub(crate) fn js_integer(value: i128, field: &str) -> Result<f64, CoreFfiError> {
    if value.unsigned_abs() > JS_SAFE_INTEGER_MAX as u128 {
        return Err(CoreFfiError::core(format!(
            "{field} exceeds the JavaScript safe integer range"
        )));
    }
    Ok(value as f64)
}

#[derive(Debug, Clone)]
pub struct ReaderLocatorJson(pub String);

uniffi::custom_newtype!(ReaderLocatorJson, String);

// Keep validation in the method body so unknown input returns CoreFfiError::Sync.
macro_rules! sync_string_enums {
    ($($name:ident => $core:path, $label:literal;)+) => {
        $(
            #[derive(Debug, Clone)]
            pub struct $name(pub String);
            uniffi::custom_newtype!($name, String);

            impl TryFrom<$name> for $core {
                type Error = CoreFfiError;

                fn try_from(value: $name) -> Result<Self, Self::Error> {
                    serde_json::from_value(value.0.clone().into()).map_err(|_| {
                        CoreFfiError::sync(format!("Unsupported {}: {}", $label, value.0))
                    })
                }
            }

            impl From<$core> for $name {
                fn from(value: $core) -> Self {
                    let Ok(serde_json::Value::String(tag)) = serde_json::to_value(value)
                    else { unreachable!("expected a string enum") };
                    Self(tag)
                }
            }
        )+

        #[cfg(test)]
        fn sync_enum_variants() -> Vec<(&'static str, Vec<String>)> {
            use strum::VariantArray;
            vec![$((stringify!($name), <$core>::VARIANTS.iter().map(|&variant| {
                let wire = $name::from(variant);
                assert_eq!(<$core>::try_from(wire.clone()).unwrap(), variant);
                wire.0
            }).collect())),+]
        }
    };
}

sync_string_enums! {
    SidecarSyncMode => models::SidecarSyncMode, "sidecar sync mode";
    LibrarySyncScope => models::LibrarySyncScope, "library sync scope";
    SyncFailureKind => models::SyncFailureKind, "sync failure kind";
    SyncTiming => my_reader_core::api::sync::SyncTiming, "sync timing";
}

my_reader_bindings::mobile_records! {
    "models/catalog.rs";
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

impl TryFrom<(String, i64)> for ReadingDay {
    type Error = CoreFfiError;
    fn try_from((day, duration_seconds): (String, i64)) -> Result<Self, Self::Error> {
        Ok(Self {
            day,
            duration_seconds: js_integer(duration_seconds.into(), "durationSeconds")?,
        })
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
    map LibraryType => String;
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

impl TryFrom<models::AppConfig> for AppConfig {
    type Error = CoreFfiError;
    fn try_from(value: models::AppConfig) -> Result<Self, Self::Error> {
        Ok(Self {
            schema_version: value.schema_version,
            device_id: value.device_id,
            preferences: value.preferences,
            data_sources: value.data_sources.into_iter().map(Into::into).collect(),
            libraries: value
                .libraries
                .into_iter()
                .map(TryInto::try_into)
                .collect::<Result<_, _>>()?,
            active_library_id: value.active_library_id,
            mobile_json: value
                .mobile
                .map(|mobile| serde_json::to_string(&mobile).expect("JSON value is serializable")),
        })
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

    const FFI_TOML: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/uniffi.toml");
    const CORE_TOML: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../../my-reader-core/uniffi.toml"
    );
    const ENUM_MARKER: &str =
        "# String enums generated from Core. Run pnpm core:generate-bindings.";

    // Exercise the actual UniFFI String converter in both directions.
    fn native_tag<T>(value: T) -> String
    where
        T: uniffi::FfiConverter<crate::UniFfiTag, FfiType = uniffi::RustBuffer>
            + serde::Serialize
            + Clone
            + Eq
            + std::fmt::Debug,
    {
        let raw = T::lower(value.clone());
        let tag = <String as uniffi::Lift<crate::UniFfiTag>>::try_lift(raw).unwrap();
        assert_eq!(serde_json::to_value(&value).unwrap(), tag);
        let raw = <String as uniffi::Lower<crate::UniFfiTag>>::lower(tag.clone());
        assert_eq!(T::try_lift(raw).unwrap(), value);
        tag
    }

    fn generated_toml(header: &str, enums: Vec<(&str, Vec<String>)>) -> String {
        use std::fmt::Write;
        let mut config = format!("{header}{ENUM_MARKER}\n");
        for (name, tags) in enums {
            let union = tags
                .iter()
                .map(|tag| {
                    // Single-quoted TOML contains TypeScript string literals.
                    serde_json::to_string(tag).unwrap().replace('\'', r"\u0027")
                })
                .collect::<Vec<_>>()
                .join(" | ");
            writeln!(config, "\n[bindings.typescript.customTypes.{name}]").unwrap();
            writeln!(config, "typeName = '{union}'").unwrap();
            writeln!(config, "lift = '{{}} as {union}'").unwrap();
            writeln!(config, "lower = \"{{}}\"").unwrap();
        }
        config
    }

    fn generated_configs() -> [(&'static str, String); 2] {
        use my_reader_core::models::{DownloadTaskStatus, FileLocalState};
        use strum::{IntoEnumIterator, VariantArray};

        let current = std::fs::read_to_string(FFI_TOML)
            .unwrap()
            .replace("\r\n", "\n");
        let (header, _) = current
            .split_once(ENUM_MARKER)
            .expect("missing string enum marker in uniffi.toml");
        let downloads = DownloadTaskStatus::VARIANTS
            .iter()
            .copied()
            .map(native_tag)
            .collect();
        let states = FileLocalState::iter().map(native_tag).collect();
        let native = vec![
            ("DownloadTaskStatus", downloads),
            ("FileLocalState", states),
        ];
        [
            (CORE_TOML, generated_toml("", native)),
            (
                FFI_TOML,
                generated_toml(header, super::sync_enum_variants()),
            ),
        ]
    }

    #[test]
    fn string_enums_match_core() {
        for (path, generated) in generated_configs() {
            let current = std::fs::read_to_string(path).unwrap().replace("\r\n", "\n");
            assert_eq!(
                current, generated,
                "Stale {path}. Run pnpm core:generate-bindings."
            );
        }
    }

    #[test]
    fn native_file_states_preserve_unknown_tags() {
        let value = my_reader_core::models::FileLocalState::Unknown("future".into());
        assert_eq!(native_tag(value), "future");
    }

    #[test]
    #[ignore = "explicitly regenerate UniFFI TypeScript custom types"]
    fn export_string_enums() {
        for (path, generated) in generated_configs() {
            if std::fs::read_to_string(path).ok().as_ref() != Some(&generated) {
                std::fs::write(path, generated).unwrap();
            }
        }
    }

    #[test]
    fn closed_sync_enums_preserve_invalid_input_errors() {
        for (error, label) in [
            (
                super::models::LibrarySyncScope::try_from(super::LibrarySyncScope("future".into()))
                    .unwrap_err(),
                "library sync scope",
            ),
            (
                super::models::SidecarSyncMode::try_from(super::SidecarSyncMode("future".into()))
                    .unwrap_err(),
                "sidecar sync mode",
            ),
            (
                super::models::SyncFailureKind::try_from(super::SyncFailureKind("future".into()))
                    .unwrap_err(),
                "sync failure kind",
            ),
            (
                my_reader_core::api::sync::SyncTiming::try_from(super::SyncTiming("future".into()))
                    .unwrap_err(),
                "sync timing",
            ),
        ] {
            assert!(
                matches!(error, CoreFfiError::Sync(message) if message == format!("Unsupported {label}: future"))
            );
        }
    }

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
                local_state: wire.into(),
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
            let native = super::FileState::try_from(core).unwrap();
            assert_eq!(native.local_state.as_str(), wire);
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
            let native = super::Library::try_from(core.clone()).unwrap();
            assert_eq!(native.source_type.clone().map(native_tag).as_deref(), wire);
            assert_eq!(
                my_reader_core::models::Library::try_from(native).unwrap(),
                core
            );
        }
    }

    #[tokio::test]
    async fn catalog_identifiers_must_round_trip_through_js_number() {
        let root = tempfile::tempdir().unwrap();
        let db = rusqlite::Connection::open(root.path().join("metadata.db")).unwrap();
        db.execute_batch(
            "CREATE TABLE books(id INTEGER PRIMARY KEY, title TEXT, path TEXT);
             CREATE TABLE data(book INTEGER, format TEXT, name TEXT, uncompressed_size INTEGER);
             INSERT INTO books VALUES (1, 'Safe', 'Books/Safe');",
        )
        .unwrap();
        let summaries =
            || crate::catalog::catalog_list_book_summaries(root.path().display().to_string());
        let max = JS_SAFE_INTEGER_MAX as i64;
        for id in [max, -max, max + 1, -max - 1, max + 2, i64::MIN, i64::MAX] {
            db.execute("INSERT INTO books VALUES (?1, 'Test', 'Books/Test')", [id])
                .unwrap();
            let result = summaries().await;
            if id == max || id == -max {
                assert!(result.unwrap().iter().any(|book| book.id as i64 == id));
            } else {
                assert!(matches!(result, Err(CoreFfiError::Core(message))
                    if message.contains("id") && message.contains("safe integer")));
            }
            db.execute("DELETE FROM books WHERE id = ?1", [id]).unwrap();
        }
    }

    #[test]
    fn nested_integer_overflows_reject_entire_records() {
        let stats = super::models::ReadingStatistics {
            days: [("day".into(), i64::MAX)].into(),
            total_duration_seconds: 0,
            longest_streak_days: 0,
            completed_books: 0,
        };
        assert!(matches!(super::ReadingStatistics::try_from(stats),
            Err(CoreFfiError::Core(message)) if message.contains("durationSeconds")));
        let mut config = super::models::AppConfig::empty();
        config.libraries.push(
            serde_json::from_value(serde_json::json!({
                "id": "library", "name": "Library", "path": "/library", "bookCount": u64::MAX
            }))
            .unwrap(),
        );
        assert!(matches!(super::AppConfig::try_from(config),
            Err(CoreFfiError::Core(message)) if message.contains("bookCount")));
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
