use crate::types::{AppConfig, AppPreferences};

my_reader_bindings::mobile_service! {
    "services/config.rs";
    my_reader_core::api::config::ConfigService;
    direct AppPreferences;
    rename path => config_path;
    app_config_initialize = load_or_initialize;
    app_config_write_mobile = write_mobile_state;
}
