use super::types::{
    BookCharacter, BookNarrationSettings, CharacterImportRequest, CharacterSource,
    NarrationAutoCastRequest,
};
use crate::{llm::LlmCredential, CoreFfiError};
use my_reader_core::{api::narration::NarrationService, models as core};
use std::path::Path;

#[cfg(test)]
mod tests;

use core::CharacterDraftInput;

my_reader_bindings::mobile_service! {
    "services/narration/draft.rs";
    my_reader_core::api::narration::NarrationService;
    direct CharacterSource;
    narration_search_sources = search_character_sources(book => request);
}

#[uniffi::export(callback_interface)]
pub trait NarrationDraftProgress: Send + Sync {
    fn on_progress(&self, kind: String, delta: String);
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_draft_characters(
    root: String,
    config_path: String,
    book: CharacterImportRequest,
    input: CharacterDraftInput,
    credential: Option<LlmCredential>,
    progress: Box<dyn NarrationDraftProgress>,
) -> Result<Vec<BookCharacter>, CoreFfiError> {
    let on_progress = |event| emit_progress(progress.as_ref(), event);
    Ok(NarrationService::draft_characters_with_progress(
        Path::new(&root),
        Path::new(&config_path),
        core::CharacterDraftRequest {
            book: book.try_into()?,
            input,
        },
        credential.as_ref(),
        Some(&on_progress),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into_iter()
    .map(Into::into)
    .collect())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn narration_auto_cast_characters(
    root: String,
    config_path: String,
    request: NarrationAutoCastRequest,
    credential: Option<LlmCredential>,
    progress: Box<dyn NarrationDraftProgress>,
) -> Result<BookNarrationSettings, CoreFfiError> {
    let on_progress = |event| emit_progress(progress.as_ref(), event);
    Ok(NarrationService::auto_cast_characters_with_progress(
        Path::new(&root),
        Path::new(&config_path),
        request.try_into()?,
        credential.as_ref(),
        Some(&on_progress),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into())
}

pub(super) fn emit_progress(progress: &dyn NarrationDraftProgress, event: core::LlmStreamEvent) {
    let (kind, delta) = match event {
        core::LlmStreamEvent::Started => ("started", String::new()),
        core::LlmStreamEvent::Reasoning(delta) => ("reasoning", delta),
        core::LlmStreamEvent::Text(delta) => ("text", delta),
    };
    progress.on_progress(kind.into(), delta);
}
