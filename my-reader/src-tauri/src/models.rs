use serde::{Deserialize, Serialize};
use specta::Type;

use crate::reader_ui_prefs::ReaderUiPreferences;

pub use my_reader_core::models::LibraryType;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryConfig {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub library_type: LibraryType,
    #[serde(default)]
    pub source_type: Option<String>,
    #[serde(default)]
    pub data_source_id: Option<String>,
    #[serde(default)]
    pub source_path: Option<String>,
}

impl LibraryConfig {
    pub fn is_local(&self) -> bool {
        self.source_type.as_deref() == Some("local")
    }

    pub fn is_remote(&self) -> bool {
        my_reader_core::models::is_remote_library_source_type(self.source_type.as_deref())
    }

    pub fn is_myreader(&self) -> bool {
        self.library_type == LibraryType::MyReader
    }
}

impl From<&LibraryConfig> for my_reader_core::models::Library {
    fn from(value: &LibraryConfig) -> Self {
        Self {
            id: value.id.clone(),
            name: value.name.clone(),
            path: value.path.clone(),
            library_type: value.library_type,
            book_count: 0,
            metadata_uri: None,
            added_at: None,
            data_source_id: value.data_source_id.clone(),
            source_type: value.source_type.clone().map(Into::into),
            source_path: value.source_path.clone(),
            metadata_etag: None,
            security_scoped_bookmark: None,
        }
    }
}

impl From<&my_reader_core::models::Library> for LibraryConfig {
    fn from(value: &my_reader_core::models::Library) -> Self {
        Self {
            id: value.id.clone(),
            name: value.name.clone(),
            path: value.path.clone(),
            library_type: value.library_type,
            source_type: value.source_type.clone().map(Into::into),
            data_source_id: value.data_source_id.clone(),
            source_path: value.source_path.clone(),
        }
    }
}

/// Data source configuration; persisted locally to describe connectable data locations (local directories, WebDAV, etc.).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DataSourceConfig {
    pub id: String,
    pub name: String,
    #[serde(default = "default_data_source_enabled")]
    pub enabled: bool,
    #[serde(flatten)]
    pub detail: DataSourceDetail,
}

