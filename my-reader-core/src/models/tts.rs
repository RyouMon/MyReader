use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub const TTS_CONFIG_SCHEMA_VERSION: u32 = 2;

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "VoiceArchetypeDto"))]
#[serde(rename_all = "camelCase")]
pub enum VoiceArchetype {
    ChildMale,
    ChildFemale,
    YouthMale,
    YouthFemale,
    AdultMale,
    AdultFemale,
    ElderMale,
    ElderFemale,
}

impl VoiceArchetype {
    pub const ALL: [Self; 8] = [
        Self::ChildMale,
        Self::ChildFemale,
        Self::YouthMale,
        Self::YouthFemale,
        Self::AdultMale,
        Self::AdultFemale,
        Self::ElderMale,
        Self::ElderFemale,
    ];

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::ChildMale => "childMale",
            Self::ChildFemale => "childFemale",
            Self::YouthMale => "youthMale",
            Self::YouthFemale => "youthFemale",
            Self::AdultMale => "adultMale",
            Self::AdultFemale => "adultFemale",
            Self::ElderMale => "elderMale",
            Self::ElderFemale => "elderFemale",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim() {
            "childMale" => Some(Self::ChildMale),
            "childFemale" => Some(Self::ChildFemale),
            "youthMale" => Some(Self::YouthMale),
            "youthFemale" => Some(Self::YouthFemale),
            "adultMale" => Some(Self::AdultMale),
            "adultFemale" => Some(Self::AdultFemale),
            "elderMale" => Some(Self::ElderMale),
            "elderFemale" => Some(Self::ElderFemale),
            _ => None,
        }
    }

    pub const fn profile_hint(self) -> &'static str {
        match self {
            Self::ChildMale => "boy / male child (~0-12)",
            Self::ChildFemale => "girl / female child (~0-12)",
            Self::YouthMale => "teen / young male (~13-22)",
            Self::YouthFemale => "teen / young female (~13-22)",
            Self::AdultMale => "adult male (~23-55)",
            Self::AdultFemale => "adult female (~23-55)",
            Self::ElderMale => "elderly male (56+)",
            Self::ElderFemale => "elderly female (56+)",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", from = "TtsConfigWire")]
pub struct TtsConfig {
    #[serde(default = "default_tts_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub default_engine: TtsEngineSelection,
    #[serde(default)]
    pub providers: Vec<TtsProvider>,
    #[serde(default)]
    pub voice_by_language: BTreeMap<String, TtsVoiceRef>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub archetype_voices: BTreeMap<VoiceArchetype, TtsVoiceRef>,
    #[serde(default)]
    pub playback: TtsPlaybackPreferences,
}

impl Default for TtsConfig {
    fn default() -> Self {
        Self {
            schema_version: TTS_CONFIG_SCHEMA_VERSION,
            default_engine: TtsEngineSelection::System,
            providers: Vec::new(),
            voice_by_language: BTreeMap::new(),
            archetype_voices: BTreeMap::new(),
            playback: TtsPlaybackPreferences::default(),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TtsConfigWire {
    #[serde(default = "default_tts_schema_version")]
    schema_version: u32,
    providers: Option<Vec<TtsProvider>>,
    #[serde(default)]
    profiles: Vec<TtsProviderProfile>,
    #[serde(default)]
    default_engine: TtsEngineSelection,
    #[serde(default)]
    voice_by_language: BTreeMap<String, TtsVoiceRef>,
    #[serde(default)]
    archetype_voices: BTreeMap<VoiceArchetype, TtsVoiceRef>,
    #[serde(default)]
    playback: TtsPlaybackPreferences,
}

impl From<TtsConfigWire> for TtsConfig {
    fn from(value: TtsConfigWire) -> Self {
        let mut providers = value
            .providers
            .unwrap_or_else(|| value.profiles.into_iter().map(Into::into).collect());
        for provider in &mut providers {
            provider.model_scoped_voices |= provider.kind.forces_model_scoped_voices();
        }
        Self {
            schema_version: if value.schema_version == 1 {
                TTS_CONFIG_SCHEMA_VERSION
            } else {
                value.schema_version
            },
            providers,
            default_engine: value.default_engine,
            voice_by_language: value.voice_by_language,
            archetype_voices: value.archetype_voices,
            playback: value.playback,
        }
    }
}

impl TtsConfig {
    /// Resolved models for playback; never persisted as a second source of configuration.
    pub fn profiles(&self) -> Vec<TtsProviderProfile> {
        self.providers
            .iter()
            .flat_map(TtsProvider::profiles)
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsProvider {
    pub id: String,
    pub name: String,
    pub kind: TtsProviderKind,
    pub endpoint: String,
    #[serde(default)]
    pub credential_reference: Option<String>,
    #[serde(default)]
    pub model_scoped_voices: bool,
    /// Shared voices when model-scoped voices are disabled.
    #[serde(default)]
    pub voices: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub voice_names: BTreeMap<String, String>,
    pub models: Vec<TtsModel>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsModel {
    pub id: String,
    pub model: String,
    pub response_format: TtsAudioFormat,
    #[serde(default)]
    pub instructions: Option<String>,
    /// Voices for this model when model-scoped voices are enabled.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub voices: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub voice_names: BTreeMap<String, String>,
    #[serde(default = "initial_profile_revision")]
    pub revision: u64,
}

impl TtsProvider {
    pub fn profiles(&self) -> Vec<TtsProviderProfile> {
        let model_scoped = self.model_scoped_voices || self.kind.forces_model_scoped_voices();
        self.models
            .iter()
            .map(|model| {
                let options = TtsProviderOptions {
                    kind: self.kind,
                    response_format: model.response_format,
                    instructions: model.instructions.clone(),
                    voices: if model_scoped {
                        model.voices.clone()
                    } else {
                        self.voices.clone()
                    },
                };
                TtsProviderProfile {
                    id: model.id.clone(),
                    name: self.name.clone(),
                    kind: self.kind,
                    endpoint: self.endpoint.clone(),
                    model: Some(model.model.clone()),
                    credential_reference: self.credential_reference.clone(),
                    voice_names: if model_scoped {
                        model.voice_names.clone()
                    } else {
                        self.voice_names.clone()
                    },
                    options,
                    revision: model.revision,
                }
            })
            .collect()
    }
}

impl From<TtsProviderProfile> for TtsProvider {
    fn from(profile: TtsProviderProfile) -> Self {
        let model_scoped = profile.kind.forces_model_scoped_voices();
        let TtsProviderOptions {
            response_format,
            instructions,
            voices,
            ..
        } = profile.options;
        Self {
            id: profile.id.clone(),
            name: profile.name,
            kind: profile.kind,
            endpoint: profile.endpoint,
            credential_reference: profile.credential_reference,
            model_scoped_voices: model_scoped,
            voice_names: if model_scoped {
                BTreeMap::new()
            } else {
                profile.voice_names.clone()
            },
            voices: if model_scoped { vec![] } else { voices.clone() },
            models: vec![TtsModel {
                id: profile.id,
                model: profile.model.unwrap_or_default(),
                response_format,
                instructions,
                revision: profile.revision,
                voice_names: if model_scoped {
                    profile.voice_names
                } else {
                    BTreeMap::new()
                },
                voices: if model_scoped { voices } else { vec![] },
            }],
        }
    }
}

fn default_tts_schema_version() -> u32 {
    TTS_CONFIG_SCHEMA_VERSION
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsEngineSelectionDto"))]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TtsEngineSelection {
    #[default]
    System,
    Provider {
        profile_id: String,
    },
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsProviderKindDto"))]
#[serde(rename_all = "camelCase")]
pub enum TtsProviderKind {
    OpenAiCompatible,
    Qwen,
    MiniMax,
    Volcengine,
    ElevenLabs,
    FishAudio,
    Gemini,
}

impl TtsProviderKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::OpenAiCompatible => "openAiCompatible",
            Self::Qwen => "qwen",
            Self::MiniMax => "miniMax",
            Self::Volcengine => "volcengine",
            Self::ElevenLabs => "elevenLabs",
            Self::FishAudio => "fishAudio",
            Self::Gemini => "gemini",
        }
    }

    pub const fn default_name(self) -> &'static str {
        match self {
            Self::OpenAiCompatible => "OpenAI",
            Self::Qwen => "Qwen",
            Self::MiniMax => "MiniMax",
            Self::Volcengine => "Volcengine",
            Self::ElevenLabs => "ElevenLabs",
            Self::FishAudio => "Fish Audio",
            Self::Gemini => "Google Gemini",
        }
    }

    pub const fn default_endpoint(self) -> &'static str {
        match self {
            Self::OpenAiCompatible => "https://api.openai.com/v1",
            Self::Qwen => "",
            Self::MiniMax => "https://api.minimaxi.com",
            Self::Volcengine => "https://openspeech.bytedance.com/api/v3/tts/unidirectional",
            Self::ElevenLabs => "https://api.elevenlabs.io",
            Self::FishAudio => "https://api.fish.audio",
            Self::Gemini => "https://generativelanguage.googleapis.com",
        }
    }

    pub const fn default_model(self) -> Option<&'static str> {
        match self {
            Self::OpenAiCompatible => Some("gpt-4o-mini-tts"),
            Self::Qwen => None,
            Self::MiniMax => Some("speech-2.8-turbo"),
            Self::Volcengine => Some("seed-tts-2.0"),
            Self::ElevenLabs => Some("eleven_multilingual_v2"),
            Self::FishAudio => Some("s2.1-pro-free"),
            Self::Gemini => Some("gemini-2.5-flash-preview-tts"),
        }
    }

    pub const fn forces_model_scoped_voices(self) -> bool {
        matches!(self, Self::Qwen | Self::Volcengine)
    }

    pub const fn supports_websocket(self) -> bool {
        matches!(self, Self::Qwen)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsProviderProfile {
    pub id: String,
    pub name: String,
    pub kind: TtsProviderKind,
    pub endpoint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credential_reference: Option<String>,
    pub options: TtsProviderOptions,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub voice_names: BTreeMap<String, String>,
    #[serde(default = "initial_profile_revision")]
    pub revision: u64,
}

fn default_skip_page_breaks() -> bool {
    true
}

fn initial_profile_revision() -> u64 {
    1
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsProviderOptionsDto"))]
#[serde(rename_all = "camelCase")]
pub struct TtsProviderOptions {
    pub kind: TtsProviderKind,
    #[serde(default)]
    pub response_format: TtsAudioFormat,
    #[serde(default)]
    pub instructions: Option<String>,
    #[serde(default)]
    pub voices: Vec<String>,
}

impl TtsProviderOptions {
    pub fn kind(&self) -> TtsProviderKind {
        self.kind
    }

    pub fn voices(&self) -> &[String] {
        &self.voices
    }
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "QwenTtsModelDto"))]
#[serde(rename_all = "camelCase")]
pub struct QwenTtsModel {
    pub id: String,
    pub supports_instructions: bool,
    pub voice_discovery: bool,
    pub audio_formats: Vec<TtsAudioFormat>,
    pub voices: Vec<TtsVoice>,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsAudioFormatDto"))]
#[serde(rename_all = "lowercase")]
pub enum TtsAudioFormat {
    #[default]
    Mp3,
    Opus,
    Aac,
    Flac,
    Wav,
}

#[cfg(feature = "mobile-bindings")]
uniffi::custom_type!(TtsAudioFormat, String, {
    try_lift: |tag| Ok(serde_json::from_value(tag.into())?),
});

impl From<TtsAudioFormat> for String {
    fn from(format: TtsAudioFormat) -> Self {
        format.as_str().into()
    }
}

impl TtsAudioFormat {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Mp3 => "mp3",
            Self::Opus => "opus",
            Self::Aac => "aac",
            Self::Flac => "flac",
            Self::Wav => "wav",
        }
    }

    pub const fn mime_type(self) -> &'static str {
        match self {
            Self::Mp3 => "audio/mpeg",
            Self::Opus => "audio/ogg",
            Self::Aac => "audio/aac",
            Self::Flac => "audio/flac",
            Self::Wav => "audio/wav",
        }
    }
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[cfg_attr(feature = "mobile-bindings", uniffi(name = "TtsPlayback"))]
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(
    feature = "desktop-bindings",
    serde(rename = "TtsPlaybackPreferencesDto")
)]
#[serde(rename_all = "camelCase")]
pub struct TtsPlaybackPreferences {
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default = "default_pitch")]
    pub pitch: f64,
    #[serde(default = "default_skip_page_breaks")]
    pub skip_page_breaks: bool,
    #[serde(default)]
    pub skip_footnotes: bool,
    #[serde(default)]
    pub announce_context: bool,
}

