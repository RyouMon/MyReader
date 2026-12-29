use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{LibrarySourceType, LlmConfig, TtsConfig};

pub const APP_CONFIG_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub device_id: Option<String>,
    #[serde(default)]
    pub preferences: AppPreferences,
    #[serde(default)]
    pub data_sources: Vec<DataSource>,
    #[serde(default)]
    pub libraries: Vec<Library>,
    #[serde(default)]
    pub active_library_id: Option<String>,
    #[serde(default)]
    pub tts: TtsConfig,
    #[serde(default)]
    pub llm: LlmConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desktop: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mobile: Option<Value>,
    #[serde(flatten)]
    pub extensions: BTreeMap<String, Value>,
}

impl AppConfig {
    pub fn empty() -> Self {
        Self {
            schema_version: APP_CONFIG_SCHEMA_VERSION,
            device_id: None,
            preferences: AppPreferences::default(),
            data_sources: Vec::new(),
            libraries: Vec::new(),
            active_library_id: None,
            tts: TtsConfig::default(),
            llm: LlmConfig::default(),
            desktop: None,
            mobile: None,
            extensions: BTreeMap::new(),
        }
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self::empty()
    }
}

fn default_schema_version() -> u32 {
    APP_CONFIG_SCHEMA_VERSION
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPreferences {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            language: default_language(),
        }
    }
}

fn default_theme() -> String {
    "system".into()
}

