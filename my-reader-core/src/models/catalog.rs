use serde::{Deserialize, Serialize};

const READING_FORMAT_PRIORITY: &[&str] = &[
    "EPUB",
    "CBZ",
    "PDF",
    "KEPUB",
    "KEPUB.EPUB",
    "AZW3",
    "KF8",
    "MOBI",
    "AZW",
    "PRC",
    "FB2",
    "FBZ",
    "FB2.ZIP",
    "MD",
    "MARKDOWN",
    "TXT",
    "TXTZ",
    "XHTML",
    "HTML",
    "HTM",
    "HTMLZ",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingFormatPolicy {
    pub readable_formats: Vec<String>,
    pub preferred_format: Option<String>,
}

impl ReadingFormatPolicy {
    pub fn normalize(format: &str) -> Option<String> {
        let format = format.trim().to_uppercase();
        Self::is_canonical(&format).then_some(format)
    }

    pub fn from_filename(name: &str) -> Option<String> {
        let name = name.to_ascii_uppercase();
        ["FB2.ZIP", "KEPUB.EPUB"]
            .into_iter()
            .find(|suffix| name.ends_with(&format!(".{suffix}")))
            .map(str::to_owned)
            .or_else(|| Self::normalize(name.rsplit_once('.')?.1))
    }

    pub fn is_canonical(format: &str) -> bool {
        READING_FORMAT_PRIORITY.contains(&format)
    }

    pub fn from_formats(formats: &[String]) -> Self {
        let available = formats
            .iter()
            .filter_map(|format| Self::normalize(format))
            .collect::<std::collections::BTreeSet<_>>();
        let readable_formats = READING_FORMAT_PRIORITY
            .iter()
            .filter(|format| available.contains(**format))
            .map(|format| (*format).to_owned())
            .collect::<Vec<_>>();
        let preferred_format = readable_formats.first().cloned();
        Self {
            readable_formats,
            preferred_format,
        }
    }

    pub fn resolve(&self, requested: Option<&str>) -> Option<String> {
        let requested = requested.and_then(Self::normalize);
        requested
            .filter(|format| self.readable_formats.contains(format))
            .or_else(|| {
                self.preferred_format
                    .as_deref()
                    .and_then(Self::normalize)
                    .filter(|format| self.readable_formats.contains(format))
            })
    }
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaginatedBooks {
    pub items: Vec<BookEntry>,
    pub total: usize,
}

/// Every selected value must match. Names are stable across rebuilt projections;
/// database-local author/tag IDs are deliberately not part of this contract.
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogQuery {
    pub authors: Vec<String>,
    pub tags: Vec<String>,
    pub series: Vec<String>,
    pub search: Option<String>,
    pub book_ids: Option<Vec<i64>>,
    pub sort_by: Option<String>,
    pub offset: usize,
    pub limit: Option<usize>,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCover {
    pub id: i64,
    pub title: String,
    pub path: String,
    pub has_cover: bool,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogFacet {
    pub name: String,
    pub book_count: usize,
    pub covers: Vec<CatalogCover>,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogNavigation {
    pub authors: Vec<CatalogFacet>,
    pub tags: Vec<CatalogFacet>,
    pub series: Vec<CatalogFacet>,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookEntry {
    pub id: i64,
    pub title: String,
    #[cfg_attr(feature = "desktop-bindings", specta(optional))]
    pub title_sort: String,
    pub author_sort: String,
    pub authors: Vec<String>,
    pub tags: Vec<String>,
    pub series: Option<String>,
    pub series_index: Option<f64>,
    pub formats: Vec<String>,
    #[serde(default)]
    pub readable_formats: Vec<String>,
    pub preferred_format: Option<String>,
    pub has_cover: bool,
    pub path: String,
    pub timestamp: Option<String>,
    pub pubdate: Option<String>,
    pub last_modified: Option<String>,
    pub comment: Option<String>,
    pub publisher: Option<String>,
    pub languages: Vec<String>,
    pub rating: Option<i32>,
    pub uuid: Option<String>,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookDetail {
    #[serde(flatten)]
    pub book: BookEntry,
    pub format_sizes: Vec<FormatSize>,
    pub identifiers: Vec<BookIdentifier>,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatSize {
    pub format: String,
    pub size_bytes: i64,
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookIdentifier {
    pub id_type: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSummary {
    pub id: i64,
    pub path: String,
    pub has_cover: bool,
    pub formats: Vec<String>,
    #[serde(default)]
    pub readable_formats: Vec<String>,
    pub preferred_format: Option<String>,
    pub format_paths: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookFormat {
    pub format: String,
    pub name: String,
    pub size_bytes: i64,
    pub relative_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookContent {
    pub book_id: i64,
    pub format: String,
    pub relative_path: String,
    pub size: i64,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportBookRequest {
    pub source_file_path: String,
    #[serde(default)]
    pub source_file_name: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    pub authors: Vec<String>,
    pub recorded_at_ms: i64,
    #[serde(default)]
    pub consume_source_file: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBookMetadataRequest {
    pub book_id: i64,
    pub title: String,
    pub authors: Vec<String>,
    #[serde(default)]
    pub comment: Option<Option<String>>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub series: Option<Option<String>>,
    #[serde(default)]
    pub series_index: Option<Option<f64>>,
    #[serde(default)]
    pub publisher: Option<Option<String>>,
    pub recorded_at_ms: i64,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "FileStateRequestDto"))]
pub struct BookFilePathRequest {
    pub book_id: i64,
    pub format: String,
}

pub(crate) fn myreader_book_relative_path(path: &str, name: &str, format: &str) -> String {
    format!("{path}/{name}.{}", format.to_ascii_lowercase())
}

pub(crate) fn myreader_cover_relative_path(path: &str) -> String {
    format!("{path}/cover.jpg")
}

#[cfg(test)]
mod tests {
    use super::ReadingFormatPolicy;

    #[test]
    fn should_keep_supported_formats_in_priority_order_when_formats_are_mixed() {
        let policy = ReadingFormatPolicy::from_formats(&[
            "mobi".into(),
            "pdf".into(),
            "EPUB".into(),
            "cbz".into(),
            "epub".into(),
        ]);

        assert_eq!(policy.readable_formats, ["EPUB", "CBZ", "PDF", "MOBI"]);
        assert_eq!(policy.preferred_format.as_deref(), Some("EPUB"));
    }

    #[test]
    fn should_fall_back_to_preferred_format_when_requested_format_is_not_readable() {
        let policy = ReadingFormatPolicy::from_formats(&["PDF".into(), "EPUB".into()]);

        assert_eq!(policy.resolve(Some("mobi")).as_deref(), Some("EPUB"));
        assert_eq!(policy.resolve(Some("pdf")).as_deref(), Some("PDF"));
    }

    #[test]
    fn should_distinguish_normalized_input_from_canonical_format_when_format_is_validated() {
        assert_eq!(
            ReadingFormatPolicy::normalize(" pdf ").as_deref(),
            Some("PDF")
        );
        assert!(ReadingFormatPolicy::is_canonical("EPUB"));
        assert!(!ReadingFormatPolicy::is_canonical("epub"));
        assert!(!ReadingFormatPolicy::is_canonical("KFX"));
    }
}
