use serde::{Deserialize, Serialize};

#[cfg_attr(feature = "mobile-bindings", derive(strum::VariantArray))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadTaskStatus {
    Queued,
    Starting,
    Downloading,
    Done,
    Error,
    Cancelled,
}

#[cfg(feature = "mobile-bindings")]
uniffi::custom_type!(DownloadTaskStatus, String, {
    lower: |status| status.as_str().to_owned(),
    try_lift: |tag| Ok(serde_json::from_value(tag.into())?),
});

impl DownloadTaskStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Starting => "starting",
            Self::Downloading => "downloading",
            Self::Done => "done",
            Self::Error => "error",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn is_active(self) -> bool {
        matches!(self, Self::Queued | Self::Starting | Self::Downloading)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTaskRequest {
    pub id: String,
    pub library_id: String,
    pub book_id: Option<String>,
    pub format: Option<String>,
    pub relative_path: String,
    pub dedupe_key: Option<String>,
    pub label: String,
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTask {
    pub id: String,
    pub library_id: String,
    pub book_id: Option<String>,
    pub format: Option<String>,
    pub relative_path: String,
    pub label: String,
    pub status: DownloadTaskStatus,
    pub progress: f64,
    pub error: Option<String>,
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnqueuedDownloadTask {
    pub task: DownloadTask,
    pub inserted: bool,
}
