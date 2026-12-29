mod draft;
#[cfg(test)]
mod tests;
mod types;
use crate::{llm::LlmCredential, CoreFfiError};
use my_reader_core::{api::narration::NarrationService, models::TtsVoiceRef};
use std::path::Path;
use types::*;

my_reader_bindings::mobile_service! {
    "services/narration.rs";
    my_reader_core::api::narration::NarrationService;
    direct LlmCredential;
    map TtsVoiceRef => NarrationVoice;
    map LibraryType => String via parse_library_type;
    narration_resolve_settings = get_library_settings;
    narration_get_settings = get_settings;
    narration_save_settings = save_settings;
    narration_cancel = cancel(sidecar_root => root);
    narration_prepare = prepare;
}

my_reader_bindings::mobile_service! {
    "services/narration/merge.rs";
    my_reader_core::api::narration::NarrationService;
    direct LlmCredential, NarrationMergePlan;
    narration_preview_merge = preview_merge;
    narration_merge_settings = merge_settings;
}

my_reader_bindings::mobile_service! {
    "services/narration/import.rs";
    my_reader_core::api::narration::NarrationService;
    direct LlmCredential, CharacterImportCandidate;
    narration_import = import_characters;
}

my_reader_bindings::mobile_service! {
    "services/narration/reading_plan.rs";
    my_reader_core::api::narration::NarrationService;
    map TtsVoiceRef => NarrationVoice;
    narration_reading_plan = reading_plan;
    narration_clear_reading_plan = clear_reading_plan(sidecar_root => root);
    narration_reassign_reading_plan_entry = reassign_reading_plan_entry;
}

fn parse_library_type(value: String) -> Result<my_reader_core::models::LibraryType, CoreFfiError> {
    crate::types::parse_library_type(&value)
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
pub async fn narration_analyze_batch(
    root: String,
    config_path: String,
    requests: Vec<NarrationRequest>,
    credential: Option<LlmCredential>,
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
        credential.as_ref(),
        Some(&on_progress),
    )
    .await
    .map_err(CoreFfiError::from_core)
}