fn default_language() -> String {
    "system".into()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum DataSource {
    Local {
        id: String,
        name: String,
        #[serde(default = "enabled_by_default")]
        enabled: bool,
        #[serde(alias = "root_path")]
        root_path: String,
        #[serde(default)]
        readonly: Option<bool>,
        #[serde(default)]
        #[serde(alias = "created_at")]
        created_at: Option<f64>,
    },
    Webdav {
        id: String,
        name: String,
        #[serde(default = "enabled_by_default")]
        enabled: bool,
        endpoint: String,
        username: String,
        #[serde(default)]
        #[serde(alias = "root_path")]
        root_path: Option<String>,
        #[serde(default)]
        #[serde(alias = "has_password")]
        has_password: bool,
        #[serde(default)]
        #[serde(alias = "credential_reference")]
        credential_reference: Option<String>,
        #[serde(default)]
        readonly: Option<bool>,
        #[serde(default)]
        #[serde(alias = "created_at")]
        created_at: Option<f64>,
    },
    Onedrive {
        id: String,
        name: String,
        #[serde(default = "enabled_by_default")]
        enabled: bool,
        #[serde(alias = "client_id")]
        client_id: String,
        #[serde(default)]
        #[serde(alias = "tenant_id")]
        tenant_id: Option<String>,
        #[serde(default)]
        #[serde(alias = "display_name")]
        display_name: Option<String>,
        #[serde(default)]
        email: Option<String>,
        #[serde(default)]
        #[serde(alias = "root_path")]
        root_path: Option<String>,
        #[serde(default)]
        #[serde(alias = "has_refresh_token")]
        has_refresh_token: bool,
        #[serde(default)]
        #[serde(alias = "credential_reference")]
        credential_reference: Option<String>,
        #[serde(default)]
        readonly: Option<bool>,
        #[serde(default)]
        #[serde(alias = "created_at")]
        created_at: Option<f64>,
    },
    Gdrive {
        id: String,
        name: String,
        #[serde(default = "enabled_by_default")]
        enabled: bool,
        client_id: String,
        #[serde(default)]
        account_id: Option<String>,
        #[serde(default)]
        display_name: Option<String>,
        #[serde(default)]
        email: Option<String>,
        #[serde(default)]
        root_path: Option<String>,
        #[serde(default)]
        has_refresh_token: bool,
        #[serde(default)]
        root_folder_id: Option<String>,
        #[serde(default)]
        credential_reference: Option<String>,
        #[serde(default)]
        readonly: Option<bool>,
        #[serde(default)]
        created_at: Option<f64>,
    },
    Dropbox {
        id: String,
        name: String,
        #[serde(default = "enabled_by_default")]
        enabled: bool,
        client_id: String,
        #[serde(default)]
        account_id: Option<String>,
        #[serde(default)]
        display_name: Option<String>,
        #[serde(default)]
        email: Option<String>,
        #[serde(default)]
        root_path: Option<String>,
        #[serde(default)]
        has_refresh_token: bool,
        #[serde(default)]
        credential_reference: Option<String>,
        #[serde(default)]
        readonly: Option<bool>,
        #[serde(default)]
        created_at: Option<f64>,
    },
    S3 {
        id: String,
        name: String,
        #[serde(default = "enabled_by_default")]
        enabled: bool,
        endpoint: String,
        bucket: String,
        region: String,
        #[serde(default)]
        root_path: Option<String>,
        #[serde(default)]
        virtual_host_style: bool,
        #[serde(default)]
        has_credentials: bool,
        #[serde(default)]
        credential_reference: Option<String>,
        #[serde(default)]
        readonly: Option<bool>,
        #[serde(default)]
        created_at: Option<f64>,
    },
}

impl DataSource {
    pub fn id(&self) -> &str {
        match self {
            Self::Local { id, .. }
            | Self::Webdav { id, .. }
            | Self::Onedrive { id, .. }
            | Self::Gdrive { id, .. }
            | Self::Dropbox { id, .. }
            | Self::S3 { id, .. } => id,
        }
    }

    pub fn name(&self) -> &str {
        match self {
            Self::Local { name, .. }
            | Self::Webdav { name, .. }
            | Self::Onedrive { name, .. }
            | Self::Gdrive { name, .. }
            | Self::Dropbox { name, .. }
            | Self::S3 { name, .. } => name,
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Self::Local { .. } => "local",
            Self::Webdav { .. } => "webdav",
            Self::Onedrive { .. } => "onedrive",
            Self::Gdrive { .. } => "gdrive",
            Self::Dropbox { .. } => "dropbox",
            Self::S3 { .. } => "s3",
        }
    }

    pub fn readonly(&self) -> bool {
        match self {
            Self::Local { readonly, .. }
            | Self::Webdav { readonly, .. }
            | Self::Onedrive { readonly, .. }
            | Self::Gdrive { readonly, .. }
            | Self::Dropbox { readonly, .. }
            | Self::S3 { readonly, .. } => *readonly == Some(true),
        }
    }

    pub fn source_type(&self) -> LibrarySourceType {
        match self {
            Self::Local { .. } => LibrarySourceType::Local,
            Self::Webdav { .. } => LibrarySourceType::Webdav,
            Self::Onedrive { .. } => LibrarySourceType::Onedrive,
            Self::Gdrive { .. } => LibrarySourceType::Gdrive,
            Self::Dropbox { .. } => LibrarySourceType::Dropbox,
            Self::S3 { .. } => LibrarySourceType::S3,
        }
    }
}

fn enabled_by_default() -> bool {
    true
}

pub fn is_remote_library_source_type(source_type: Option<&str>) -> bool {
    source_type.is_some_and(|value| LibrarySourceType::from(value).is_remote())
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LibraryType {
    #[default]
    Calibre,
    MyReader,
}

impl LibraryType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Calibre => "calibre",
            Self::MyReader => "myreader",
        }
    }
}

impl From<LibraryType> for String {
    fn from(value: LibraryType) -> Self {
        value.as_str().to_owned()
    }
}

#[derive(Debug, thiserror::Error)]
#[error("Unsupported library type: {0}")]
pub struct UnsupportedLibraryType(String);

