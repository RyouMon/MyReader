use std::{collections::BTreeMap, path::Path};

use serde::{Deserialize, Serialize};
use specta::Type;
use uuid::Uuid;

use crate::{auth::credentials, error::AppError};

type CoreTtsService = my_reader_core::api::tts::TtsService;

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Type,
)]
#[serde(rename_all = "camelCase")]
pub enum VoiceArchetypeDto {
    ChildMale,
    ChildFemale,
    YouthMale,
    YouthFemale,
    AdultMale,
    AdultFemale,
    ElderMale,
    ElderFemale,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsConfigDto {
    pub providers: Vec<TtsProviderDto>,
    pub schema_version: u32,
    pub default_engine: TtsEngineSelectionDto,
    pub profiles: Vec<TtsProviderProfileDto>,
    pub voice_by_language: BTreeMap<String, TtsVoiceRefDto>,
    #[serde(default)]
    #[specta(optional)]
    pub archetype_voices: Option<BTreeMap<VoiceArchetypeDto, TtsVoiceRefDto>>,
    pub playback: TtsPlaybackPreferencesDto,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TtsEngineSelectionDto {
    System,
    Provider { profile_id: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum TtsProviderKindDto {
    OpenAiCompatible,
    Qwen,
    MiniMax,
    Volcengine,
    ElevenLabs,
    FishAudio,
    Gemini,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum TtsAudioFormatDto {
    #[default]
    Mp3,
    Opus,
    Aac,
    Flac,
    Wav,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsProviderOptionsDto {
    pub kind: TtsProviderKindDto,
    #[serde(default)]
    pub response_format: TtsAudioFormatDto,
    #[serde(default)]
    pub instructions: Option<String>,
    #[serde(default)]
    pub voices: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct QwenTtsModelDto {
    pub id: String,
    pub supports_instructions: bool,
    pub voice_discovery: bool,
    pub audio_formats: Vec<TtsAudioFormatDto>,
    pub voices: Vec<TtsVoiceDto>,
}

impl From<my_reader_core::models::QwenTtsModel> for QwenTtsModelDto {
    fn from(model: my_reader_core::models::QwenTtsModel) -> Self {
        Self {
            id: model.id,
            supports_instructions: model.supports_instructions,
            voice_discovery: model.voice_discovery,
            audio_formats: model.audio_formats.into_iter().map(Into::into).collect(),
            voices: model.voices.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverQwenTtsVoicesInput {
    pub endpoint: String,
    pub model: String,
    pub profile_id: Option<String>,
    pub credential: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsProviderProfileDto {
    pub id: String,
    pub name: String,
    pub kind: TtsProviderKindDto,
    pub endpoint: String,
    pub model: Option<String>,
    pub options: TtsProviderOptionsDto,
    pub revision: u64,
    pub has_credential: bool,
    #[serde(default)]
    pub voice_names: Option<BTreeMap<String, String>>,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsProviderProfileInput {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub kind: TtsProviderKindDto,
    pub endpoint: String,
    #[serde(default)]
    pub model: Option<String>,
    pub options: TtsProviderOptionsDto,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct UpsertTtsProviderInput {
    pub profile: TtsProviderProfileInput,
    #[serde(default)]
    pub credential: Option<String>,
    #[serde(default)]
    pub clear_credential: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsPlaybackPreferencesDto {
    pub speed: f64,
    pub pitch: f64,
    pub skip_page_breaks: bool,
    pub skip_footnotes: bool,
    pub announce_context: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(
    tag = "engine",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TtsVoiceRefDto {
    System {
        voice_id: String,
    },
    Provider {
        profile_id: String,
        voice_id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsProviderCapabilitiesDto {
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

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsVoiceDto {
    pub id: String,
    pub name: Option<String>,
    pub language: String,
    pub gender: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum TtsCachePolicyDto {
    #[default]
    Use,
    Refresh,
    Bypass,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsSynthesisInput {
    pub profile_id: String,
    pub text: String,
    #[serde(default)]
    pub language: Option<String>,
    pub voice_id: String,
    #[serde(default)]
    pub instructions: Option<String>,
    #[serde(default)]
    pub speed: Option<f64>,
    #[serde(default)]
    pub pitch: Option<f64>,
    #[serde(default)]
    pub accepted_mime_types: Vec<String>,
    #[serde(default)]
    pub cache_policy: TtsCachePolicyDto,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsAudioArtifactDto {
    pub path: String,
    pub mime_type: String,
    pub duration_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synthesis_ms: Option<u64>,
    pub timings: Vec<TtsTimingDto>,
    pub cache_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub playback_rate: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsTimingDto {
    pub start_utf16: u32,
    pub end_utf16: u32,
    pub start_ms: u64,
    pub end_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsModelDto {
    pub id: String,
    pub model: String,
    pub response_format: TtsAudioFormatDto,
    pub instructions: Option<String>,
    pub voices: Vec<String>,
    #[serde(default)]
    pub voice_names: Option<BTreeMap<String, String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TtsProviderDto {
    #[serde(default)]
    pub model_scoped_voices: bool,
    pub id: String,
    pub name: String,
    pub kind: TtsProviderKindDto,
    pub endpoint: String,
    pub voices: Vec<String>,
    #[serde(default)]
    pub voice_names: Option<BTreeMap<String, String>>,
    pub models: Vec<TtsModelDto>,
    #[serde(default)]
    pub has_credential: bool,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SaveTtsProviderInput {
    pub provider: TtsProviderDto,
    pub credential: Option<String>,
    #[serde(default)]
    pub clear_credential: bool,
}

pub struct DesktopTtsService;

impl DesktopTtsService {
    pub fn get_credential(
        config_path: &Path,
        provider_id: &str,
    ) -> Result<Option<String>, AppError> {
        resolve_credential(config_path, provider_id)
    }
    pub async fn qwen_models(
        config_path: &Path,
        input: UpsertTtsProviderInput,
    ) -> Result<Vec<QwenTtsModelDto>, AppError> {
        let credential = draft_credential(config_path, &input)?;
        Ok(
            CoreTtsService::qwen_models(&input.profile.endpoint, credential.as_deref())
                .await?
                .into_iter()
                .map(Into::into)
                .collect(),
        )
    }

    pub async fn discover_qwen_voices(
        config_path: &Path,
        input: DiscoverQwenTtsVoicesInput,
    ) -> Result<Vec<TtsVoiceDto>, AppError> {
        let credential = match input.credential.filter(|key| !key.trim().is_empty()) {
            Some(key) => Some(key),
            None => input
                .profile_id
                .as_deref()
                .map(|id| resolve_credential(config_path, id))
                .transpose()?
                .flatten(),
        };
        Ok(CoreTtsService::discover_qwen_voices(
            &input.endpoint,
            &input.model,
            credential.as_deref(),
        )
        .await?
        .into_iter()
        .map(Into::into)
        .collect())
    }
    pub fn get_config(config_path: &Path) -> Result<TtsConfigDto, AppError> {
        config_dto(CoreTtsService::get_config(config_path)?)
    }

    pub async fn discover_models(
        config_path: &Path,
        input: UpsertTtsProviderInput,
    ) -> Result<Vec<String>, AppError> {
        let credential = draft_credential(config_path, &input)?;
        Ok(
            CoreTtsService::discover_models(&input.profile.into_core(), credential.as_deref())
                .await?,
        )
    }

    pub async fn discover_voices(
        config_path: &Path,
        input: UpsertTtsProviderInput,
    ) -> Result<Vec<TtsVoiceDto>, AppError> {
        let credential = draft_credential(config_path, &input)?;
        Ok(
            CoreTtsService::discover_voices(&input.profile.into_core(), credential.as_deref())
                .await?
                .into_iter()
                .map(Into::into)
                .collect(),
        )
    }

    pub async fn test_provider(
        config_path: &Path,
        cache_directory: &Path,
        input: UpsertTtsProviderInput,
        text: String,
        voice_id: String,
    ) -> Result<TtsAudioArtifactDto, AppError> {
        let credential = draft_credential(config_path, &input)?;
        Ok(CoreTtsService::preview_provider(
            input.profile.into_core(),
            cache_directory,
            text,
            voice_id,
            credential.as_deref(),
        )
        .await?
        .into())
    }

    pub async fn save_provider(
        config_path: &Path,
        input: SaveTtsProviderInput,
    ) -> Result<TtsConfigDto, AppError> {
        use my_reader_core::models::{TtsModel, TtsProvider};
        let mut value = input.provider;
        if value.id.is_empty() {
            value.id = Uuid::new_v4().to_string();
        }
        let previous = CoreTtsService::get_config(config_path)?;
        let reference = previous
            .providers
            .iter()
            .find(|p| p.id == value.id)
            .and_then(|p| p.credential_reference.clone())
            .unwrap_or_else(|| credentials::tts_credential_account(&value.id));
        let config = CoreTtsService::save_provider(
            config_path,
            TtsProvider {
                id: value.id,
                name: value.name,
                kind: value.kind.into(),
                endpoint: value.endpoint,
                credential_reference: Some(reference.clone()),
                voices: value.voices,
                voice_names: value.voice_names.unwrap_or_default(),

                model_scoped_voices: value.model_scoped_voices,
                models: value
                    .models
                    .into_iter()
                    .map(|m| TtsModel {
                        id: m.id,
                        model: m.model,

                        response_format: m.response_format.into(),
                        instructions: m.instructions,
                        voices: m.voices,
                        voice_names: m.voice_names.unwrap_or_default(),
                        revision: 1,
                    })
                    .collect(),
            },
        )
        .await?;
        if input.clear_credential {
            credentials::delete_tts_credential(&reference)?;
        } else if let Some(key) = input
            .credential
            .as_deref()
            .map(str::trim)
            .filter(|key| !key.is_empty())
        {
            credentials::save_tts_credential(&reference, key)?;
        }
        config_dto(config)
    }

    pub async fn upsert_profile(
        config_path: &Path,
        input: UpsertTtsProviderInput,
    ) -> Result<TtsConfigDto, AppError> {
        let UpsertTtsProviderInput {
            profile: input_profile,
            credential,
            clear_credential,
        } = input;
        let existing_config = CoreTtsService::get_config(config_path)?;
        let mut profile = input_profile.into_core();
        if profile.id.trim().is_empty() {
            profile.id = Uuid::new_v4().to_string();
        }
        let profile_id = profile.id.clone();
        let existing = existing_config
            .profiles()
            .into_iter()
            .find(|existing| existing.id == profile.id);
        profile.revision = existing.as_ref().map_or(1, |existing| existing.revision);
        profile.credential_reference = existing
            .and_then(|existing| existing.credential_reference.clone())
            .or_else(|| Some(credentials::tts_credential_account(&profile.id)));

        let config = CoreTtsService::save_provider(config_path, profile.into()).await?;
        let persisted = config
            .profiles()
            .into_iter()
            .find(|profile| profile.id == profile_id)
            .ok_or_else(|| AppError::Config("TTS_PROFILE_CONFIG_WRITE_FAILED".into()))?;
        let credential_reference = persisted.credential_reference.as_deref();

        if clear_credential {
            if let Some(reference) = credential_reference {
                credentials::delete_tts_credential(reference)?;
            }
        } else if let Some(credential) = credential
            .as_deref()
            .map(str::trim)
            .filter(|credential| !credential.is_empty())
        {
            let reference = credential_reference
                .ok_or_else(|| AppError::Config("TTS_CREDENTIAL_REFERENCE_MISSING".into()))?;
            credentials::save_tts_credential(reference, credential)?;
        }

        config_dto(config)
    }

    pub async fn remove_profile(
        config_path: &Path,
        profile_id: &str,
    ) -> Result<TtsConfigDto, AppError> {
        let config = CoreTtsService::get_config(config_path)?;
        let credential_reference = config
            .providers
            .into_iter()
            .find(|profile| profile.id == profile_id)
            .and_then(|profile| profile.credential_reference.clone());
        let config = CoreTtsService::delete_provider(config_path, profile_id).await?;
        if let Some(reference) = credential_reference {
            credentials::delete_tts_credential(&reference)?;
        }
        config_dto(config)
    }

    pub fn set_default_engine(
        config_path: &Path,
        engine: TtsEngineSelectionDto,
    ) -> Result<TtsConfigDto, AppError> {
        config_dto(CoreTtsService::set_default_engine(
            config_path,
            engine.into(),
        )?)
    }

    pub fn set_playback_preferences(
        config_path: &Path,
        playback: TtsPlaybackPreferencesDto,
    ) -> Result<TtsConfigDto, AppError> {
        config_dto(CoreTtsService::set_playback_preferences(
            config_path,
            playback.into(),
        )?)
    }

    pub fn set_voice_for_language(
        config_path: &Path,
        language: &str,
        voice: Option<TtsVoiceRefDto>,
    ) -> Result<TtsConfigDto, AppError> {
        config_dto(CoreTtsService::set_voice_for_language(
            config_path,
            language,
            voice.map(Into::into),
        )?)
    }

    pub fn set_archetype_voice(
        config_path: &Path,
        archetype: VoiceArchetypeDto,
        voice: Option<TtsVoiceRefDto>,
    ) -> Result<TtsConfigDto, AppError> {
        config_dto(CoreTtsService::set_archetype_voice(
            config_path,
            archetype.into(),
            voice.map(Into::into),
        )?)
    }

    pub fn provider_capabilities(
        config_path: &Path,
        profile_id: &str,
    ) -> Result<TtsProviderCapabilitiesDto, AppError> {
        Ok(CoreTtsService::provider_capabilities(config_path, profile_id)?.into())
    }

    pub async fn probe_provider(
        config_path: &Path,
        profile_id: &str,
    ) -> Result<TtsProviderCapabilitiesDto, AppError> {
        let credential = resolve_credential(config_path, profile_id)?;
        Ok(
            CoreTtsService::probe_provider(config_path, profile_id, credential.as_deref())
                .await?
                .into(),
        )
    }

    pub async fn list_voices(
        config_path: &Path,
        profile_id: &str,
    ) -> Result<Vec<TtsVoiceDto>, AppError> {
        let credential = resolve_credential(config_path, profile_id)?;
        Ok(
            CoreTtsService::list_voices(config_path, profile_id, credential.as_deref())
                .await?
                .into_iter()
                .map(Into::into)
                .collect(),
        )
    }

    pub async fn synthesize(
        config_path: &Path,
        cache_directory: &Path,
        input: TtsSynthesisInput,
    ) -> Result<TtsAudioArtifactDto, AppError> {
        let credential = resolve_credential(config_path, &input.profile_id)?;
        Ok(CoreTtsService::synthesize(
            config_path,
            cache_directory,
            input.into(),
            credential.as_deref(),
        )
        .await?
        .into())
    }
}

fn resolve_credential(config_path: &Path, profile_id: &str) -> Result<Option<String>, AppError> {
    let config = CoreTtsService::get_config(config_path)?;
    let provider = config
        .providers
        .iter()
        .find(|p| p.id == profile_id || p.models.iter().any(|m| m.id == profile_id))
        .ok_or_else(|| AppError::Config("TTS_PROFILE_NOT_FOUND".into()))?;
    provider
        .credential_reference
        .as_deref()
        .map(credentials::read_tts_credential)
        .transpose()
        .map(Option::flatten)
}

fn config_dto(config: my_reader_core::models::TtsConfig) -> Result<TtsConfigDto, AppError> {
    let profiles = config
        .profiles()
        .into_iter()
        .map(|profile| {
            let has_credential = profile
                .credential_reference
                .as_deref()
                .map(credentials::read_tts_credential)
                .transpose()?
                .flatten()
                .is_some_and(|credential| !credential.trim().is_empty());
            Ok(TtsProviderProfileDto::from_core(profile, has_credential))
        })
        .collect::<Result<Vec<_>, AppError>>()?;
    let providers = config
        .providers
        .into_iter()
        .map(|p| {
            let has_credential = p
                .credential_reference
                .as_deref()
                .map(credentials::read_tts_credential)
                .transpose()?
                .flatten()
                .is_some();
            Ok(TtsProviderDto {
                id: p.id,
                name: p.name,
                kind: p.kind.into(),
                endpoint: p.endpoint,
                voices: p.voices,
                voice_names: Some(p.voice_names),

                model_scoped_voices: p.kind.forces_model_scoped_voices() || p.model_scoped_voices,
                has_credential,
                models: p
                    .models
                    .into_iter()
                    .map(|m| TtsModelDto {
                        id: m.id,
                        model: m.model,

                        response_format: m.response_format.into(),
                        instructions: m.instructions,
                        voices: m.voices,
                        voice_names: Some(m.voice_names),
                    })
                    .collect(),
            })
        })
        .collect::<Result<_, AppError>>()?;
    Ok(TtsConfigDto {
        providers,
        schema_version: config.schema_version,
        default_engine: config.default_engine.into(),
        profiles,
        voice_by_language: config
            .voice_by_language
            .into_iter()
            .map(|(language, voice)| (language, voice.into()))
            .collect(),
        archetype_voices: Some(
            config
                .archetype_voices
                .into_iter()
                .map(|(archetype, voice)| (archetype.into(), voice.into()))
                .collect(),
        ),
        playback: config.playback.into(),
    })
}

impl TtsProviderProfileInput {
    fn into_core(self) -> my_reader_core::models::TtsProviderProfile {
        my_reader_core::models::TtsProviderProfile {
            id: self.id,
            name: self.name,
            kind: self.kind.into(),
            endpoint: self.endpoint,
            model: self.model,
            credential_reference: None,
            options: self.options.into(),
            voice_names: BTreeMap::new(),
            revision: 1,
        }
    }
}

impl TtsProviderProfileDto {
    fn from_core(
        profile: my_reader_core::models::TtsProviderProfile,
        has_credential: bool,
    ) -> Self {
        Self {
            id: profile.id,
            name: profile.name,
            kind: profile.kind.into(),
            endpoint: profile.endpoint,
            model: profile.model,
            options: profile.options.into(),
            revision: profile.revision,
            has_credential,
            voice_names: Some(profile.voice_names),
        }
    }
}

impl From<VoiceArchetypeDto> for my_reader_core::models::VoiceArchetype {
    fn from(value: VoiceArchetypeDto) -> Self {
        match value {
            VoiceArchetypeDto::ChildMale => Self::ChildMale,
            VoiceArchetypeDto::ChildFemale => Self::ChildFemale,
            VoiceArchetypeDto::YouthMale => Self::YouthMale,
            VoiceArchetypeDto::YouthFemale => Self::YouthFemale,
            VoiceArchetypeDto::AdultMale => Self::AdultMale,
            VoiceArchetypeDto::AdultFemale => Self::AdultFemale,
            VoiceArchetypeDto::ElderMale => Self::ElderMale,
            VoiceArchetypeDto::ElderFemale => Self::ElderFemale,
        }
    }
}

impl From<my_reader_core::models::VoiceArchetype> for VoiceArchetypeDto {
    fn from(value: my_reader_core::models::VoiceArchetype) -> Self {
        match value {
            my_reader_core::models::VoiceArchetype::ChildMale => Self::ChildMale,
            my_reader_core::models::VoiceArchetype::ChildFemale => Self::ChildFemale,
            my_reader_core::models::VoiceArchetype::YouthMale => Self::YouthMale,
            my_reader_core::models::VoiceArchetype::YouthFemale => Self::YouthFemale,
            my_reader_core::models::VoiceArchetype::AdultMale => Self::AdultMale,
            my_reader_core::models::VoiceArchetype::AdultFemale => Self::AdultFemale,
            my_reader_core::models::VoiceArchetype::ElderMale => Self::ElderMale,
            my_reader_core::models::VoiceArchetype::ElderFemale => Self::ElderFemale,
        }
    }
}

impl From<TtsEngineSelectionDto> for my_reader_core::models::TtsEngineSelection {
    fn from(value: TtsEngineSelectionDto) -> Self {
        match value {
            TtsEngineSelectionDto::System => Self::System,
            TtsEngineSelectionDto::Provider { profile_id } => Self::Provider { profile_id },
        }
    }
}

impl From<my_reader_core::models::TtsEngineSelection> for TtsEngineSelectionDto {
    fn from(value: my_reader_core::models::TtsEngineSelection) -> Self {
        match value {
            my_reader_core::models::TtsEngineSelection::System => Self::System,
            my_reader_core::models::TtsEngineSelection::Provider { profile_id } => {
                Self::Provider { profile_id }
            }
        }
    }
}

impl From<TtsProviderKindDto> for my_reader_core::models::TtsProviderKind {
    fn from(value: TtsProviderKindDto) -> Self {
        match value {
            TtsProviderKindDto::OpenAiCompatible => Self::OpenAiCompatible,
            TtsProviderKindDto::Qwen => Self::Qwen,
            TtsProviderKindDto::MiniMax => Self::MiniMax,
            TtsProviderKindDto::Volcengine => Self::Volcengine,
            TtsProviderKindDto::ElevenLabs => Self::ElevenLabs,
            TtsProviderKindDto::FishAudio => Self::FishAudio,
            TtsProviderKindDto::Gemini => Self::Gemini,
        }
    }
}

impl From<my_reader_core::models::TtsProviderKind> for TtsProviderKindDto {
    fn from(value: my_reader_core::models::TtsProviderKind) -> Self {
        match value {
            my_reader_core::models::TtsProviderKind::OpenAiCompatible => Self::OpenAiCompatible,
            my_reader_core::models::TtsProviderKind::Qwen => Self::Qwen,
            my_reader_core::models::TtsProviderKind::MiniMax => Self::MiniMax,
            my_reader_core::models::TtsProviderKind::Volcengine => Self::Volcengine,
            my_reader_core::models::TtsProviderKind::ElevenLabs => Self::ElevenLabs,
            my_reader_core::models::TtsProviderKind::FishAudio => Self::FishAudio,
            my_reader_core::models::TtsProviderKind::Gemini => Self::Gemini,
        }
    }
}

impl From<TtsAudioFormatDto> for my_reader_core::models::TtsAudioFormat {
    fn from(value: TtsAudioFormatDto) -> Self {
        match value {
            TtsAudioFormatDto::Mp3 => Self::Mp3,
            TtsAudioFormatDto::Opus => Self::Opus,
            TtsAudioFormatDto::Aac => Self::Aac,
            TtsAudioFormatDto::Flac => Self::Flac,
            TtsAudioFormatDto::Wav => Self::Wav,
        }
    }
}

impl From<my_reader_core::models::TtsAudioFormat> for TtsAudioFormatDto {
    fn from(value: my_reader_core::models::TtsAudioFormat) -> Self {
        match value {
            my_reader_core::models::TtsAudioFormat::Mp3 => Self::Mp3,
            my_reader_core::models::TtsAudioFormat::Opus => Self::Opus,
            my_reader_core::models::TtsAudioFormat::Aac => Self::Aac,
            my_reader_core::models::TtsAudioFormat::Flac => Self::Flac,
            my_reader_core::models::TtsAudioFormat::Wav => Self::Wav,
        }
    }
}

impl From<TtsProviderOptionsDto> for my_reader_core::models::TtsProviderOptions {
    fn from(value: TtsProviderOptionsDto) -> Self {
        Self {
            kind: value.kind.into(),
            response_format: value.response_format.into(),
            instructions: value.instructions,
            voices: value.voices,
        }
    }
}

impl From<my_reader_core::models::TtsProviderOptions> for TtsProviderOptionsDto {
    fn from(value: my_reader_core::models::TtsProviderOptions) -> Self {
        Self {
            kind: value.kind.into(),
            response_format: value.response_format.into(),
            instructions: value.instructions,
            voices: value.voices,
        }
    }
}

impl From<TtsPlaybackPreferencesDto> for my_reader_core::models::TtsPlaybackPreferences {
    fn from(value: TtsPlaybackPreferencesDto) -> Self {
        Self {
            speed: value.speed,
            pitch: value.pitch,
            skip_page_breaks: value.skip_page_breaks,
            skip_footnotes: value.skip_footnotes,
            announce_context: value.announce_context,
        }
    }
}

impl From<my_reader_core::models::TtsPlaybackPreferences> for TtsPlaybackPreferencesDto {
    fn from(value: my_reader_core::models::TtsPlaybackPreferences) -> Self {
        Self {
            speed: value.speed,
            pitch: value.pitch,
            skip_page_breaks: value.skip_page_breaks,
            skip_footnotes: value.skip_footnotes,
            announce_context: value.announce_context,
        }
    }
}

impl From<TtsVoiceRefDto> for my_reader_core::models::TtsVoiceRef {
    fn from(value: TtsVoiceRefDto) -> Self {
        match value {
            TtsVoiceRefDto::System { voice_id } => Self::System { voice_id },
            TtsVoiceRefDto::Provider {
                profile_id,
                voice_id,
            } => Self::Provider {
                profile_id,
                voice_id,
            },
        }
    }
}

impl From<my_reader_core::models::TtsVoiceRef> for TtsVoiceRefDto {
    fn from(value: my_reader_core::models::TtsVoiceRef) -> Self {
        match value {
            my_reader_core::models::TtsVoiceRef::System { voice_id } => Self::System { voice_id },
            my_reader_core::models::TtsVoiceRef::Provider {
                profile_id,
                voice_id,
            } => Self::Provider {
                profile_id,
                voice_id,
            },
        }
    }
}

impl From<my_reader_core::models::TtsProviderCapabilities> for TtsProviderCapabilitiesDto {
    fn from(value: my_reader_core::models::TtsProviderCapabilities) -> Self {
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

impl From<my_reader_core::models::TtsVoice> for TtsVoiceDto {
    fn from(value: my_reader_core::models::TtsVoice) -> Self {
        Self {
            id: value.id,
            name: value.name,
            language: value.language,
            gender: value.gender,
        }
    }
}

impl From<TtsCachePolicyDto> for my_reader_core::models::TtsCachePolicy {
    fn from(value: TtsCachePolicyDto) -> Self {
        match value {
            TtsCachePolicyDto::Use => Self::Use,
            TtsCachePolicyDto::Refresh => Self::Refresh,
            TtsCachePolicyDto::Bypass => Self::Bypass,
        }
    }
}

impl From<TtsSynthesisInput> for my_reader_core::models::TtsSynthesisRequest {
    fn from(value: TtsSynthesisInput) -> Self {
        Self {
            profile_id: value.profile_id,
            text: value.text,
            language: value.language,
            voice_id: value.voice_id,
            instructions: value.instructions,
            speed: value.speed,
            pitch: value.pitch,
            accepted_mime_types: value.accepted_mime_types,
            cache_policy: value.cache_policy.into(),
        }
    }
}

impl From<my_reader_core::models::TtsAudioArtifact> for TtsAudioArtifactDto {
    fn from(value: my_reader_core::models::TtsAudioArtifact) -> Self {
        Self {
            path: value.path,
            mime_type: value.mime_type,
            duration_ms: value.duration_ms,
            synthesis_ms: value.synthesis_ms,
            timings: value.timings.into_iter().map(Into::into).collect(),
            cache_key: value.cache_key,
            playback_rate: value.playback_rate,
        }
    }
}

impl From<my_reader_core::models::TtsTiming> for TtsTimingDto {
    fn from(value: my_reader_core::models::TtsTiming) -> Self {
        Self {
            start_utf16: value.start_utf16,
            end_utf16: value.end_utf16,
            start_ms: value.start_ms,
            end_ms: value.end_ms,
        }
    }
}

fn draft_credential(
    config_path: &Path,
    input: &UpsertTtsProviderInput,
) -> Result<Option<String>, AppError> {
    if input.clear_credential {
        return Ok(None);
    }
    if let Some(value) = input
        .credential
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        return Ok(Some(value.to_owned()));
    }
    if !input.profile.id.is_empty() {
        resolve_credential(config_path, &input.profile.id)
    } else {
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::credentials::test_support::{use_test_backend, MemoryBackend};

    fn openai_input(credential: Option<&str>) -> UpsertTtsProviderInput {
        UpsertTtsProviderInput {
            profile: TtsProviderProfileInput {
                id: "openai".into(),
                name: "OpenAI".into(),
                kind: TtsProviderKindDto::OpenAiCompatible,
                endpoint: "https://api.openai.com/v1".into(),
                model: Some("gpt-4o-mini-tts".into()),
                options: TtsProviderOptionsDto {
                    kind: TtsProviderKindDto::OpenAiCompatible,
                    response_format: TtsAudioFormatDto::Mp3,
                    instructions: None,
                    voices: vec!["reader-voice".into()],
                },
            },
            credential: credential.map(Into::into),
            clear_credential: false,
        }
    }

    #[tokio::test]
    async fn should_persist_profile_without_writing_secret_to_config() {
        let _guard = use_test_backend(MemoryBackend::default());
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");

        let config =
            DesktopTtsService::upsert_profile(&config_path, openai_input(Some("desktop-secret")))
                .await
                .unwrap();

        assert!(config.profiles[0].has_credential);
        assert_eq!(config.profiles[0].id, "openai");
        let persisted = std::fs::read_to_string(config_path).unwrap();
        assert!(persisted.contains("tts-provider-openai"));
        assert!(!persisted.contains("desktop-secret"));
        assert_eq!(
            credentials::read_tts_credential("tts-provider-openai").unwrap(),
            Some("desktop-secret".into())
        );
    }

    #[tokio::test]
    async fn should_delete_keyring_credential_with_profile() {
        let _guard = use_test_backend(MemoryBackend::default());
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        DesktopTtsService::upsert_profile(&config_path, openai_input(Some("secret")))
            .await
            .unwrap();

        let config = DesktopTtsService::remove_profile(&config_path, "openai")
            .await
            .unwrap();

        assert!(config.profiles.is_empty());
        assert_eq!(
            credentials::read_tts_credential("tts-provider-openai").unwrap(),
            None
        );
    }
}
