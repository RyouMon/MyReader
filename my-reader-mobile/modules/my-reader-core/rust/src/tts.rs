use std::{collections::HashMap, path::Path};

use my_reader_core::{
    api::tts::TtsService,
    models::{
        TtsAudioArtifact as CoreAudioArtifact, TtsAudioFormat, TtsCachePolicy,
        TtsConfig as CoreTtsConfig, TtsEngineSelection, TtsPlaybackPreferences,
        TtsProviderCapabilities as CoreProviderCapabilities, TtsProviderKind, TtsProviderOptions,
        TtsProviderProfile as CoreProviderProfile, TtsSynthesisRequest as CoreSynthesisRequest,
        TtsVoice as CoreVoice, TtsVoiceRef, VoiceArchetype,
    },
};

use crate::CoreFfiError;

const JS_SAFE_INTEGER_MAX: f64 = 9_007_199_254_740_991.0;

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsConfig {
    pub providers: Vec<TtsProvider>,
    pub schema_version: u32,
    pub default_engine: TtsEngine,
    pub profiles: Vec<TtsProviderProfile>,
    pub voices: Vec<TtsLanguageVoice>,
    pub archetype_voices: Option<Vec<TtsArchetypeVoice>>,
    pub playback: TtsPlayback,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsEngine {
    pub kind: String,
    pub profile_id: Option<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsProviderProfile {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub endpoint: String,
    pub model: Option<String>,
    pub credential_reference: Option<String>,
    pub response_format: Option<String>,
    pub instructions: Option<String>,
    pub voices: Vec<String>,
    pub voice_names: Option<HashMap<String, String>>,
    pub revision: f64,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsModel {
    pub id: String,
    pub model: String,
    pub response_format: String,
    pub instructions: Option<String>,
    pub voices: Vec<String>,
    pub voice_names: Option<HashMap<String, String>>,
}
#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsProvider {
    pub model_scoped_voices: bool,
    pub id: String,
    pub name: String,
    pub kind: String,
    pub endpoint: String,
    pub credential_reference: Option<String>,
    pub voices: Vec<String>,
    pub voice_names: Option<HashMap<String, String>>,
    pub models: Vec<TtsModel>,
}
impl TryFrom<TtsProvider> for my_reader_core::models::TtsProvider {
    type Error = CoreFfiError;
    fn try_from(value: TtsProvider) -> Result<Self, Self::Error> {
        Ok(Self {
            id: value.id,
            name: value.name,
            endpoint: value.endpoint,
            kind: parse_provider_kind(&value.kind)?,
            credential_reference: value.credential_reference,
            model_scoped_voices: value.model_scoped_voices,
            voices: value.voices,
            voice_names: value.voice_names.unwrap_or_default().into_iter().collect(),
            models: value
                .models
                .into_iter()
                .map(|m| {
                    Ok(my_reader_core::models::TtsModel {
                        id: m.id,
                        model: m.model,
                        response_format: parse_audio_format(&m.response_format)?,
                        instructions: m.instructions,
                        voices: m.voices,
                        voice_names: m.voice_names.unwrap_or_default().into_iter().collect(),
                        revision: 1,
                    })
                })
                .collect::<Result<_, CoreFfiError>>()?,
        })
    }
}
impl From<my_reader_core::models::TtsProvider> for TtsProvider {
    fn from(value: my_reader_core::models::TtsProvider) -> Self {
        Self {
            id: value.id,
            name: value.name,
            endpoint: value.endpoint,
            kind: provider_kind(value.kind).into(),
            credential_reference: value.credential_reference,
            model_scoped_voices: value.model_scoped_voices,
            voices: value.voices,
            voice_names: Some(value.voice_names.into_iter().collect()),
            models: value
                .models
                .into_iter()
                .map(|m| TtsModel {
                    id: m.id,
                    model: m.model,
                    response_format: m.response_format.as_str().into(),
                    instructions: m.instructions,
                    voices: m.voices,
                    voice_names: Some(m.voice_names.into_iter().collect()),
                })
                .collect(),
        }
    }
}
#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_save_provider(
    config_path: String,
    provider: TtsProvider,
) -> Result<TtsConfig, CoreFfiError> {
    Ok(
        TtsService::save_provider(Path::new(&config_path), provider.try_into()?)
            .await
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsLanguageVoice {
    pub language: String,
    pub engine: String,
    pub profile_id: Option<String>,
    pub voice_id: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsArchetypeVoice {
    pub archetype: String,
    pub engine: String,
    pub profile_id: Option<String>,
    pub voice_id: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsPlayback {
    pub speed: f64,
    pub pitch: f64,
    pub skip_page_breaks: bool,
    pub skip_footnotes: bool,
    pub announce_context: bool,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsProviderCapabilities {
    pub voice_discovery: bool,
    pub preview: bool,
    pub plain_text: bool,
    pub ssml: bool,
    pub streaming: bool,
    pub word_timings: bool,
    pub synthesis_rate: bool,
    pub synthesis_pitch: bool,
    pub max_input_chars: Option<u32>,
    pub output_mime_types: Vec<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsVoice {
    pub id: String,
    pub name: Option<String>,
    pub language: String,
    pub gender: Option<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct QwenTtsModel {
    pub id: String,
    pub supports_instructions: bool,
    pub voice_discovery: bool,
    pub audio_formats: Vec<String>,
    pub voices: Vec<TtsVoice>,
}

impl From<my_reader_core::models::QwenTtsModel> for QwenTtsModel {
    fn from(model: my_reader_core::models::QwenTtsModel) -> Self {
        Self {
            id: model.id,
            supports_instructions: model.supports_instructions,
            voice_discovery: model.voice_discovery,
            audio_formats: model
                .audio_formats
                .into_iter()
                .map(|format| format.as_str().into())
                .collect(),
            voices: model.voices.into_iter().map(Into::into).collect(),
        }
    }
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_qwen_models(
    endpoint: String,
    credential: Option<String>,
) -> Result<Vec<QwenTtsModel>, CoreFfiError> {
    Ok(TtsService::qwen_models(&endpoint, credential.as_deref())
        .await
        .map_err(CoreFfiError::from_core)?
        .into_iter()
        .map(Into::into)
        .collect())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_discover_qwen_voices(
    endpoint: String,
    model: String,
    credential: Option<String>,
) -> Result<Vec<TtsVoice>, CoreFfiError> {
    Ok(
        TtsService::discover_qwen_voices(&endpoint, &model, credential.as_deref())
            .await
            .map_err(CoreFfiError::from_core)?
            .into_iter()
            .map(Into::into)
            .collect(),
    )
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsSynthesisRequest {
    pub profile_id: String,
    pub text: String,
    pub language: Option<String>,
    pub voice_id: String,
    pub instructions: Option<String>,
    pub speed: Option<f64>,
    pub pitch: Option<f64>,
    pub accepted_mime_types: Vec<String>,
    pub cache_policy: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsAudioArtifact {
    pub path: String,
    pub mime_type: String,
    pub duration_ms: Option<f64>,
    pub synthesis_ms: Option<f64>,
    pub timings: Vec<TtsTiming>,
    pub cache_key: Option<String>,
    pub playback_rate: Option<f64>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsTiming {
    pub start_utf16: u32,
    pub end_utf16: u32,
    pub start_ms: f64,
    pub end_ms: f64,
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_get_config(config_path: String) -> Result<TtsConfig, CoreFfiError> {
    Ok(TtsService::get_config(Path::new(&config_path))
        .map_err(CoreFfiError::from_core)?
        .into())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_upsert_profile(
    config_path: String,
    profile: TtsProviderProfile,
) -> Result<TtsConfig, CoreFfiError> {
    Ok(TtsService::save_provider(
        Path::new(&config_path),
        CoreProviderProfile::try_from(profile)?.into(),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_remove_profile(
    config_path: String,
    profile_id: String,
) -> Result<TtsConfig, CoreFfiError> {
    Ok(
        TtsService::delete_provider(Path::new(&config_path), &profile_id)
            .await
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_set_default_engine(
    config_path: String,
    engine: TtsEngine,
) -> Result<TtsConfig, CoreFfiError> {
    Ok(
        TtsService::set_default_engine(Path::new(&config_path), engine.try_into()?)
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_set_playback(
    config_path: String,
    playback: TtsPlayback,
) -> Result<TtsConfig, CoreFfiError> {
    Ok(
        TtsService::set_playback_preferences(Path::new(&config_path), playback.into())
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_set_voice(
    config_path: String,
    language: String,
    voice: Option<TtsLanguageVoice>,
) -> Result<TtsConfig, CoreFfiError> {
    let voice = voice.map(TryInto::try_into).transpose()?;
    Ok(
        TtsService::set_voice_for_language(Path::new(&config_path), &language, voice)
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_set_archetype_voice(
    config_path: String,
    archetype: String,
    voice: Option<TtsArchetypeVoice>,
) -> Result<TtsConfig, CoreFfiError> {
    let parsed = VoiceArchetype::parse(&archetype)
        .ok_or_else(|| invalid(format!("Unsupported TTS voice archetype: {archetype}")))?;
    let voice = voice.map(TryInto::try_into).transpose()?;
    Ok(
        TtsService::set_archetype_voice(Path::new(&config_path), parsed, voice)
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_provider_capabilities(
    config_path: String,
    profile_id: String,
) -> Result<TtsProviderCapabilities, CoreFfiError> {
    Ok(
        TtsService::provider_capabilities(Path::new(&config_path), &profile_id)
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_probe_provider(
    config_path: String,
    profile_id: String,
    credential: Option<String>,
) -> Result<TtsProviderCapabilities, CoreFfiError> {
    Ok(
        TtsService::probe_provider(Path::new(&config_path), &profile_id, credential.as_deref())
            .await
            .map_err(CoreFfiError::from_core)?
            .into(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_test_provider(
    profile: TtsProviderProfile,
    text: String,
    voice_id: String,
    credential: Option<String>,
) -> Result<(), CoreFfiError> {
    TtsService::test_provider(profile.try_into()?, text, voice_id, credential.as_deref())
        .await
        .map_err(CoreFfiError::from_core)
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_discover_models(
    profile: TtsProviderProfile,
    credential: Option<String>,
) -> Result<Vec<String>, CoreFfiError> {
    TtsService::discover_models(&profile.try_into()?, credential.as_deref())
        .await
        .map_err(CoreFfiError::from_core)
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_discover_voices(
    profile: TtsProviderProfile,
    credential: Option<String>,
) -> Result<Vec<TtsVoice>, CoreFfiError> {
    Ok(
        TtsService::discover_voices(&profile.try_into()?, credential.as_deref())
            .await
            .map_err(CoreFfiError::from_core)?
            .into_iter()
            .map(Into::into)
            .collect(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_preview_provider(
    profile: TtsProviderProfile,
    cache_directory: String,
    text: String,
    voice_id: String,
    credential: Option<String>,
) -> Result<TtsAudioArtifact, CoreFfiError> {
    Ok(TtsService::preview_provider(
        profile.try_into()?,
        Path::new(&cache_directory),
        text,
        voice_id,
        credential.as_deref(),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into())
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_list_voices(
    config_path: String,
    profile_id: String,
    credential: Option<String>,
) -> Result<Vec<TtsVoice>, CoreFfiError> {
    Ok(
        TtsService::list_voices(Path::new(&config_path), &profile_id, credential.as_deref())
            .await
            .map_err(CoreFfiError::from_core)?
            .into_iter()
            .map(Into::into)
            .collect(),
    )
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_synthesize(
    config_path: String,
    cache_directory: String,
    request: TtsSynthesisRequest,
    credential: Option<String>,
) -> Result<TtsAudioArtifact, CoreFfiError> {
    Ok(TtsService::synthesize(
        Path::new(&config_path),
        Path::new(&cache_directory),
        request.try_into()?,
        credential.as_deref(),
    )
    .await
    .map_err(CoreFfiError::from_core)?
    .into())
}

impl From<CoreTtsConfig> for TtsConfig {
    fn from(value: CoreTtsConfig) -> Self {
        Self {
            profiles: value.profiles().into_iter().map(Into::into).collect(),
            providers: value.providers.into_iter().map(Into::into).collect(),
            schema_version: value.schema_version,
            default_engine: value.default_engine.into(),
            voices: value
                .voice_by_language
                .into_iter()
                .map(|(language, voice)| TtsLanguageVoice::from_core(language, voice))
                .collect(),
            archetype_voices: Some(
                value
                    .archetype_voices
                    .into_iter()
                    .map(|(archetype, voice)| TtsArchetypeVoice::from_core(archetype, voice))
                    .collect(),
            ),
            playback: value.playback.into(),
        }
    }
}

impl From<TtsEngineSelection> for TtsEngine {
    fn from(value: TtsEngineSelection) -> Self {
        match value {
            TtsEngineSelection::System => Self {
                kind: "system".into(),
                profile_id: None,
            },
            TtsEngineSelection::Provider { profile_id } => Self {
                kind: "provider".into(),
                profile_id: Some(profile_id),
            },
        }
    }
}

impl TryFrom<TtsEngine> for TtsEngineSelection {
    type Error = CoreFfiError;

    fn try_from(value: TtsEngine) -> Result<Self, Self::Error> {
        match value.kind.as_str() {
            "system" => Ok(Self::System),
            "provider" => Ok(Self::Provider {
                profile_id: required(value.profile_id, "profileId")?,
            }),
            kind => Err(invalid(format!("Unsupported TTS engine: {kind}"))),
        }
    }
}

impl From<CoreProviderProfile> for TtsProviderProfile {
    fn from(value: CoreProviderProfile) -> Self {
        let TtsProviderOptions {
            response_format,
            instructions,
            voices,
            ..
        } = value.options;
        Self {
            id: value.id,
            name: value.name,
            kind: provider_kind(value.kind).into(),
            endpoint: value.endpoint,
            model: value.model,
            credential_reference: value.credential_reference,
            response_format: Some(response_format.as_str().into()),
            instructions,
            voices,
            revision: value.revision as f64,
            voice_names: Some(value.voice_names.into_iter().collect()),
        }
    }
}

impl TryFrom<TtsProviderProfile> for CoreProviderProfile {
    type Error = CoreFfiError;

    fn try_from(value: TtsProviderProfile) -> Result<Self, Self::Error> {
        let kind = parse_provider_kind(&value.kind)?;
        let default_format = match kind {
            TtsProviderKind::Qwen | TtsProviderKind::Gemini => "wav",
            _ => "mp3",
        };
        let options = TtsProviderOptions {
            kind,
            response_format: parse_audio_format(
                value.response_format.as_deref().unwrap_or(default_format),
            )?,
            instructions: value.instructions,
            voices: value.voices,
        };
        Ok(Self {
            id: value.id,
            name: value.name,
            kind,
            endpoint: value.endpoint,
            model: value.model,
            credential_reference: value.credential_reference,
            options,
            revision: js_u64(value.revision, "revision")?,
            voice_names: value.voice_names.unwrap_or_default().into_iter().collect(),
        })
    }
}

impl TtsLanguageVoice {
    fn from_core(language: String, voice: TtsVoiceRef) -> Self {
        match voice {
            TtsVoiceRef::System { voice_id } => Self {
                language,
                engine: "system".into(),
                profile_id: None,
                voice_id,
            },
            TtsVoiceRef::Provider {
                profile_id,
                voice_id,
            } => Self {
                language,
                engine: "provider".into(),
                profile_id: Some(profile_id),
                voice_id,
            },
        }
    }
}

impl TryFrom<TtsLanguageVoice> for TtsVoiceRef {
    type Error = CoreFfiError;

    fn try_from(value: TtsLanguageVoice) -> Result<Self, Self::Error> {
        match value.engine.as_str() {
            "system" => Ok(Self::System {
                voice_id: value.voice_id,
            }),
            "provider" => Ok(Self::Provider {
                profile_id: required(value.profile_id, "profileId")?,
                voice_id: value.voice_id,
            }),
            engine => Err(invalid(format!("Unsupported TTS voice engine: {engine}"))),
        }
    }
}

impl TtsArchetypeVoice {
    fn from_core(archetype: VoiceArchetype, voice: TtsVoiceRef) -> Self {
        match voice {
            TtsVoiceRef::System { voice_id } => Self {
                archetype: archetype.as_str().into(),
                engine: "system".into(),
                profile_id: None,
                voice_id,
            },
            TtsVoiceRef::Provider {
                profile_id,
                voice_id,
            } => Self {
                archetype: archetype.as_str().into(),
                engine: "provider".into(),
                profile_id: Some(profile_id),
                voice_id,
            },
        }
    }
}

impl TryFrom<TtsArchetypeVoice> for TtsVoiceRef {
    type Error = CoreFfiError;

    fn try_from(value: TtsArchetypeVoice) -> Result<Self, Self::Error> {
        match value.engine.as_str() {
            "system" => Ok(Self::System {
                voice_id: value.voice_id,
            }),
            "provider" => Ok(Self::Provider {
                profile_id: required(value.profile_id, "profileId")?,
                voice_id: value.voice_id,
            }),
            engine => Err(invalid(format!("Unsupported TTS voice engine: {engine}"))),
        }
    }
}

impl From<TtsPlaybackPreferences> for TtsPlayback {
    fn from(value: TtsPlaybackPreferences) -> Self {
        Self {
            speed: value.speed,
            pitch: value.pitch,
            skip_page_breaks: value.skip_page_breaks,
            skip_footnotes: value.skip_footnotes,
            announce_context: value.announce_context,
        }
    }
}

impl From<TtsPlayback> for TtsPlaybackPreferences {
    fn from(value: TtsPlayback) -> Self {
        Self {
            speed: value.speed,
            pitch: value.pitch,
            skip_page_breaks: value.skip_page_breaks,
            skip_footnotes: value.skip_footnotes,
            announce_context: value.announce_context,
        }
    }
}

impl From<CoreProviderCapabilities> for TtsProviderCapabilities {
    fn from(value: CoreProviderCapabilities) -> Self {
        Self {
            voice_discovery: value.voice_discovery,
            preview: value.preview,
            plain_text: value.plain_text,
            ssml: value.ssml,
            streaming: value.streaming,
            word_timings: value.word_timings,
            synthesis_rate: value.synthesis_rate,
            synthesis_pitch: value.synthesis_pitch,
            max_input_chars: value.max_input_chars,
            output_mime_types: value.output_mime_types,
        }
    }
}

impl From<CoreVoice> for TtsVoice {
    fn from(value: CoreVoice) -> Self {
        Self {
            id: value.id,
            name: value.name,
            language: value.language,
            gender: value.gender,
        }
    }
}

impl TryFrom<TtsSynthesisRequest> for CoreSynthesisRequest {
    type Error = CoreFfiError;

    fn try_from(value: TtsSynthesisRequest) -> Result<Self, Self::Error> {
        Ok(Self {
            profile_id: value.profile_id,
            text: value.text,
            language: value.language,
            voice_id: value.voice_id,
            instructions: value.instructions,
            speed: value.speed,
            pitch: value.pitch,
            accepted_mime_types: value.accepted_mime_types,
            cache_policy: parse_cache_policy(&value.cache_policy)?,
        })
    }
}

impl From<CoreAudioArtifact> for TtsAudioArtifact {
    fn from(value: CoreAudioArtifact) -> Self {
        Self {
            path: value.path,
            mime_type: value.mime_type,
            duration_ms: value.duration_ms.map(|value| value as f64),
            synthesis_ms: value.synthesis_ms.map(|value| value as f64),
            timings: value
                .timings
                .into_iter()
                .map(|timing| TtsTiming {
                    start_utf16: timing.start_utf16,
                    end_utf16: timing.end_utf16,
                    start_ms: timing.start_ms as f64,
                    end_ms: timing.end_ms as f64,
                })
                .collect(),
            cache_key: value.cache_key,
            playback_rate: value.playback_rate,
        }
    }
}

fn provider_kind(kind: TtsProviderKind) -> &'static str {
    kind.as_str()
}

fn parse_provider_kind(value: &str) -> Result<TtsProviderKind, CoreFfiError> {
    match value {
        "openAiCompatible" => Ok(TtsProviderKind::OpenAiCompatible),
        "qwen" => Ok(TtsProviderKind::Qwen),
        "miniMax" => Ok(TtsProviderKind::MiniMax),
        "volcengine" => Ok(TtsProviderKind::Volcengine),
        "elevenLabs" => Ok(TtsProviderKind::ElevenLabs),
        "fishAudio" => Ok(TtsProviderKind::FishAudio),
        "gemini" => Ok(TtsProviderKind::Gemini),
        value => Err(invalid(format!("Unsupported TTS provider: {value}"))),
    }
}

fn parse_audio_format(value: &str) -> Result<TtsAudioFormat, CoreFfiError> {
    match value {
        "mp3" => Ok(TtsAudioFormat::Mp3),
        "opus" => Ok(TtsAudioFormat::Opus),
        "aac" => Ok(TtsAudioFormat::Aac),
        "flac" => Ok(TtsAudioFormat::Flac),
        "wav" => Ok(TtsAudioFormat::Wav),
        value => Err(invalid(format!("Unsupported TTS audio format: {value}"))),
    }
}

fn parse_cache_policy(value: &str) -> Result<TtsCachePolicy, CoreFfiError> {
    match value {
        "use" => Ok(TtsCachePolicy::Use),
        "refresh" => Ok(TtsCachePolicy::Refresh),
        "bypass" => Ok(TtsCachePolicy::Bypass),
        value => Err(invalid(format!("Unsupported TTS cache policy: {value}"))),
    }
}

fn required<T>(value: Option<T>, field: &str) -> Result<T, CoreFfiError> {
    value.ok_or_else(|| invalid(format!("Missing required field: {field}")))
}

fn js_u64(value: f64, field: &str) -> Result<u64, CoreFfiError> {
    if !value.is_finite() || value < 0.0 || value.fract() != 0.0 || value > JS_SAFE_INTEGER_MAX {
        return Err(invalid(format!("Invalid unsigned integer for {field}")));
    }
    Ok(value as u64)
}

fn invalid(message: impl Into<String>) -> CoreFfiError {
    CoreFfiError::core(format!("INVALID_TTS_INPUT: {}", message.into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn should_round_trip_typed_config_without_secret_material() {
        let core = CoreTtsConfig {
            providers: vec![CoreProviderProfile {
                voice_names: Default::default(),
                id: "openai".into(),
                name: "OpenAI".into(),
                kind: TtsProviderKind::OpenAiCompatible,
                endpoint: "https://api.openai.com/v1".into(),
                model: Some("gpt-4o-mini-tts".into()),
                credential_reference: Some("tts:openai:api-key".into()),
                options: TtsProviderOptions {
                    kind: TtsProviderKind::OpenAiCompatible,
                    response_format: TtsAudioFormat::Mp3,
                    instructions: Some("Speak warmly".into()),
                    voices: vec!["reader-voice".into(), "narrator-voice".into()],
                },
                revision: 2,
            }
            .into()],
            ..Default::default()
        };

        let ffi: TtsConfig = core.into();

        assert_eq!(
            ffi.profiles[0].credential_reference.as_deref(),
            Some("tts:openai:api-key")
        );
        assert_eq!(ffi.profiles[0].response_format.as_deref(), Some("mp3"));
        assert_eq!(
            ffi.profiles[0].voices,
            vec!["reader-voice", "narrator-voice"]
        );
        assert_eq!(ffi.profiles[0].revision, 2.0);
    }

    #[tokio::test]
    async fn mobile_provider_edit_preserves_voice_names_and_ids() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.json");
        let provider = serde_json::from_value(serde_json::json!({
            "id":"p", "name":"Provider", "kind":"openAiCompatible",
            "endpoint":"https://example.com/v1", "modelScopedVoices":true,
            "voices":[], "voiceNames":{"shared":"Shared alias"},
            "models":[{"id":"m", "model":"tts", "displayName":"Model alias", "revision":1,
                "responseFormat":"mp3", "voices":["reader"], "voiceNames":{"reader":"Narrator"}, "defaultVoice":"reader"}]
        })).unwrap();
        TtsService::upsert_provider(&path, provider).unwrap();
        let mut mobile = tts_get_config(path.to_string_lossy().into_owned())
            .await
            .unwrap()
            .providers
            .remove(0);
        mobile.name = "Mobile edit".into();
        assert_eq!(mobile.models[0].model, "tts");
        assert_eq!(mobile.models[0].voices, ["reader"]);
        mobile.models[0].voices.push("another-voice".into());
        tts_save_provider(path.to_string_lossy().into_owned(), mobile)
            .await
            .unwrap();
        let saved = TtsService::get_config(&path).unwrap();
        assert_eq!(saved.providers[0].name, "Mobile edit");
        assert_eq!(saved.providers[0].models[0].model, "tts");
        assert_eq!(
            saved.providers[0].models[0].voices,
            ["reader", "another-voice"]
        );
        let on_disk = std::fs::read_to_string(path).unwrap();
        assert!(!on_disk.contains("displayName"));
        assert!(on_disk.contains("voiceNames"));
        assert_eq!(
            saved.profiles()[0]
                .voice_names
                .get("reader")
                .map(String::as_str),
            Some("Narrator")
        );
    }

    #[test]
    fn should_reject_mismatched_or_unknown_provider_types() {
        let profile = TtsProviderProfile {
            voice_names: Default::default(),
            id: "bad".into(),
            name: "Bad".into(),
            kind: "unknown".into(),
            endpoint: "https://example.com".into(),
            model: None,
            credential_reference: None,
            response_format: None,
            instructions: None,
            voices: Vec::new(),
            revision: 1.0,
        };

        assert!(CoreProviderProfile::try_from(profile).is_err());
    }

    #[test]
    fn should_round_trip_every_native_provider_kind() {
        for kind in [
            "openAiCompatible",
            "qwen",
            "miniMax",
            "volcengine",
            "elevenLabs",
            "fishAudio",
            "gemini",
        ] {
            let parsed = parse_provider_kind(kind).unwrap();
            assert_eq!(provider_kind(parsed), kind);
        }
    }

    #[tokio::test]
    async fn archetype_voices_and_voice_profile_discovery_round_trip_over_ffi() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.json");
        let path_str = path.to_string_lossy().into_owned();
        let provider = serde_json::from_value(serde_json::json!({
            "id": "p1",
            "name": "Local AI",
            "kind": "openAiCompatible",
            "endpoint": "https://example.com/v1",
            "modelScopedVoices": false,
            "voices": ["v-youth"],
            "models": [{"id": "m1", "model": "qwen-tts", "revision": 1, "responseFormat": "mp3", "voices": []}]
        }))
        .unwrap();
        TtsService::upsert_provider(&path, provider).unwrap();

        for slot in VoiceArchetype::ALL {
            assert_eq!(VoiceArchetype::parse(slot.as_str()), Some(slot));
            assert!(!slot.profile_hint().is_empty());
        }

        let updated = tts_set_archetype_voice(
            path_str.clone(),
            "youthMale".into(),
            Some(TtsArchetypeVoice {
                archetype: "youthMale".into(),
                engine: "provider".into(),
                profile_id: Some("m1".into()),
                voice_id: "v-youth".into(),
            }),
        )
        .await
        .unwrap();
        assert_eq!(
            updated.archetype_voices.as_ref().unwrap()[0].voice_id,
            "v-youth"
        );

        let sys_updated = tts_set_archetype_voice(
            path_str.clone(),
            "elderFemale".into(),
            Some(TtsArchetypeVoice {
                archetype: "elderFemale".into(),
                engine: "system".into(),
                profile_id: None,
                voice_id: "com.apple.tingting".into(),
            }),
        )
        .await
        .unwrap();
        assert_eq!(sys_updated.archetype_voices.as_ref().unwrap().len(), 2);

        let usages = tts_change_usage(path_str.clone(), "p1".into(), vec![])
            .await
            .unwrap();
        assert_eq!(usages.len(), 1);
        assert_eq!(
            usages[0].character_name.as_deref(),
            Some("archetype:youthMale")
        );

        let cleared = tts_set_archetype_voice(path_str.clone(), "youthMale".into(), None)
            .await
            .unwrap();
        assert_eq!(cleared.archetype_voices.as_ref().unwrap().len(), 1);

        assert!(
            tts_set_archetype_voice(path_str.clone(), "invalidSlot".into(), None)
                .await
                .unwrap_err()
                .to_string()
                .contains("Unsupported TTS voice archetype")
        );
        assert!(tts_set_archetype_voice(
            path_str,
            "youthMale".into(),
            Some(TtsArchetypeVoice {
                archetype: "youthMale".into(),
                engine: "bogus".into(),
                profile_id: None,
                voice_id: "v".into(),
            }),
        )
        .await
        .unwrap_err()
        .to_string()
        .contains("Unsupported TTS voice engine"));

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 2048];
                let n = stream.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let is_profiles = req.contains("/api/voice-profiles");
                let (status, body) = if is_profiles {
                    (
                        "200 OK",
                        r#"{"data":[{"id":"1","voice":"localai://voice-profiles/1","name":"少年音","language":"zh"}]}"#,
                    )
                } else {
                    ("404 Not Found", "{}")
                };
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(resp.as_bytes()).await.unwrap();
                if is_profiles {
                    break;
                }
            }
        });
        let discovered = tts_discover_voices(
            TtsProviderProfile {
                id: "local".into(),
                name: "Local".into(),
                kind: "openAiCompatible".into(),
                endpoint: format!("http://{addr}/v1"),
                model: Some("qwen3-tts".into()),
                credential_reference: None,
                response_format: Some("mp3".into()),
                instructions: None,
                voices: vec![],
                voice_names: None,
                revision: 1.0,
            },
            None,
        )
        .await
        .unwrap();
        server.await.unwrap();
        assert_eq!(discovered.len(), 1);
        assert_eq!(discovered[0].id, "localai://voice-profiles/1");
        assert_eq!(discovered[0].name.as_deref(), Some("少年音"));
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsModelVoices {
    pub id: String,
    pub voices: Vec<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct TtsSelectionUsage {
    pub profile_id: String,
    pub voice_id: Option<String>,
    pub language: Option<String>,
    pub library_name: Option<String>,
    pub scope_name: Option<String>,
    pub book_id: Option<f64>,
    pub character_name: Option<String>,
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn tts_change_usage(
    config_path: String,
    provider_id: String,
    models: Vec<TtsModelVoices>,
) -> Result<Vec<TtsSelectionUsage>, CoreFfiError> {
    let models = models
        .into_iter()
        .map(|model| my_reader_core::models::TtsModelVoices {
            id: model.id,
            voices: model.voices,
        })
        .collect::<Vec<_>>();
    Ok(
        TtsService::change_usage(Path::new(&config_path), &provider_id, &models)
            .await
            .map_err(CoreFfiError::from_core)?
            .into_iter()
            .map(|usage| TtsSelectionUsage {
                profile_id: usage.profile_id,
                voice_id: usage.voice_id,
                language: usage.language,
                library_name: usage.library_name,
                scope_name: usage.scope_name,
                book_id: usage.book_id.map(|id| id as f64),
                character_name: usage.character_name,
            })
            .collect(),
    )
}
