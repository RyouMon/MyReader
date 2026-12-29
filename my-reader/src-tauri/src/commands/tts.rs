use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::Mutex,
};

use tauri::{AppHandle, Manager, State};
use tokio::sync::oneshot;

use crate::{
    commands::common,
    error::AppError,
    services::tts_service::{
        config_dto, DesktopTtsService, DiscoverQwenTtsVoicesInput, QwenTtsModelDto,
        SaveTtsProviderInput, TtsAudioArtifactDto, TtsConfigDto, TtsConfigDto as TtsConfig,
        TtsEngineSelectionDto, TtsProviderCapabilitiesDto, TtsSynthesisInput, TtsVoiceDto,
        TtsVoiceRefDto, UpsertTtsProviderInput, VoiceArchetypeDto,
    },
};

my_reader_bindings::desktop_service! {
    "services/tts_service.rs";
    DesktopTtsService;
    context config;
    get_tts_credential = get_credential;
    list_qwen_tts_models = qwen_models;
    discover_qwen_tts_voices = discover_qwen_voices;
    upsert_tts_profile = upsert_profile;
    remove_tts_profile = remove_profile;
    set_tts_default_engine = set_default_engine;
    set_tts_voice_for_language = set_voice_for_language;
    set_tts_archetype_voice = set_archetype_voice;
    probe_tts_provider = probe_provider;
    list_tts_voices = list_voices;
    save_tts_provider = save_provider;
    discover_tts_models = discover_models;
    discover_tts_voices = discover_voices;
}

const MAX_PENDING_TTS_CANCELLATIONS: usize = 128;

#[derive(Default)]
struct TtsSynthesisState {
    active: HashMap<String, oneshot::Sender<()>>,
    pending_cancellations: HashSet<String>,
    pending_order: VecDeque<String>,
}

#[derive(Default)]
pub struct TtsSynthesisCoordinator {
    state: Mutex<TtsSynthesisState>,
}

impl TtsSynthesisCoordinator {
    pub(crate) fn start(&self, request_id: &str) -> Option<oneshot::Receiver<()>> {
        let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        if state.pending_cancellations.remove(request_id) {
            state.pending_order.retain(|id| id != request_id);
            return None;
        }
        let (sender, receiver) = oneshot::channel();
        if let Some(previous) = state.active.insert(request_id.to_owned(), sender) {
            let _ = previous.send(());
        }
        Some(receiver)
    }

    pub(crate) fn finish(&self, request_id: &str) {
        self.state
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .active
            .remove(request_id);
    }

    pub fn cancel(&self, request_id: &str) -> bool {
        let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(sender) = state.active.remove(request_id) {
            let _ = sender.send(());
            return true;
        }
        if state.pending_cancellations.insert(request_id.to_owned()) {
            state.pending_order.push_back(request_id.to_owned());
        }
        while state.pending_order.len() > MAX_PENDING_TTS_CANCELLATIONS {
            if let Some(expired) = state.pending_order.pop_front() {
                state.pending_cancellations.remove(&expired);
            }
        }
        true
    }
}

#[tauri::command]
pub async fn test_tts_provider<R: tauri::Runtime>(
    app: AppHandle<R>,
    coordinator: State<'_, TtsSynthesisCoordinator>,
    request_id: String,
    input: UpsertTtsProviderInput,
    text: String,
    voice_id: String,
) -> Result<TtsAudioArtifactDto, AppError> {
    let request_id = request_id.trim();
    if request_id.is_empty() {
        return Err(AppError::Tts("TTS_REQUEST_ID_REQUIRED".into()));
    }
    let app_data_dir = common::app_data_dir(&app)?;
    let config_path = crate::config::config_path(&app_data_dir);
    let Some(mut cancelled) = coordinator.start(request_id) else {
        return Err(AppError::Tts("TTS_SYNTHESIS_CANCELLED".into()));
    };
    let cache_directory = app.path().app_cache_dir()?.join("tts");
    let result = tokio::select! {
        result = DesktopTtsService::test_provider(&config_path, &cache_directory, input, text, voice_id) => result,
        _ = &mut cancelled => Err(AppError::Tts("TTS_SYNTHESIS_CANCELLED".into())),
    };
    coordinator.finish(request_id);
    let artifact = result?;
    app.asset_protocol_scope().allow_file(&artifact.path)?;
    Ok(artifact)
}

my_reader_bindings::config_queries!(desktop tts);

#[tauri::command]
pub async fn synthesize_tts<R: tauri::Runtime>(
    app: AppHandle<R>,
    input: TtsSynthesisInput,
) -> Result<TtsAudioArtifactDto, AppError> {
    let app_data_dir = common::app_data_dir(&app)?;
    let cache_directory = app.path().app_cache_dir()?.join("tts");
    let artifact = DesktopTtsService::synthesize(
        &crate::config::config_path(&app_data_dir),
        &cache_directory,
        input,
    )
    .await?;
    app.asset_protocol_scope().allow_file(&artifact.path)?;
    Ok(artifact)
}

#[tauri::command]
pub async fn synthesize_tts_request<R: tauri::Runtime>(
    app: AppHandle<R>,
    coordinator: State<'_, TtsSynthesisCoordinator>,
    request_id: String,
    input: TtsSynthesisInput,
) -> Result<TtsAudioArtifactDto, AppError> {
    let request_id = request_id.trim().to_owned();
    if request_id.is_empty() {
        return Err(AppError::Tts("TTS_REQUEST_ID_REQUIRED".into()));
    }
    let app_data_dir = common::app_data_dir(&app)?;
    let config_path = crate::config::config_path(&app_data_dir);
    let cache_directory = app.path().app_cache_dir()?.join("tts");
    let Some(mut cancelled) = coordinator.start(&request_id) else {
        return Err(AppError::Tts("TTS_SYNTHESIS_CANCELLED".into()));
    };
    let result = tokio::select! {
        result = DesktopTtsService::synthesize(
            &config_path,
            &cache_directory,
            input,
        ) => result,
        _ = &mut cancelled => Err(AppError::Tts("TTS_SYNTHESIS_CANCELLED".into())),
    };
    coordinator.finish(&request_id);
    let artifact = result?;
    app.asset_protocol_scope().allow_file(&artifact.path)?;
    Ok(artifact)
}

#[tauri::command]
pub fn cancel_tts_synthesis(
    coordinator: State<'_, TtsSynthesisCoordinator>,
    request_id: String,
) -> bool {
    let request_id = request_id.trim();
    !request_id.is_empty() && coordinator.cancel(request_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn should_cancel_active_and_prestart_synthesis_requests() {
        let coordinator = TtsSynthesisCoordinator::default();
        let active = coordinator.start("active").unwrap();

        assert!(coordinator.cancel("active"));
        assert!(active.await.is_ok());

        assert!(coordinator.cancel("before-start"));
        assert!(coordinator.start("before-start").is_none());
    }
}
