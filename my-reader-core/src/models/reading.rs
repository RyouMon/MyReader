#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingPosition {
    pub book_id: i64,
    pub format: String,

    pub locator: serde_json::Value,
    pub display_progression: Option<f64>,
    pub updated_at: f64,
    #[cfg_attr(feature = "desktop-bindings", specta(optional))]
    pub conflict_count: i64,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    feature = "desktop-bindings",
    serde(rename = "ReadingPositionCandidateDto")
)]
pub struct ReadingPositionCandidate {
    pub operation_id: String,

    pub locator: serde_json::Value,
    pub display_progression: Option<f64>,
    pub recorded_at: i64,
    pub replica_id: String,
    pub is_local: bool,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderBookmark {
    pub id: String,
    pub book_id: i64,
    pub format: String,
    pub locator_key: String,

    pub locator: serde_json::Value,
    pub created_at: f64,
    pub updated_at: f64,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderAnnotation {
    pub id: String,
    pub book_id: i64,
    pub format: String,

    pub kind: String,

    pub locator: serde_json::Value,

    pub color: String,
    pub note: Option<String>,
    pub created_at: f64,
    pub updated_at: f64,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "ReadingStatisticsDto"))]
pub struct ReadingStatistics {
    pub days: BTreeMap<String, i64>,
    pub total_duration_seconds: i64,
    pub longest_streak_days: u32,
    pub completed_books: usize,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyFinishedReading {
    pub book_id: i64,
    pub format: String,
    pub updated_at: f64,
}
use std::collections::BTreeMap;