// Only the persisted model contains a credential account. The command DTO
// replaces it with the provider's availability flag at the same position.
macro_rules! data_source_details {
    ($($variant:ident {
        $($key:ident: $ty:ty,)*
        @credential_account => $flag:ident,
        $($optional:ident: $optional_ty:ty,)*
    })+) => {
        #[derive(Debug, Clone, Serialize, Deserialize, Type)]
        #[serde(tag = "kind", rename_all = "camelCase")]
        pub enum DataSourceDetail {
            Local { root_path: String },
            $($variant {
                $($key: $ty,)*
                #[serde(default)]
                credential_account: Option<String>,
                $(#[serde(default)] $optional: $optional_ty,)*
            },)+
        }

        #[derive(Debug, Clone, Serialize, Type)]
        #[serde(tag = "kind", rename_all = "camelCase")]
        pub enum DataSourceDetailDto {
            Local { root_path: String },
            $($variant {
                $($key: $ty,)*
                $flag: bool,
                $($optional: $optional_ty,)*
            },)+
        }

        impl From<&DataSourceDetail> for DataSourceDetailDto {
            fn from(detail: &DataSourceDetail) -> Self {
                match detail {
                    DataSourceDetail::Local { root_path } => Self::Local { root_path: root_path.clone() },
                    $(DataSourceDetail::$variant { $($key,)* credential_account, $($optional,)* } =>
                        Self::$variant {
                            $($key: $key.clone(),)*
                            $flag: has_credential(credential_account.as_deref()),
                            $($optional: Clone::clone($optional),)*
                        },)+
                }
            }
        }
    };
}

data_source_details! {
    Webdav {
        endpoint: String,
        username: String,
        @credential_account => has_password,
        root_path: Option<String>,
    }
    Onedrive {
        client_id: String,
        tenant_id: String,
        @credential_account => has_refresh_token,
        root_path: Option<String>,
        user_name: Option<String>,
        user_email: Option<String>,
    }
    Gdrive {
        account_id: Option<String>,
        client_id: String,
        @credential_account => has_refresh_token,
        root_path: Option<String>,
        root_folder_id: Option<String>,
        user_name: Option<String>,
        user_email: Option<String>,
    }
    Dropbox {
        account_id: Option<String>,
        client_id: String,
        @credential_account => has_refresh_token,
        root_path: Option<String>,
        user_name: Option<String>,
        user_email: Option<String>,
    }
    S3 {
        endpoint: String,
        bucket: String,
        region: String,
        @credential_account => has_credentials,
        root_path: Option<String>,
        virtual_host_style: bool,
    }
}

fn has_credential(account: Option<&str>) -> bool {
    account.is_some_and(|value| !value.trim().is_empty())
}

impl From<&DataSourceConfig> for my_reader_core::models::DataSource {
    fn from(value: &DataSourceConfig) -> Self {
        match &value.detail {
            DataSourceDetail::Local { root_path } => Self::Local {
                id: value.id.clone(),
                name: value.name.clone(),
                enabled: value.enabled,
                root_path: root_path.clone(),
                readonly: None,
                created_at: None,
            },
            DataSourceDetail::Webdav {
                endpoint,
                username,
                credential_account,
                root_path,
            } => Self::Webdav {
                id: value.id.clone(),
                name: value.name.clone(),
                enabled: value.enabled,
                endpoint: endpoint.clone(),
                username: username.clone(),
                root_path: root_path.clone(),
                has_password: has_credential(credential_account.as_deref()),
                credential_reference: credential_account.clone(),
                readonly: None,
                created_at: None,
            },
            DataSourceDetail::Onedrive {
                client_id,
                tenant_id,
                credential_account,
                root_path,
                user_name,
                user_email,
            } => Self::Onedrive {
                id: value.id.clone(),
                name: value.name.clone(),
                enabled: value.enabled,
                client_id: client_id.clone(),
                tenant_id: Some(tenant_id.clone()),
                display_name: user_name.clone(),
                email: user_email.clone(),
                root_path: root_path.clone(),
                has_refresh_token: has_credential(credential_account.as_deref()),
                credential_reference: credential_account.clone(),
                readonly: None,
                created_at: None,
            },
            DataSourceDetail::Gdrive {
                account_id,
                client_id,
                credential_account,
                root_path,
                root_folder_id,
                user_name,
                user_email,
            } => Self::Gdrive {
                id: value.id.clone(),
                name: value.name.clone(),
                enabled: value.enabled,
                client_id: client_id.clone(),
                account_id: account_id.clone(),
                display_name: user_name.clone(),
                email: user_email.clone(),
                root_path: root_path.clone(),
                has_refresh_token: has_credential(credential_account.as_deref()),
                root_folder_id: root_folder_id.clone(),
                credential_reference: credential_account.clone(),
                readonly: None,
                created_at: None,
            },
            DataSourceDetail::Dropbox {
                account_id,
                client_id,
                credential_account,
                root_path,
                user_name,
                user_email,
            } => Self::Dropbox {
                id: value.id.clone(),
                name: value.name.clone(),
                enabled: value.enabled,
                client_id: client_id.clone(),
                account_id: account_id.clone(),
                display_name: user_name.clone(),
                email: user_email.clone(),
                root_path: root_path.clone(),
                has_refresh_token: has_credential(credential_account.as_deref()),
                credential_reference: credential_account.clone(),
                readonly: None,
                created_at: None,
            },
            DataSourceDetail::S3 {
                endpoint,
                bucket,
                region,
                credential_account,
                root_path,
                virtual_host_style,
            } => Self::S3 {
                id: value.id.clone(),
                name: value.name.clone(),
                enabled: value.enabled,
                endpoint: endpoint.clone(),
                bucket: bucket.clone(),
                region: region.clone(),
                root_path: root_path.clone(),
                virtual_host_style: *virtual_host_style,
                has_credentials: has_credential(credential_account.as_deref()),
                credential_reference: credential_account.clone(),
                readonly: None,
                created_at: None,
            },
        }
    }
}

impl From<&my_reader_core::models::DataSource> for DataSourceConfig {
    fn from(value: &my_reader_core::models::DataSource) -> Self {
        match value {
            my_reader_core::models::DataSource::Local {
                id,
                name,
                enabled,
                root_path,
                ..
            } => Self {
                id: id.clone(),
                name: name.clone(),
                enabled: *enabled,
                detail: DataSourceDetail::Local {
                    root_path: root_path.clone(),
                },
            },
            my_reader_core::models::DataSource::Webdav {
                id,
                name,
                enabled,
                endpoint,
                username,
                root_path,
                credential_reference,
                ..
            } => Self {
                id: id.clone(),
                name: name.clone(),
                enabled: *enabled,
                detail: DataSourceDetail::Webdav {
                    endpoint: endpoint.clone(),
                    username: username.clone(),
                    credential_account: credential_reference.clone(),
                    root_path: root_path.clone(),
                },
            },
            my_reader_core::models::DataSource::Onedrive {
                id,
                name,
                enabled,
                client_id,
                tenant_id,
                display_name,
                email,
                root_path,
                credential_reference,
                ..
            } => Self {
                id: id.clone(),
                name: name.clone(),
                enabled: *enabled,
                detail: DataSourceDetail::Onedrive {
                    client_id: client_id.clone(),
                    tenant_id: tenant_id.clone().unwrap_or_else(|| "consumers".into()),
                    credential_account: credential_reference.clone(),
                    root_path: root_path.clone(),
                    user_name: display_name.clone(),
                    user_email: email.clone(),
                },
            },
            my_reader_core::models::DataSource::Gdrive {
                account_id,
                id,
                name,
                enabled,
                client_id,
                root_path,
                root_folder_id,
                display_name,
                email,
                credential_reference,
                ..
            } => Self {
                id: id.clone(),
                name: name.clone(),
                enabled: *enabled,
                detail: DataSourceDetail::Gdrive {
                    account_id: account_id.clone(),
                    client_id: client_id.clone(),
                    credential_account: credential_reference.clone(),
                    root_path: root_path.clone(),
                    root_folder_id: root_folder_id.clone(),
                    user_name: display_name.clone(),
                    user_email: email.clone(),
                },
            },
            my_reader_core::models::DataSource::Dropbox {
                account_id,
                id,
                name,
                enabled,
                client_id,
                root_path,
                display_name,
                email,
                credential_reference,
                ..
            } => Self {
                id: id.clone(),
                name: name.clone(),
                enabled: *enabled,
                detail: DataSourceDetail::Dropbox {
                    account_id: account_id.clone(),
                    client_id: client_id.clone(),
                    credential_account: credential_reference.clone(),
                    root_path: root_path.clone(),
                    user_name: display_name.clone(),
                    user_email: email.clone(),
                },
            },
            my_reader_core::models::DataSource::S3 {
                id,
                name,
                enabled,
                endpoint,
                bucket,
                region,
                root_path,
                virtual_host_style,
                credential_reference,
                ..
            } => Self {
                id: id.clone(),
                name: name.clone(),
                enabled: *enabled,
                detail: DataSourceDetail::S3 {
                    endpoint: endpoint.clone(),
                    bucket: bucket.clone(),
                    region: region.clone(),
                    credential_account: credential_reference.clone(),
                    root_path: root_path.clone(),
                    virtual_host_style: *virtual_host_style,
                },
            },
        }
    }
}

/// Newly added data sources are enabled by default so migrated legacy configs do not become invisible.
fn default_data_source_enabled() -> bool {
    true
}

/// Platform-local application settings backed by the shared `config.json`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
#[derive(Default)]
pub struct AppConfig {
    #[serde(default)]
    pub libraries: Vec<LibraryConfig>,
    #[serde(default)]
    pub active_library_id: Option<String>,
    #[serde(default)]
    pub data_sources: Vec<DataSourceConfig>,
    #[serde(default)]
    pub reader_ui: ReaderUiPreferences,
    /// Stable per-install device UUID, written back to config.json after first generation.
    #[serde(default)]
    pub device_id: Option<String>,
}

impl ReaderUiPreferences {
    pub(crate) fn to_core_preferences(
        &self,
    ) -> (my_reader_core::models::AppPreferences, serde_json::Value) {
        let mut reader_ui =
            serde_json::to_value(self).expect("ReaderUiPreferences must serialize to JSON");
        if let Some(reader_ui) = reader_ui.as_object_mut() {
            reader_ui.remove("appTheme");
            reader_ui.remove("appLanguage");
        }

        (
            my_reader_core::models::AppPreferences {
                theme: self.app_theme.clone(),
                language: self.app_language.clone(),
            },
            reader_ui,
        )
    }
}

impl AppConfig {
    pub fn to_core_config(&self) -> my_reader_core::models::AppConfig {
        let (preferences, reader_ui) = self.reader_ui.to_core_preferences();
        my_reader_core::models::AppConfig {
            schema_version: my_reader_core::models::APP_CONFIG_SCHEMA_VERSION,
            device_id: self.device_id.clone(),
            preferences,
            data_sources: self.data_sources.iter().map(Into::into).collect(),
            libraries: self.libraries.iter().map(Into::into).collect(),
            active_library_id: self.active_library_id.clone(),
            tts: Default::default(),
            llm: Default::default(),
            desktop: Some(serde_json::json!({ "readerUi": reader_ui })),
            mobile: None,
            extensions: Default::default(),
        }
    }

    pub fn apply_core_config(&mut self, config: &my_reader_core::models::AppConfig) {
        self.data_sources = config.data_sources.iter().map(Into::into).collect();
        self.libraries = config.libraries.iter().map(Into::into).collect();
        self.active_library_id = config.active_library_id.clone();
        self.device_id = config.device_id.clone();
        self.reader_ui.app_theme = config.preferences.theme.clone();
        self.reader_ui.app_language = config.preferences.language.clone();
    }
}

/// The settings UI only sees whether a credential has been configured.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DataSourceDto {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    #[serde(flatten)]
    pub detail: DataSourceDetailDto,
}

