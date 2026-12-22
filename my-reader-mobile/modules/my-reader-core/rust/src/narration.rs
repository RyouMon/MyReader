mod draft;
#[cfg(test)]
mod tests;
mod types;
use crate::{types::required_i64, CoreFfiError};
use my_reader_core::{api::narration::NarrationService, models::TtsVoiceRef};
use std::path::Path;
use types::*;

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_resolve_settings(
    root: String,
    content_root: String,
    library_type: String,
    book_id: f64,
    config_path: String,
) -> Result<BookNarrationSettings, CoreFfiError> {
    Ok(NarrationService::get_library_settings(
        Path::new(&root),
        Path::new(&content_root),
        crate::types::parse_library_type(&library_type)?,
        required_i64(book_id, "bookId")?,
        Path::new(&config_path),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_preview_merge(
    root: String,
    config_path: String,
    book_id: f64,
    automatic: bool,
    credential: Option<crate::llm::LlmCredential>,
) -> Result<NarrationMergePlan, CoreFfiError> {
    Ok(NarrationService::preview_merge(
        Path::new(&root),
        Path::new(&config_path),
        required_i64(book_id, "bookId")?,
        automatic,
        credential.map(Into::into).as_ref(),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_merge_settings(
    root: String,
    book_id: f64,
    plan: NarrationMergePlan,
) -> Result<BookNarrationSettings, CoreFfiError> {
    Ok(NarrationService::merge_settings(
        Path::new(&root),
        required_i64(book_id, "bookId")?,
        plan.try_into()?,
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into())
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct NarrationVoice {
    pub engine: String,
    pub profile_id: Option<String>,
    pub voice_id: String,
}

impl TryFrom<NarrationVoice> for TtsVoiceRef {
    type Error = CoreFfiError;
    fn try_from(value: NarrationVoice) -> Result<Self, Self::Error> {
        match value.engine.as_str() {
            "system" => Ok(Self::System {
                voice_id: value.voice_id,
            }),
            "provider" => Ok(Self::Provider {
                profile_id: value
                    .profile_id
                    .ok_or_else(|| CoreFfiError::Config("TTS_PROFILE_REQUIRED".into()))?,
                voice_id: value.voice_id,
            }),
            _ => Err(CoreFfiError::Config("TTS_ENGINE_INVALID".into())),
        }
    }
}
impl From<TtsVoiceRef> for NarrationVoice {
    fn from(value: TtsVoiceRef) -> Self {
        match value {
            TtsVoiceRef::System { voice_id } => Self {
                engine: "system".into(),
                profile_id: None,
                voice_id,
            },
            TtsVoiceRef::Provider {
                profile_id,
                voice_id,
            } => Self {
                engine: "provider".into(),
                profile_id: Some(profile_id),
                voice_id,
            },
        }
    }
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_get_settings(
    root: String,
    book_id: f64,
) -> Result<BookNarrationSettings, CoreFfiError> {
    Ok(
        NarrationService::get_settings(Path::new(&root), required_i64(book_id, "bookId")?)
            .await
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}
#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_save_settings(
    root: String,
    settings: BookNarrationSettings,
) -> Result<BookNarrationSettings, CoreFfiError> {
    Ok(
        NarrationService::save_settings(Path::new(&root), settings.try_into()?)
            .await
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}
#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_cancel(root: String, book_id: f64) -> Result<(), CoreFfiError> {
    NarrationService::cancel(Path::new(&root), required_i64(book_id, "bookId")?)
        .await
        .map_err(CoreFfiError::from_core)
}
#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_import(
    root: String,
    config_path: String,
    request: CharacterImportRequest,
    credential: Option<crate::llm::LlmCredential>,
) -> Result<Vec<CharacterImportCandidate>, CoreFfiError> {
    Ok(NarrationService::import_characters(
        Path::new(&root),
        Path::new(&config_path),
        request.try_into()?,
        credential.map(Into::into).as_ref(),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into_iter()
    .map(Into::into)
    .collect())
}
#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_prepare(
    root: String,
    config_path: String,
    request: NarrationRequest,
    default_voice: NarrationVoice,
    credential: Option<crate::llm::LlmCredential>,
) -> Result<Vec<NarrationSpeech>, CoreFfiError> {
    Ok(NarrationService::prepare(
        Path::new(&root),
        Path::new(&config_path),
        request.try_into()?,
        default_voice.try_into()?,
        credential.map(Into::into).as_ref(),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into_iter()
    .map(Into::into)
    .collect())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_analyze_batch(
    root: String,
    config_path: String,
    requests: Vec<NarrationRequest>,
    credential: Option<crate::llm::LlmCredential>,
    progress: Box<dyn draft::NarrationDraftProgress>,
) -> Result<(), CoreFfiError> {
    let on_progress = |event| draft::emit_progress(progress.as_ref(), event);
    NarrationService::analyze_batch_with_progress(
        Path::new(&root),
        Path::new(&config_path),
        requests
            .into_iter()
            .map(TryInto::try_into)
            .collect::<Result<_, _>>()?,
        credential.map(Into::into).as_ref(),
        Some(&on_progress),
    )
    .await
    .map_err(CoreFfiError::from_core)
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_reading_plan(
    root: String,
    config_path: String,
    book_id: f64,
    content_version: String,
    default_voice: NarrationVoice,
) -> Result<Vec<NarrationPlanEntry>, CoreFfiError> {
    Ok(NarrationService::reading_plan(
        Path::new(&root),
        Path::new(&config_path),
        required_i64(book_id, "bookId")?,
        &content_version,
        default_voice.try_into()?,
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into_iter()
    .map(Into::into)
    .collect())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_clear_reading_plan(
    root: String,
    book_id: f64,
    content_version: String,
    ids: Vec<String>,
) -> Result<(), CoreFfiError> {
    NarrationService::clear_reading_plan(
        Path::new(&root),
        required_i64(book_id, "bookId")?,
        &content_version,
        ids,
    )
    .await
    .map_err(CoreFfiError::from_core)
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_reassign_reading_plan_entry(
    root: String,
    book_id: f64,
    content_version: String,
    entry_id: String,
    character_id: String,
) -> Result<(), CoreFfiError> {
    NarrationService::reassign_reading_plan_entry(
        Path::new(&root),
        required_i64(book_id, "bookId")?,
        &content_version,
        &entry_id,
        &character_id,
    )
    .await
    .map_err(CoreFfiError::from_core)
}
