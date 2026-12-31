use crate::{
    error::AppError,
    services::llm_service::{
        config_dto, DesktopLlmService, LlmConfigDto, LlmConfigDto as LlmConfig, LlmProfileInput,
        SaveLlmProviderInput,
    },
};

my_reader_bindings::shared_api!(desktop llm, llm_profile);

my_reader_bindings::desktop_service! {
    "services/llm_service.rs";
    DesktopLlmService;
    context config;
    get_llm_credential = get_credential;
}