impl From<&DataSourceConfig> for DataSourceDto {
    fn from(value: &DataSourceConfig) -> Self {
        Self {
            id: value.id.clone(),
            name: value.name.clone(),
            enabled: value.enabled,
            detail: (&value.detail).into(),
        }
    }
}

pub use my_reader_core::models::{
    BookDetail, BookEntry, BookIdentifier, FormatSize, PaginatedBooks,
};

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportBookOutcome {
    pub queued: bool,
    pub book: Option<BookEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryInfo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub library_type: LibraryType,
    pub book_count: usize,
    pub source_type: Option<String>,
    pub data_source_id: Option<String>,
    pub source_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WebdavFolderEntry {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct OnedriveFolderEntry {
    pub name: String,
    pub path: String,
    pub item_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct OnedriveAuthResultDto {
    pub access_token: String,
    pub refresh_token: String,
    pub user_name: String,
    pub user_email: Option<String>,
}

/// Returned by `get_reading_progress`: JSON of a Readium `Locator` (compatible with `@readium/shared`).
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReadingProgressDto {
    pub library_id: String,
    #[serde(flatten)]
    pub position: my_reader_core::models::ReadingPosition,
}

impl std::ops::Deref for ReadingProgressDto {
    type Target = my_reader_core::models::ReadingPosition;

    fn deref(&self) -> &Self::Target {
        &self.position
    }
}

/// A durable Readium Locator saved by the reader as an explicit bookmark.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReaderBookmarkDto {
    pub library_id: String,
    #[serde(flatten)]
    pub bookmark: my_reader_core::models::ReaderBookmark,
}

impl std::ops::Deref for ReaderBookmarkDto {
    type Target = my_reader_core::models::ReaderBookmark;

    fn deref(&self) -> &Self::Target {
        &self.bookmark
    }
}

/// A local reader highlight with an optional note attached to its Readium Locator.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReaderAnnotationDto {
    pub library_id: String,
    #[serde(flatten)]
    pub annotation: my_reader_core::models::ReaderAnnotation,
}

impl std::ops::Deref for ReaderAnnotationDto {
    type Target = my_reader_core::models::ReaderAnnotation;

    fn deref(&self) -> &Self::Target {
        &self.annotation
    }
}

/// Returned by `check_book_file_state`: describes whether a book file is cached locally.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FileStateDto {
    pub path: String,
    pub local_state: String,
    pub local_size: Option<i64>,
}

