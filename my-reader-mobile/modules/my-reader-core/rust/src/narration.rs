mod draft;
#[cfg(test)]
mod tests;
mod types;
use crate::{llm::LlmCredential, CoreFfiError};
use my_reader_core::api::narration::{NarrationService, NarrationVoice};
use std::path::Path;
use types::*;

my_reader_bindings::shared_api!(mobile narration, plan, narration_settings, reading_plan, characters, merge);

my_reader_bindings::mobile_service! {
    "services/narration.rs";
    my_reader_core::api::narration::NarrationService;
    map TtsVoiceRef => NarrationVoice;
    narration_get_settings = get_settings;
    narration_prepare = prepare;
}

fn parse_library_type(value: String) -> Result<my_reader_core::models::LibraryType, CoreFfiError> {
    crate::types::parse_library_type(&value)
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
