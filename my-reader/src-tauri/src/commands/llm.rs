use crate::{
    error::AppError,
    services::llm_service::{
        config_dto, DesktopLlmService, LlmConfigDto, LlmConfigDto as LlmConfig, LlmProfileInput,
        SaveLlmProviderInput,
    },
};

my_reader_bindings::config_queries!(desktop llm);

my_reader_bindings::desktop_service! {
    "services/llm_service.rs";
    DesktopLlmService;
    context config;
    get_llm_credential = get_credential;
    upsert_llm_profile = upsert;
    remove_llm_profile = remove(id => profile_id);
    list_llm_models = models;
    probe_llm_profile = probe;
    save_llm_provider = save_provider;
}
