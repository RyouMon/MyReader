use crate::CoreFfiError;
use my_reader_core::models as core;
pub use my_reader_core::{api::llm::LlmModel, models::LlmCredential};

my_reader_bindings::config_queries!(mobile llm);

my_reader_bindings::mobile_service! {
    "services/llm.rs";
    my_reader_core::api::llm::LlmService;
    llm_save_provider = upsert_provider(path => config_path);
    llm_upsert_profile = upsert_profile(path => config_path);
    llm_remove_profile = remove_profile(path => config_path, id => profile_id);
    llm_list_models = list_models;
    llm_probe = probe;
}

my_reader_bindings::mobile_records! {
    "models/llm.rs";
    map LlmProtocol => String via parse_protocol;
    both LlmProvider;
    both LlmProviderProfile;
}

fn parse_protocol(value: String) -> Result<core::LlmProtocol, CoreFfiError> {
    serde_json::from_value(value.into())
        .map_err(|_| CoreFfiError::Config("LLM_PROTOCOL_INVALID".into()))
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct LlmConfig {
    pub providers: Vec<LlmProvider>,
    pub profiles: Vec<LlmProviderProfile>,
    pub default_profile_id: Option<String>,
}

impl From<core::LlmConfig> for LlmConfig {
    fn from(value: core::LlmConfig) -> Self {
        Self {
            profiles: value.profiles().into_iter().map(Into::into).collect(),
            providers: value.providers.into_iter().map(Into::into).collect(),
            default_profile_id: value.default_profile_id,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use my_reader_core::api::llm::LlmService;
    use std::path::Path;

    #[tokio::test]
    async fn profile_round_trip_preserves_reference_and_rejects_unknown_protocol() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory
            .path()
            .join("config.json")
            .to_str()
            .unwrap()
            .to_owned();
        assert!(llm_get_config(path.clone())
            .await
            .unwrap()
            .profiles
            .is_empty());
        let mut profile = LlmProviderProfile {
            id: "p".into(),
            name: "Local".into(),
            protocol: "responses".into(),
            endpoint: "http://127.0.0.1:1/v1".into(),
            model: "m".into(),
            context_window: 32768,
            max_output_tokens: Some(1024),
            credential_reference: Some("secure-key-reference".into()),
            revision: 0,
        };
        let saved = llm_upsert_profile(path.clone(), profile.clone())
            .await
            .unwrap();
        assert_eq!(saved.profiles[0].protocol, "responses");
        assert_eq!(
            saved.profiles[0].credential_reference.as_deref(),
            Some("secure-key-reference")
        );
        assert_eq!(saved.default_profile_id.as_deref(), Some("p"));
        assert!(llm_select_profile(path.clone(), None)
            .await
            .unwrap()
            .default_profile_id
            .is_none());
        profile.protocol = "chatCompletions".into();
        assert_eq!(
            llm_upsert_profile(path.clone(), profile.clone())
                .await
                .unwrap()
                .profiles[0]
                .protocol,
            "chatCompletions"
        );
        let mut desktop_provider = LlmService::get_config(Path::new(&path))
            .unwrap()
            .providers
            .remove(0);
        desktop_provider.models[0].max_output_tokens = Some(2048);
        LlmService::upsert_provider(Path::new(&path), desktop_provider).unwrap();
        let mut mobile_provider = llm_get_config(path.clone())
            .await
            .unwrap()
            .providers
            .remove(0);
        mobile_provider.name = "Renamed on mobile".into();
        assert_eq!(mobile_provider.models[0].max_output_tokens, Some(2048));
        mobile_provider.models[0].max_output_tokens = Some(4096);
        llm_save_provider(path.clone(), mobile_provider)
            .await
            .unwrap();
        let saved = LlmService::get_config(Path::new(&path)).unwrap();
        assert_eq!(saved.providers[0].name, "Renamed on mobile");
        assert_eq!(saved.providers[0].models[0].max_output_tokens, Some(4096));
        profile.protocol = "unknown".into();
        assert!(llm_probe(profile.clone(), None).await.is_err());
        assert!(llm_list_models(profile.clone(), None).await.is_err());
        assert!(llm_upsert_profile(path.clone(), profile).await.is_err());
        assert!(llm_remove_profile(path, "p".into())
            .await
            .unwrap()
            .profiles
            .is_empty());
    }
}
