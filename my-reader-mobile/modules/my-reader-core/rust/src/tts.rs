use std::collections::HashMap;

use my_reader_core::api::tts::{TtsModel as ClientTtsModel, TtsVoiceNames};
use my_reader_core::models::{
    TtsAudioFormat, TtsCachePolicy, TtsConfig as CoreTtsConfig, TtsEngineSelection,
    TtsProviderKind, TtsProviderOptions, TtsProviderProfile as CoreProviderProfile, TtsVoiceRef,
    VoiceArchetype,
};

pub use my_reader_core::models::{TtsPlaybackPreferences as TtsPlayback, TtsVoice};

use crate::CoreFfiError;

my_reader_bindings::mobile_service! {
    "services/tts.rs";
    my_reader_core::api::tts::TtsService;
    direct TtsVoice, TtsProviderCapabilities;
    map TtsEngineSelection => TtsEngine;
    tts_qwen_models = qwen_models;
    tts_discover_qwen_voices = discover_qwen_voices;
    tts_set_default_engine = set_default_engine;
    map TtsVoiceRef => TtsLanguageVoice;
    tts_set_voice = set_voice_for_language;
    map TtsVoiceRef => TtsArchetypeVoice;
    map VoiceArchetype => String via parse_voice_archetype;
    tts_set_archetype_voice = set_archetype_voice;
    tts_probe_provider = probe_provider;
    tts_test_provider = test_provider;
    tts_discover_models = discover_models;
    tts_discover_voices = discover_voices;
    tts_preview_provider = preview_provider;
    tts_list_voices = list_voices;
    tts_synthesize = synthesize;
}

my_reader_bindings::mobile_service! {
    "services/tts/usage.rs";
    my_reader_core::api::tts::TtsService;
    tts_save_provider = save_provider;
    map TtsProvider => TtsProviderProfile;
    tts_upsert_profile = save_provider(provider => profile);
    tts_remove_profile = delete_provider(provider_id => profile_id);
}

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

my_reader_bindings::mobile_records! {
    "api/tts.rs";
    direct TtsVoiceNames;
    map TtsAudioFormat => String via parse_audio_format;
    both TtsModel = my_reader_core::api::tts::TtsModel;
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
                .map(|model| ClientTtsModel::try_from(model).map(Into::into))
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
                .map(|model| ClientTtsModel::from(model).into())
                .collect(),
        }
    }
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

my_reader_bindings::mobile_records! {
    "models/tts.rs";
    direct TtsVoice;
    map TtsAudioFormat => String;
    map TtsCachePolicy => String via parse_cache_policy;
    input TtsSynthesisRequest;
    output QwenTtsModel;
    output TtsAudioArtifact;
    output TtsTiming;
}

impl TryFrom<TtsProviderProfile> for my_reader_core::models::TtsProvider {
    type Error = CoreFfiError;
    fn try_from(value: TtsProviderProfile) -> Result<Self, Self::Error> {
        Ok(CoreProviderProfile::try_from(value)?.into())
    }
}

fn parse_voice_archetype(value: String) -> Result<VoiceArchetype, CoreFfiError> {
    VoiceArchetype::parse(&value)
        .ok_or_else(|| invalid(format!("Unsupported TTS voice archetype: {value}")))
}

my_reader_bindings::config_queries!(mobile tts);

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
            playback: value.playback,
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
                value
                    .response_format
                    .unwrap_or_else(|| default_format.into()),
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

fn provider_kind(kind: TtsProviderKind) -> &'static str {
    kind.as_str()
}

fn parse_provider_kind(value: &str) -> Result<TtsProviderKind, CoreFfiError> {
    serde_json::from_value(value.into())
        .map_err(|_| invalid(format!("Unsupported TTS provider: {value}")))
}

fn parse_audio_format(value: String) -> Result<TtsAudioFormat, CoreFfiError> {
    serde_json::from_value(value.as_str().into())
        .map_err(|_| invalid(format!("Unsupported TTS audio format: {value}")))
}

fn parse_cache_policy(value: String) -> Result<TtsCachePolicy, CoreFfiError> {
    serde_json::from_value(value.as_str().into())
        .map_err(|_| invalid(format!("Unsupported TTS cache policy: {value}")))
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
    use my_reader_core::api::tts::TtsService;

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

        let capabilities = tts_provider_capabilities(path_str.clone(), "m1".into())
            .await
            .unwrap();
        assert!(capabilities.voice_discovery);
        assert!(matches!(
            tts_provider_capabilities(path_str.clone(), "missing".into()).await,
            Err(CoreFfiError::NotFound(_))
        ));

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
