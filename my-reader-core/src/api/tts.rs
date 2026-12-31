pub use crate::services::tts::TtsService;

pub type TtsVoiceNames = std::collections::HashMap<String, String>;

/// Both clients edit voice names and model options. Revision belongs to the service.
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename = "TtsModelDto", rename_all = "camelCase")]
pub struct TtsModel {
    pub id: String,
    pub model: String,
    pub response_format: crate::models::TtsAudioFormat,
    pub instructions: Option<String>,
    pub voices: Vec<String>,
    #[serde(default)]
    pub voice_names: Option<TtsVoiceNames>,
}

impl From<crate::models::TtsModel> for TtsModel {
    fn from(value: crate::models::TtsModel) -> Self {
        Self {
            id: value.id,
            model: value.model,
            response_format: value.response_format,
            instructions: value.instructions,
            voices: value.voices,
            voice_names: Some(value.voice_names.into_iter().collect()),
        }
    }
}

impl From<TtsModel> for crate::models::TtsModel {
    fn from(value: TtsModel) -> Self {
        Self {
            id: value.id,
            model: value.model,
            response_format: value.response_format,
            instructions: value.instructions,
            voices: value.voices,
            voice_names: value.voice_names.unwrap_or_default().into_iter().collect(),
            revision: 1,
        }
    }
}
