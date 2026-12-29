use tracing::{error, info};

use crate::auth::onedrive::onedrive_token_manager;
use crate::error::AppError;
use crate::models::{DataSourceDto, OnedriveAuthResultDto, OnedriveFolderEntry, WebdavFolderEntry};
use crate::services::datasource_service::DataSourceService;

#[derive(Debug, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TestWebdavConnectionInput {
    #[serde(default)]
    pub id: Option<String>,
    pub endpoint: String,
    pub username: String,
    pub password: String,
    pub root_path: Option<String>,
}

#[derive(Debug, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OnedriveStartAuthInput {
    pub client_id: Option<String>,
    pub tenant_id: Option<String>,
}

#[tauri::command]
pub async fn test_webdav_connection(input: TestWebdavConnectionInput) -> Result<(), AppError> {
    let endpoint = input.endpoint.trim();
    let username = input.username.trim();
    let password = DataSourceService::resolve_webdav_password_for_test(
        input.id.as_deref(),
        input.password.trim(),
    )?;
    let root_path = input.root_path.as_deref();
    info!(
        "Start to test WebDAV connection. endpoint: \"{}\", username: \"{}\"",
        endpoint, username
    );
    let result =
        DataSourceService::test_webdav_connection(endpoint, username, &password, root_path).await;
    match &result {
        Ok(()) => info!(
            "Success to test WebDAV connection. endpoint: \"{}\", username: \"{}\"",
            endpoint, username
        ),
        Err(err) => error!(
            "Failed to test WebDAV connection. endpoint: \"{}\", username: \"{}\", error: {err}",
            endpoint, username
        ),
    }
    result
}

#[tauri::command]
pub async fn onedrive_start_auth(
    input: OnedriveStartAuthInput,
) -> Result<OnedriveAuthResultDto, AppError> {
    info!("Start OneDrive OAuth2 flow.");
    let result = onedrive_token_manager()
        .start_auth_flow(input.client_id.as_deref(), input.tenant_id.as_deref())
        .await;
    match result {
        Ok(auth_result) => {
            info!(
                "Success OneDrive auth. user_name={:?} user_email={:?}",
                auth_result.user_info.display_name, auth_result.user_info.email
            );
            Ok(OnedriveAuthResultDto {
                access_token: auth_result.access_token,
                refresh_token: auth_result.refresh_token,
                user_name: auth_result.user_info.display_name,
                user_email: auth_result.user_info.email,
            })
        }
        Err(err) => {
            error!("Failed OneDrive auth. error: {err}");
            Err(err)
        }
    }
}

my_reader_bindings::desktop_service! {
    "services/datasource_service.rs";
    DataSourceService;
    context library;
    webdav_list_folders = list_webdav_folders(rel_path => path);
    onedrive_list_folders = list_onedrive_folders;
}

my_reader_bindings::desktop_service! {
    "services/datasource_service.rs";
    DataSourceService;
    context snapshot;
    list_data_sources;
}

my_reader_bindings::desktop_service! {
    "services/datasource_service.rs";
    DataSourceService;
    context persist;
    form NewLocalDataSourceInput(name, root_path)
    add_local_data_source;
    form NewWebdavDataSourceInput(name, endpoint, username, password, root_path)
    add_webdav_data_source = upsert_webdav_data_source(existing_id => id);
    form NewOnedriveDataSourceInput(name)
    add_onedrive_data_source = upsert_onedrive_data_source(existing_id => id);
    remove_data_source;
}
