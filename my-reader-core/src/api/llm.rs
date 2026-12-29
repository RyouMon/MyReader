pub use crate::services::llm::LlmService;

/// Model settings shared by both clients. The service owns the stored revision.
#[cfg_attr(feature = "mobile-bindings", derive(uniffi::Record))]
#[cfg_attr(feature = "desktop-bindings", derive(specta::Type))]
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename = "LlmModelDto", rename_all = "camelCase")]
pub struct LlmModel {
    pub id: String,
    pub model: String,
    #[serde(default)]
    pub max_output_tokens: Option<u32>,
    pub context_window: u32,
}

impl From<crate::models::LlmModel> for LlmModel {
    fn from(value: crate::models::LlmModel) -> Self {
        Self {
            id: value.id,
            model: value.model,
            max_output_tokens: value.max_output_tokens,
            context_window: value.context_window,
        }
    }
}

impl From<LlmModel> for crate::models::LlmModel {
    fn from(value: LlmModel) -> Self {
        Self {
            id: value.id,
            model: value.model,
            max_output_tokens: value.max_output_tokens,
            context_window: value.context_window,
            revision: 0,
        }
    }
}