/// Request item for `check_book_file_states`.
pub use my_reader_core::models::BookFilePathRequest as FileStateRequestDto;

/// Returned by `check_book_file_states`: keyed file cache state for a book format.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BookFileStateDto {
    pub book_id: i64,
    pub format: String,
    pub path: String,
    pub local_state: String,
    pub local_size: Option<i64>,
}

/// Wrapper around `serde_json::Value` that exports as TypeScript `any` via specta.
/// The inner value is public so callers can access `.0` directly.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct JsonAny(pub serde_json::Value);

impl specta::Type for JsonAny {
    fn definition(_types: &mut specta::Types) -> specta::datatype::DataType {
        specta::datatype::DataType::Reference(specta_typescript::define("any"))
    }
}

// ── Inline tests ──────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_sources_keep_the_desktop_string_contract() {
        for wire in [
            Some("local"),
            Some("webdav"),
            Some("onedrive"),
            Some("future_backend"),
            None,
        ] {
            let value = serde_json::json!({
                "id": "library", "name": "Library", "path": "/library", "sourceType": wire
            });
            let dto: LibraryConfig = serde_json::from_value(value).unwrap();
            let core = my_reader_core::models::Library::from(&dto);
            assert_eq!(core.is_remote(), dto.is_remote());
            let returned = LibraryConfig::from(&core);
            assert_eq!(
                serde_json::to_value(returned).unwrap(),
                serde_json::to_value(dto).unwrap()
            );
        }
    }

    #[test]
    fn default_data_source_enabled_should_return_true_when_data_source_is_added() {
        assert!(default_data_source_enabled());
    }

    #[test]
    fn remote_config_preserves_credential_references_but_commands_only_expose_flags() {
        for (kind, flag) in [
            ("webdav", "has_password"),
            ("onedrive", "has_refresh_token"),
            ("gdrive", "has_refresh_token"),
            ("dropbox", "has_refresh_token"),
            ("s3", "has_credentials"),
        ] {
            let core: my_reader_core::models::DataSource =
                serde_json::from_value(serde_json::json!({
                    "type": kind, "id": "source", "name": "Library", "enabled": false,
                    "endpoint": "https://books.example", "username": "reader",
                    "credentialReference": "private-keychain-id", "rootPath": "/Books",
                    "clientId": "client", "accountId": "account", "rootFolderId": "folder",
                    "bucket": "bucket", "region": "region", "virtualHostStyle": true,
                }))
                .unwrap();
            let source = DataSourceConfig::from(&core);
            let restored = my_reader_core::models::DataSource::from(&source);
            let stored = serde_json::to_value(restored).unwrap();
            assert_eq!(stored["credentialReference"], "private-keychain-id");
            let public = serde_json::to_value(DataSourceDto::from(&source)).unwrap();
            assert_eq!(public["kind"], kind);
            assert_eq!(public[flag], true, "{kind}");
            assert_eq!(public["enabled"], false);
            assert!(!public.to_string().contains("private-keychain-id"));
            if kind == "onedrive" {
                assert_eq!(public["tenant_id"], "consumers");
            }
        }
    }

    #[test]
    fn data_source_dto_should_preserve_local_root_path_when_local_source_has_root_path() {
        let source = DataSourceConfig {
            id: "ds-1".to_string(),
            name: "Local".to_string(),
            enabled: true,
            detail: DataSourceDetail::Local {
                root_path: "/tmp/books".to_string(),
            },
        };

        let dto = DataSourceDto::from(&source);
        assert_eq!(dto.id, "ds-1");
        assert_eq!(dto.name, "Local");
        assert!(dto.enabled);
        match dto.detail {
            DataSourceDetailDto::Local { root_path } => {
                assert_eq!(root_path, "/tmp/books");
            }
            _ => panic!("expected local DTO"),
        }
    }

    #[test]
    fn data_source_dto_should_mark_has_password_when_webdav_has_credential_account() {
        let source = DataSourceConfig {
            id: "ds-2".to_string(),
            name: "WebDAV".to_string(),
            enabled: false,
            detail: DataSourceDetail::Webdav {
                endpoint: "https://dav.example.com".to_string(),
                username: "user".to_string(),
                credential_account: Some("acct".to_string()),
                root_path: Some("/books".to_string()),
            },
        };

        let dto = DataSourceDto::from(&source);
        match dto.detail {
            DataSourceDetailDto::Webdav {
                endpoint,
                username,
                has_password,
                root_path,
            } => {
                assert_eq!(endpoint, "https://dav.example.com");
                assert_eq!(username, "user");
                assert!(has_password);
                assert_eq!(root_path, Some("/books".to_string()));
            }
            _ => panic!("expected webdav DTO"),
        }
    }

    #[test]
    fn data_source_dto_should_mark_no_password_when_webdav_has_blank_credential_account() {
        let source = DataSourceConfig {
            id: "ds-3".to_string(),
            name: "WebDAV".to_string(),
            enabled: true,
            detail: DataSourceDetail::Webdav {
                endpoint: "https://dav.example.com".to_string(),
                username: "user".to_string(),
                credential_account: Some("   ".to_string()),
                root_path: None,
            },
        };

        let dto = DataSourceDto::from(&source);
        match dto.detail {
            DataSourceDetailDto::Webdav { has_password, .. } => {
                assert!(!has_password);
            }
            _ => panic!("expected webdav DTO"),
        }
    }

    #[test]
    fn data_source_dto_should_carry_user_info_when_onedrive_has_user_info() {
        let source = DataSourceConfig {
            id: "ds-4".to_string(),
            name: "OneDrive".to_string(),
            enabled: true,
            detail: DataSourceDetail::Onedrive {
                client_id: "client".to_string(),
                tenant_id: "consumers".to_string(),
                credential_account: Some("acct".to_string()),
                root_path: Some("/Books".to_string()),
                user_name: Some("Wen Liang".to_string()),
                user_email: Some("wen@example.com".to_string()),
            },
        };

        let dto = DataSourceDto::from(&source);
        match dto.detail {
            DataSourceDetailDto::Onedrive {
                client_id,
                tenant_id,
                has_refresh_token,
                root_path,
                user_name,
                user_email,
            } => {
                assert_eq!(client_id, "client");
                assert_eq!(tenant_id, "consumers");
                assert!(has_refresh_token);
                assert_eq!(root_path, Some("/Books".to_string()));
                assert_eq!(user_name, Some("Wen Liang".to_string()));
                assert_eq!(user_email, Some("wen@example.com".to_string()));
            }
            _ => panic!("expected onedrive DTO"),
        }
    }
}
