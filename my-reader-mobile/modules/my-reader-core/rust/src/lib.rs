//! Mobile FFI aggregation root for MyReader Core.

mod app_update;
mod book_transfer;
mod catalog;
mod catalog_navigation;
mod config;
mod content;
mod data_source;
mod download;
mod library;
mod llm;
mod narration;
mod publication;
mod reading;
mod storage;
mod sync;
mod task_registry;
mod tts;
mod types;

mod shared {
    use my_reader_core::models::*;

    my_reader_bindings::shared_api!(mobile ordinary);
}

#[cfg(test)]
mod cloud_tests;

#[derive(Debug, thiserror::Error, uniffi::Error)]
#[uniffi(flat_error)]
pub enum CoreFfiError {
    #[error("CORE_ERROR: {0}")]
    Core(String),

    #[error("SYNC_ERROR: {0}")]
    Sync(String),

    #[error("DATA_INTEGRITY_ERROR: {0}")]
    DataIntegrity(String),

    #[error("IO_ERROR: {0}")]
    Io(String),

    #[error("DATABASE_ERROR: {0}")]
    Database(String),

    #[error("CONFIG_ERROR: {0}")]
    Config(String),

    #[error("NOT_FOUND: {0}")]
    NotFound(String),

    #[error("SERIALIZE_ERROR: {0}")]
    Serialize(String),

    #[error("STORAGE_ERROR: {0}")]
    Storage(String),

    #[error("TTS_ERROR: {0}")]
    Tts(String),

    #[error("CREDENTIAL_ERROR: {0}")]
    Credential(String),

    #[error("REQUEST_ERROR: {0}")]
    Request(String),

    #[error("{0}")]
    LibraryAlreadyExists(String),

    #[error("{0}")]
    LibraryNotFound(String),

    #[error("{0}")]
    NoActiveLibrary(String),

    #[error("{0}")]
    MetadataDbNotFound(String),

    #[error("{0}")]
    LibraryMarkerNotFound(String),

    #[error("{0}")]
    LibraryContainsMetadataDb(String),

    #[error("{0}")]
    LibraryRootNotEmpty(String),

    #[error("{0}")]
    LibraryFolderAlreadyExists(String),

    #[error("{0}")]
    DataSourceInUse(String),
}

impl From<my_reader_core::CoreError> for CoreFfiError {
    fn from(error: my_reader_core::CoreError) -> Self {
        Self::from_core(error)
    }
}

impl From<std::convert::Infallible> for CoreFfiError {
    fn from(never: std::convert::Infallible) -> Self {
        match never {}
    }
}

impl CoreFfiError {
    pub(crate) fn core(message: impl Into<String>) -> Self {
        Self::Core(message.into())
    }

    pub(crate) fn sync(message: impl Into<String>) -> Self {
        Self::Sync(message.into())
    }

    pub(crate) fn from_core(error: my_reader_core::CoreError) -> Self {
        use my_reader_core::{api::sync::SyncService, models::SyncFailureKind, CoreError};

        match error {
            error @ CoreError::LibraryAlreadyExists => {
                Self::LibraryAlreadyExists(error.to_string())
            }
            error @ CoreError::LibraryNotFound(_) => Self::LibraryNotFound(error.to_string()),
            error @ CoreError::NoActiveLibrary => Self::NoActiveLibrary(error.to_string()),
            error @ CoreError::MetadataDbNotFound(_) => Self::MetadataDbNotFound(error.to_string()),
            error @ CoreError::LibraryMarkerNotFound(_) => {
                Self::LibraryMarkerNotFound(error.to_string())
            }
            error @ CoreError::LibraryContainsMetadataDb => {
                Self::LibraryContainsMetadataDb(error.to_string())
            }
            error @ CoreError::LibraryRootNotEmpty => Self::LibraryRootNotEmpty(error.to_string()),
            error @ CoreError::LibraryFolderAlreadyExists => {
                Self::LibraryFolderAlreadyExists(error.to_string())
            }
            error @ CoreError::DataSourceInUse(_) => Self::DataSourceInUse(error.to_string()),
            CoreError::Io(error) => Self::Io(error.to_string()),
            CoreError::Database(message) => Self::Database(message),
            CoreError::Config(message) => Self::Config(message),
            CoreError::NotFound(message) => Self::NotFound(message),
            CoreError::Serialize(message) => Self::Serialize(message),
            CoreError::Storage(message) => Self::Storage(message),
            CoreError::Sync(message) => Self::Sync(message),
            CoreError::Tts { kind, message } => {
                use my_reader_core::TtsErrorKind;
                match kind {
                    TtsErrorKind::Unauthorized => {
                        Self::Credential(format!("TTS_ERROR: {kind}:{message}"))
                    }
                    TtsErrorKind::Network
                    | TtsErrorKind::Timeout
                    | TtsErrorKind::Unavailable
                    | TtsErrorKind::RateLimited => {
                        Self::Request(format!("TTS_ERROR: {kind}:{message}"))
                    }
                    _ => Self::Tts(format!("{kind}:{message}")),
                }
            }
            CoreError::DataIntegrity(message) => Self::DataIntegrity(message),
            error @ (CoreError::StorageBackend(_) | CoreError::Request(_)) => {
                match SyncService::failure_kind(&error) {
                    SyncFailureKind::Connectivity => Self::Request(error.to_string()),
                    SyncFailureKind::Configuration => Self::Config(error.to_string()),
                    SyncFailureKind::Credential => Self::Credential(error.to_string()),
                    SyncFailureKind::DataIntegrity => Self::DataIntegrity(error.to_string()),
                    SyncFailureKind::Unexpected => Self::Sync(error.to_string()),
                }
            }
        }
    }
}