impl Default for TtsPlaybackPreferences {
    fn default() -> Self {
        Self {
            speed: default_speed(),
            pitch: default_pitch(),
            skip_page_breaks: true,
            skip_footnotes: false,
            announce_context: false,
        }
    }
}

fn default_speed() -> f64 {
    1.0
}

fn default_pitch() -> f64 {
    1.0
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsVoiceRefDto"))]
#[serde(
    tag = "engine",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TtsVoiceRef {
    System {
        voice_id: String,
    },
    Provider {
        profile_id: String,
        voice_id: String,
    },
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsCachePolicyDto"))]
#[serde(rename_all = "camelCase")]
pub enum TtsCachePolicy {
    #[default]
    Use,
    Refresh,
    Bypass,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsSynthesisInput"))]
#[serde(rename_all = "camelCase")]
pub struct TtsSynthesisRequest {
    pub profile_id: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    pub voice_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instructions: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pitch: Option<f64>,
    #[serde(default)]
    pub accepted_mime_types: Vec<String>,
    #[serde(default)]
    pub cache_policy: TtsCachePolicy,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsAudioArtifactDto"))]
#[serde(rename_all = "camelCase")]
pub struct TtsAudioArtifact {
    pub path: String,
    pub mime_type: String,
    #[serde(default)]
    pub duration_ms: Option<u64>,
    /// Present only for an actual provider request, never for a cache hit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub synthesis_ms: Option<u64>,
    #[serde(default)]
    pub timings: Vec<TtsTiming>,
    #[serde(default)]
    pub cache_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub playback_rate: Option<f64>,
}

#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsTimingDto"))]
#[serde(rename_all = "camelCase")]
pub struct TtsTiming {
    pub start_utf16: u32,
    pub end_utf16: u32,
    pub start_ms: u64,
    pub end_ms: u64,
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "desktop-bindings", serde(rename = "TtsVoiceDto"))]
#[serde(rename_all = "camelCase")]
pub struct TtsVoice {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    pub language: String,
    #[serde(default)]
    pub gender: Option<String>,
}

#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(
    feature = "desktop-bindings",
    serde(rename = "TtsProviderCapabilitiesDto")
)]
#[serde(rename_all = "camelCase")]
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn should_default_to_private_system_tts() {
        let config = TtsConfig::default();

        assert_eq!(config.default_engine, TtsEngineSelection::System);
        assert!(config.profiles().is_empty());
        assert_eq!(config.playback.speed, 1.0);
        assert!(config.playback.skip_page_breaks);
    }

    #[test]
    fn should_round_trip_provider_profile_without_secret_material() {
        let profile = TtsProviderProfile {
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
            revision: 1,
        };

        let json = serde_json::to_value(&profile).unwrap();

        assert_eq!(json["kind"], "openAiCompatible");
        assert_eq!(json["options"]["kind"], "openAiCompatible");
        assert_eq!(json["credentialReference"], "tts:openai:api-key");
        assert!(json["options"].get("defaultVoice").is_none());
        assert!(json.get("apiKey").is_none());
        assert_eq!(
            serde_json::from_value::<TtsProviderProfile>(json).unwrap(),
            profile
        );
    }
}