impl TryFrom<String> for LibraryType {
    type Error = UnsupportedLibraryType;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        match value.as_str() {
            "calibre" => Ok(Self::Calibre),
            "myreader" => Ok(Self::MyReader),
            _ => Err(UnsupportedLibraryType(value)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{is_remote_library_source_type, AppConfig, DataSource, Library, LibraryType};
    use crate::models::TtsEngineSelection;

    #[test]
    fn should_default_legacy_config_to_system_tts() {
        let config = serde_json::from_value::<AppConfig>(serde_json::json!({
            "schemaVersion": 1,
            "preferences": {},
            "dataSources": [],
            "libraries": []
        }))
        .unwrap();

        assert_eq!(config.tts.default_engine, TtsEngineSelection::System);
        assert!(config.tts.profiles().is_empty());
    }

    #[test]
    fn should_read_legacy_snake_case_when_data_source_is_deserialized() {
        let source = serde_json::from_value::<DataSource>(serde_json::json!({
            "type": "webdav",
            "id": "source",
            "name": "WebDAV",
            "enabled": true,
            "endpoint": "https://example.com",
            "username": "reader",
            "root_path": "Books",
            "has_password": true,
            "credential_reference": null,
            "readonly": false,
            "created_at": 1.0
        }))
        .unwrap();

        assert_eq!(source.id(), "source");
    }

    #[test]
    fn should_write_camel_case_when_data_source_is_serialized() {
        let source = DataSource::Onedrive {
            id: "source".into(),
            name: "OneDrive".into(),
            enabled: true,
            client_id: "client".into(),
            tenant_id: Some("consumers".into()),
            display_name: None,
            email: None,
            root_path: Some("Books".into()),
            has_refresh_token: true,
            credential_reference: None,
            readonly: None,
            created_at: Some(1.0),
        };

        let value = serde_json::to_value(source).unwrap();

        assert_eq!(value["clientId"], "client");
        assert_eq!(value["rootPath"], "Books");
        assert_eq!(value["hasRefreshToken"], true);
        assert!(value.get("client_id").is_none());
    }

    #[test]
    fn should_classify_network_backed_library_when_source_type_is_remote() {
        assert!(is_remote_library_source_type(Some("webdav")));
        assert!(is_remote_library_source_type(Some("onedrive")));
        assert!(!is_remote_library_source_type(Some("local")));
        assert!(!is_remote_library_source_type(None));
    }

    #[test]
    fn library_source_wire_values_preserve_unknown_and_legacy_configs() {
        for (wire, remote) in [
            (Some("local"), false),
            (Some("webdav"), true),
            (Some("onedrive"), true),
            (Some("future_backend"), false),
            (Some(""), false),
            (None, false),
        ] {
            let value = serde_json::json!({
                "id": "library", "name": "Library", "path": "/library",
                "sourceType": wire
            });
            let library: Library = serde_json::from_value(value).unwrap();
            assert_eq!(library.is_remote(), remote);
            assert_eq!(is_remote_library_source_type(wire), remote);
            let encoded = serde_json::to_value(&library).unwrap();
            assert_eq!(encoded["sourceType"], serde_json::json!(wire));
            assert_eq!(serde_json::from_value::<Library>(encoded).unwrap(), library);
        }
        let legacy: Library = serde_json::from_value(serde_json::json!({
            "id": "library", "name": "Library", "path": "/library"
        }))
        .unwrap();
        assert_eq!(legacy.source_type, None);
    }

    #[test]
    fn should_default_legacy_library_to_calibre_when_type_is_missing() {
        let library = serde_json::from_value::<Library>(serde_json::json!({
            "id": "library",
            "name": "Library",
            "path": "/library"
        }))
        .unwrap();

        assert_eq!(library.library_type, LibraryType::Calibre);
        assert_eq!(
            serde_json::to_value(library).unwrap()["libraryType"],
            "calibre"
        );
    }

    #[test]
    fn should_round_trip_myreader_library_type() {
        let library = serde_json::from_value::<Library>(serde_json::json!({
            "id": "library",
            "name": "Library",
            "path": "/library",
            "libraryType": "myreader"
        }))
        .unwrap();

        assert_eq!(library.library_type, LibraryType::MyReader);
        assert_eq!(
            serde_json::to_value(library).unwrap()["libraryType"],
            "myreader"
        );
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub library_type: LibraryType,
    #[serde(default)]
    pub book_count: u64,
    #[serde(default)]
    pub metadata_uri: Option<String>,
    #[serde(default)]
    pub added_at: Option<f64>,
    #[serde(default)]
    pub data_source_id: Option<String>,
    #[serde(default)]
    pub source_type: Option<LibrarySourceType>,
    #[serde(default)]
    pub source_path: Option<String>,
    #[serde(default)]
    pub metadata_etag: Option<String>,
    #[serde(default)]
    pub security_scoped_bookmark: Option<SecurityScopedBookmark>,
}

impl Library {
    pub fn is_remote(&self) -> bool {
        self.source_type
            .as_ref()
            .is_some_and(LibrarySourceType::is_remote)
    }
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityScopedBookmark {
    pub bookmark_base64: String,
    pub resolved_uri: String,
    pub stale: bool,
}
