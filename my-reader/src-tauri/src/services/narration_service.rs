use crate::{
    error::AppError,
    models::{LibraryConfig, LibraryType},
    services::{llm_service::selected_credential, tts_service::TtsVoiceRefDto},
    utils::paths::{library_root_path, library_sidecar_path},
};
use my_reader_core::api::narration::NarrationService;
pub use my_reader_core::models::{
    BookCharacter as BookCharacterDto, BookNarrationSettings as BookNarrationSettingsDto,
    CharacterDraftRequest as CharacterDraftRequestDto,
    CharacterImportCandidate as CharacterImportCandidateDto,
    CharacterImportRequest as CharacterImportRequestDto, CharacterSource as CharacterSourceDto,
    NarrationAutoCastRequest as NarrationAutoCastRequestDto,
    NarrationMergePlan as NarrationMergePlanDto, NarrationPlanEntry as NarrationPlanEntryDto,
    NarrationRequest as NarrationRequestDto, NarrationSpeech as NarrationSpeechDto,
};
use std::path::{Path, PathBuf};

pub struct DesktopNarrationService;

my_reader_bindings::desktop_library! {
    "services/narration.rs";
    my_reader_core::api::narration::NarrationService;
    impl DesktopNarrationService;
    required;
    cancel = cancel;
}

my_reader_bindings::desktop_library! {
    "services/narration/reading_plan.rs";
    my_reader_core::api::narration::NarrationService;
    impl DesktopNarrationService;
    required;
    clear_reading_plan = clear_reading_plan;
}

// Resolve the catalog, sidecar and settings against a single library snapshot.
pub struct NarrationPaths {
    pub root: PathBuf,
    pub config: PathBuf,
    content_root: PathBuf,
    library_type: LibraryType,
}

impl NarrationPaths {
    pub fn new(library: &LibraryConfig, app_data: &Path) -> Self {
        Self {
            root: library_sidecar_path(library, app_data),
            config: crate::config::config_path(app_data),
            content_root: library_root_path(library, app_data),
            library_type: library.library_type,
        }
    }

    pub async fn resolve_settings(
        &self,
        book_id: i64,
    ) -> Result<BookNarrationSettingsDto, AppError> {
        Ok(NarrationService::get_library_settings(
            &self.root,
            &self.content_root,
            self.library_type,
            book_id,
            &self.config,
        )
        .await?)
    }
}

impl DesktopNarrationService {
    pub async fn reading_plan(
        library: &LibraryConfig,
        app_data: &Path,
        book_id: i64,
        content_version: &str,
        default_voice: TtsVoiceRefDto,
    ) -> Result<Vec<NarrationPlanEntryDto>, AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(book_id).await?;
        Ok(NarrationService::reading_plan(
            &paths.root,
            &paths.config,
            book_id,
            content_version,
            default_voice,
        )
        .await?)
    }

    pub async fn reassign_reading_plan_entry(
        library: &LibraryConfig,
        app_data: &Path,
        book_id: i64,
        content_version: &str,
        entry_id: &str,
        character_id: &str,
    ) -> Result<(), AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(book_id).await?;
        Ok(NarrationService::reassign_reading_plan_entry(
            &paths.root,
            book_id,
            content_version,
            entry_id,
            character_id,
        )
        .await?)
    }

    pub async fn get_settings(
        library: &LibraryConfig,
        app_data: &Path,
        book_id: i64,
    ) -> Result<BookNarrationSettingsDto, AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(book_id).await
    }

    pub async fn save_settings(
        library: &LibraryConfig,
        app_data: &Path,
        settings: BookNarrationSettingsDto,
    ) -> Result<BookNarrationSettingsDto, AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(settings.book_id).await?;
        Ok(NarrationService::save_settings(&paths.root, settings).await?)
    }

    pub async fn import_characters(
        library: &LibraryConfig,
        app_data: &Path,
        request: CharacterImportRequestDto,
    ) -> Result<Vec<CharacterImportCandidateDto>, AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(request.book_id).await?;
        let credential = selected_credential(&paths.config)?;
        Ok(NarrationService::import_characters(
            &paths.root,
            &paths.config,
            request,
            Some(&credential),
        )
        .await?)
    }

    pub async fn search_character_sources(
        library: &LibraryConfig,
        app_data: &Path,
        request: CharacterImportRequestDto,
    ) -> Result<Vec<CharacterSourceDto>, AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(request.book_id).await?;
        Ok(NarrationService::search_character_sources(&paths.root, request).await?)
    }

    pub async fn preview_merge(
        library: &LibraryConfig,
        app_data: &Path,
        book_id: i64,
        automatic: bool,
    ) -> Result<NarrationMergePlanDto, AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(book_id).await?;
        let credential = if automatic {
            Some(selected_credential(&paths.config)?)
        } else {
            None
        };
        Ok(NarrationService::preview_merge(
            &paths.root,
            &paths.config,
            book_id,
            automatic,
            credential.as_ref(),
        )
        .await?)
    }

    pub async fn merge_settings(
        library: &LibraryConfig,
        app_data: &Path,
        book_id: i64,
        plan: NarrationMergePlanDto,
    ) -> Result<BookNarrationSettingsDto, AppError> {
        let paths = NarrationPaths::new(library, app_data);
        paths.resolve_settings(book_id).await?;
        Ok(NarrationService::merge_settings(&paths.root, book_id, plan).await?)
    }
}
