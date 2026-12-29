use serde::{Deserialize, Serialize};

/// Storage backend recorded in the library registry. Keeping unknown strings
/// avoids discarding a library when reading a config from another version.
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[cfg_attr(feature = "desktop-bindings", specta(inline))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "String", into = "String")]
pub enum LibrarySourceType {
    Local,
    Webdav,
    Onedrive,
    Gdrive,
    Dropbox,
    S3,
    Unknown(String),
}

#[cfg(feature = "mobile-bindings")]
uniffi::custom_type!(LibrarySourceType, String);

impl LibrarySourceType {
    pub fn as_str(&self) -> &str {
        match self {
            Self::Local => "local",
            Self::Webdav => "webdav",
            Self::Onedrive => "onedrive",
            Self::Gdrive => "gdrive",
            Self::Dropbox => "dropbox",
            Self::S3 => "s3",
            Self::Unknown(value) => value,
        }
    }

    pub fn is_remote(&self) -> bool {
        matches!(
            self,
            Self::Webdav | Self::Onedrive | Self::Gdrive | Self::Dropbox | Self::S3
        )
    }
}

impl From<String> for LibrarySourceType {
    fn from(value: String) -> Self {
        match value.as_str() {
            "local" => Self::Local,
            "webdav" => Self::Webdav,
            "onedrive" => Self::Onedrive,
            "gdrive" => Self::Gdrive,
            "dropbox" => Self::Dropbox,
            "s3" => Self::S3,
            _ => Self::Unknown(value),
        }
    }
}

impl From<&str> for LibrarySourceType {
    fn from(value: &str) -> Self {
        value.to_owned().into()
    }
}

impl From<LibrarySourceType> for String {
    fn from(value: LibrarySourceType) -> Self {
        match value {
            LibrarySourceType::Unknown(value) => value,
            value => value.as_str().to_owned(),
        }
    }
}
