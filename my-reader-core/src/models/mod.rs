mod app_config;
pub(crate) mod catalog;
mod content;
mod download;
mod file_local_state;
mod library;
mod library_source;
mod llm;
mod narration;
mod reading;
mod storage;
mod sync;
mod tts;
mod tts_usage;
pub(crate) use tts_usage::RemovedTtsSelection;
pub use tts_usage::{TtsModelVoices, TtsSelectionUsage};

pub use app_config::{
    is_remote_library_source_type, AppConfig, AppPreferences, DataSource, Library, LibraryType,
    SecurityScopedBookmark, UnsupportedLibraryType, APP_CONFIG_SCHEMA_VERSION,
};
pub use catalog::{
    BookContent, BookDetail, BookEntry, BookFilePathRequest, BookFormat, BookIdentifier,
    BookSummary, CatalogCover, CatalogFacet, CatalogNavigation, CatalogQuery, FormatSize,
    ImportBookRequest, PaginatedBooks, ReadingFormatPolicy, UpdateBookMetadataRequest,
};
pub use content::{
    BookCoverThumbnailCache, BookCoverThumbnailCachePatch, DownloadedFile, FileDigest, FileState,
    FileStateUpdate,
};
pub use download::{DownloadTask, DownloadTaskRequest, DownloadTaskStatus, EnqueuedDownloadTask};
pub use file_local_state::FileLocalState;
pub use library::{
    LocalLibraryRequest, ManagedLocalLibraryRequest, MyReaderLibraryMarker, RemoteLibraryRequest,
    MYREADER_LIBRARY_MARKER_RELATIVE_PATH, MYREADER_LIBRARY_MARKER_TYPE,
    MYREADER_LIBRARY_MARKER_VERSION,
};
pub use library_source::LibrarySourceType;
pub use llm::{
    LlmConfig, LlmCredential, LlmMessage, LlmModel, LlmProgress, LlmProtocol, LlmProvider,
    LlmProviderProfile, LlmStreamEvent,
};
pub use narration::{
    BookCharacter, BookNarrationSettings, CharacterDraftInput, CharacterDraftRequest,
    CharacterImportCandidate, CharacterImportRequest, CharacterPassage, CharacterSource,
    NarrationAutoCastRequest, NarrationCastTarget, NarrationMergeChoice, NarrationMergePlan,
    NarrationMergeSource, NarrationPlan, NarrationPlanEntry, NarrationRequest, NarrationSegment,
    NarrationSpeech, NARRATOR_ID,
};
pub use reading::{
    LegacyFinishedReading, ReaderAnnotation, ReaderBookmark, ReadingPosition,
    ReadingPositionCandidate, ReadingStatistics,
};
pub use storage::{
    LibraryStorageConfig, RemoteCredential, RemoteDirectoryEntry, RemoteDownloadRequest,
    RemoteFileStat,
};
pub use sync::{
    CalibreSyncReport, LibrarySyncOptions, LibrarySyncReport, LibrarySyncScope, MyReaderSyncReport,
    SidecarSyncMode, SidecarSyncReport, SyncFailureKind, SyncedReadingPosition,
};
pub(crate) use sync::{SyncFailureDisposition, SyncScheduleSnapshot};
pub use tts::{
    QwenTtsModel, TtsAudioArtifact, TtsAudioFormat, TtsCachePolicy, TtsConfig, TtsEngineSelection,
    TtsModel, TtsPlaybackPreferences, TtsProvider, TtsProviderCapabilities, TtsProviderKind,
    TtsProviderOptions, TtsProviderProfile, TtsSynthesisRequest, TtsTiming, TtsVoice, TtsVoiceRef,
    VoiceArchetype, TTS_CONFIG_SCHEMA_VERSION,
};