uniffi::setup_scaffolding!();
my_reader_core::uniffi_reexport_scaffolding!();

#[cfg(test)]
mod tests {
    use super::CoreFfiError;
    use my_reader_core::CoreError;

    #[test]
    fn should_preserve_data_integrity_variant_when_core_error_crosses_ffi() {
        let error = CoreFfiError::from_core(my_reader_core::CoreError::DataIntegrity(
            "missing change abc".to_owned(),
        ));

        assert!(matches!(
            error,
            CoreFfiError::DataIntegrity(message) if message == "missing change abc"
        ));
    }

    #[test]
    fn should_preserve_core_categories_without_parsing_diagnostics() {
        let diagnostic = "network credential 503 diagnostic";
        assert!(matches!(
            CoreFfiError::from_core(CoreError::Io(std::io::Error::other(diagnostic))),
            CoreFfiError::Io(message) if message == diagnostic
        ));
        assert!(matches!(
            CoreFfiError::from_core(CoreError::Database(diagnostic.into())),
            CoreFfiError::Database(message) if message == diagnostic
        ));
        assert!(matches!(
            CoreFfiError::from_core(CoreError::Config(diagnostic.into())),
            CoreFfiError::Config(message) if message == diagnostic
        ));
        assert!(matches!(
            CoreFfiError::from_core(CoreError::NotFound(diagnostic.into())),
            CoreFfiError::NotFound(message) if message == diagnostic
        ));
        assert!(matches!(
            CoreFfiError::from_core(CoreError::Serialize(diagnostic.into())),
            CoreFfiError::Serialize(message) if message == diagnostic
        ));
        assert!(matches!(
            CoreFfiError::from_core(CoreError::Storage(diagnostic.into())),
            CoreFfiError::Storage(message) if message == diagnostic
        ));
        assert!(matches!(
            CoreFfiError::from_core(CoreError::Sync(diagnostic.into())),
            CoreFfiError::Sync(message) if message == diagnostic
        ));
        assert!(matches!(
            CoreFfiError::from_core(CoreError::Tts { kind: my_reader_core::TtsErrorKind::Cache, message: diagnostic.into() }),
            CoreFfiError::Tts(message) if message.contains(diagnostic)
        ));
    }

    #[test]
    fn should_preserve_storage_recovery_categories_across_ffi() {
        use opendal::{Error, ErrorKind};

        let diagnostic = "network credential 503 diagnostic";
        let error = CoreError::from(Error::new(ErrorKind::Unexpected, diagnostic).set_temporary());
        assert!(matches!(
            CoreFfiError::from_core(error),
            CoreFfiError::Request(message) if message.contains(diagnostic)
        ));
        let error = CoreError::from(Error::new(ErrorKind::Unexpected, diagnostic).set_persistent());
        assert!(matches!(
            CoreFfiError::from_core(error),
            CoreFfiError::Request(_)
        ));
        let error = CoreError::from(Error::new(ErrorKind::PermissionDenied, diagnostic));
        assert!(matches!(
            CoreFfiError::from_core(error),
            CoreFfiError::Credential(_)
        ));
        let error = CoreError::from(Error::new(ErrorKind::ConfigInvalid, diagnostic));
        assert!(matches!(
            CoreFfiError::from_core(error),
            CoreFfiError::Config(_)
        ));
        let error = CoreError::from(Error::new(ErrorKind::Unexpected, diagnostic));
        assert!(matches!(
            CoreFfiError::from_core(error),
            CoreFfiError::Sync(_)
        ));
    }

    #[test]
    fn should_preserve_tts_recovery_categories_across_ffi() {
        use my_reader_core::TtsErrorKind;

        let convert = |kind| {
            CoreFfiError::from_core(CoreError::Tts {
                kind,
                message: "credential network 503 diagnostic".into(),
            })
        };
        assert!(matches!(
            convert(TtsErrorKind::Unauthorized),
            CoreFfiError::Credential(_)
        ));
        for kind in [
            TtsErrorKind::Timeout,
            TtsErrorKind::RateLimited,
            TtsErrorKind::Network,
            TtsErrorKind::Unavailable,
        ] {
            assert!(matches!(convert(kind), CoreFfiError::Request(_)));
        }
        for kind in [
            TtsErrorKind::Configuration,
            TtsErrorKind::InvalidRequest,
            TtsErrorKind::PayloadTooLarge,
            TtsErrorKind::Unsupported,
            TtsErrorKind::InvalidAudio,
            TtsErrorKind::InvalidResponse,
            TtsErrorKind::Cache,
        ] {
            let error = convert(kind);
            assert!(matches!(&error, CoreFfiError::Tts(_)));
            assert_eq!(
                error.to_string(),
                format!("TTS_ERROR: {kind}:credential network 503 diagnostic")
            );
        }
    }
}
