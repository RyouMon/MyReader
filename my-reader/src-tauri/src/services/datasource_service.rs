use std::path::Path;

use crate::auth::credentials;
use crate::error::AppError;
use crate::models::{
    AppConfig, DataSourceDetail, DataSourceDto, OnedriveFolderEntry, WebdavFolderEntry,
};

pub struct DataSourceService;

impl DataSourceService {
    pub fn list_data_sources(config: &AppConfig) -> Vec<DataSourceDto> {
        config
            .data_sources
            .iter()
            .map(DataSourceDto::from)
            .collect()
    }

    pub async fn test_webdav_connection(
        endpoint: &str,
        username: &str,
        password: &str,
        root_path: Option<&str>,
    ) -> Result<(), AppError> {
        let source = my_reader_core::models::DataSource::Webdav {
            id: "connection-test".into(),
            name: "Connection Test".into(),
            enabled: true,
            endpoint: endpoint.into(),
            username: username.into(),
            root_path: root_path.map(ToOwned::to_owned),
            has_password: !password.trim().is_empty(),
            credential_reference: None,
            readonly: None,
            created_at: None,
        };
        my_reader_core::api::datasource::DataSourceService::test_connection(
            &source,
            &my_reader_core::models::RemoteCredential::Webdav {
                password: password.into(),
            },
        )
        .await
        .map_err(Into::into)
    }

    pub fn add_local_data_source(
        name: &str,
        root_path: &str,
        config_path: &Path,
        config: &mut AppConfig,
    ) -> Result<DataSourceDto, AppError> {
        my_reader_core::api::config::ConfigService::load_or_initialize(
            config_path,
            Some(config.to_core_config()),
        )?;
        let core_config = my_reader_core::api::datasource::DataSourceService::add_local(
            config_path,
            name,
            root_path,
        )?;
        config.apply_core_config(&core_config);
        config
            .data_sources
            .last()
            .map(DataSourceDto::from)
            .ok_or_else(|| AppError::Config("DATASOURCE_CONFIG_WRITE_FAILED".into()))
    }

    pub fn resolve_webdav_password_for_test(
        existing_id: Option<&str>,
        password: &str,
    ) -> Result<String, AppError> {
        if !password.is_empty() {
            return Ok(password.to_owned());
        }
        if let Some(id) = existing_id.map(str::trim).filter(|s| !s.is_empty()) {
            let account = credentials::webdav_password_account(id);
            if let Some(stored) = credentials::read_webdav_password(&account)? {
                return Ok(stored);
            }
        }
        Ok(String::new())
    }

    pub fn add_webdav_data_source(
        name: &str,
        endpoint: &str,
        username: &str,
        password: &str,
        root_path: Option<&str>,
        config_path: &Path,
        config: &mut AppConfig,
    ) -> Result<DataSourceDto, AppError> {
        Self::upsert_webdav_data_source(
            None,
            name,
            endpoint,
            username,
            password,
            root_path,
            config_path,
            config,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_webdav_data_source(
        existing_id: Option<&str>,
        name: &str,
        endpoint: &str,
        username: &str,
        password: &str,
        root_path: Option<&str>,
        config_path: &Path,
        config: &mut AppConfig,
    ) -> Result<DataSourceDto, AppError> {
        let core_state = my_reader_core::api::config::ConfigService::load_or_initialize(
            config_path,
            Some(config.to_core_config()),
        )?;
        let existing_id = existing_id.map(str::trim).filter(|s| !s.is_empty());
        let existing = existing_id.and_then(|id| {
            core_state
                .data_sources
                .iter()
                .find(|candidate| candidate.id() == id)
        });
        if existing_id.is_some() && existing.is_none() {
            return Err(AppError::NotFound(format!(
                "DATASOURCE_NOT_FOUND: {}",
                existing_id.unwrap_or_default()
            )));
        }

        let (
            preserved_enabled,
            preserved_root_path,
            preserved_readonly,
            preserved_created_at,
            existing_account,
        ) = match existing {
            Some(my_reader_core::models::DataSource::Webdav {
                enabled,
                root_path: existing_root,
                readonly,
                created_at,
                credential_reference,
                ..
            }) => (
                *enabled,
                existing_root.clone(),
                *readonly,
                *created_at,
                credential_reference.clone(),
            ),
            Some(_) => return Err(AppError::Config("DATASOURCE_TYPE_MISMATCH".into())),
            None => (true, None, None, None, None),
        };

        if password.is_empty() {
            let can_preserve = existing_id.is_some_and(|id| {
                let account = existing_account
                    .clone()
                    .unwrap_or_else(|| credentials::webdav_password_account(id));
                credentials::read_webdav_password(&account)
                    .ok()
                    .flatten()
                    .is_some_and(|stored| !stored.is_empty())
            });
            if !can_preserve {
                return Err(AppError::Config("WEBDAV_PASSWORD_REQUIRED".into()));
            }
        }

        let mut prepared = my_reader_core::api::datasource::DataSourceService::prepare_for_upsert(
            config_path,
            my_reader_core::models::DataSource::Webdav {
                id: existing_id.unwrap_or_default().into(),
                name: name.into(),
                enabled: preserved_enabled,
                endpoint: endpoint.into(),
                username: username.into(),
                root_path: root_path.map(ToOwned::to_owned).or(preserved_root_path),
                has_password: true,
                credential_reference: existing_account.clone(),
                readonly: preserved_readonly,
                created_at: preserved_created_at,
            },
        )?;
        let source_id = prepared.id().to_owned();
        let account =
            existing_account.unwrap_or_else(|| credentials::webdav_password_account(&source_id));
        if !password.is_empty() {
            credentials::save_webdav_password(&account, password)?;
        }
        if let my_reader_core::models::DataSource::Webdav {
            credential_reference,
            ..
        } = &mut prepared
        {
            *credential_reference = Some(account);
        }

        let core_config =
            my_reader_core::api::datasource::DataSourceService::upsert(config_path, prepared)?;
        config.apply_core_config(&core_config);
        config
            .data_sources
            .iter()
            .find(|candidate| candidate.id == source_id)
            .map(DataSourceDto::from)
            .ok_or_else(|| AppError::Config("DATASOURCE_CONFIG_WRITE_FAILED".into()))
    }

    pub fn remove_data_source(
        id: &str,
        config_path: &Path,
        config: &mut AppConfig,
    ) -> Result<(), AppError> {
        my_reader_core::api::config::ConfigService::load_or_initialize(
            config_path,
            Some(config.to_core_config()),
        )?;
        let mut webdav_accounts_to_delete = Vec::new();
        let mut is_onedrive = false;
        let mut remote_accounts = Vec::new();
        for source in &config.data_sources {
            if source.id != id {
                continue;
            }
            match &source.detail {
                DataSourceDetail::Webdav {
                    credential_account: Some(account),
                    ..
                } => webdav_accounts_to_delete.push(account.clone()),
                DataSourceDetail::Onedrive { .. } => is_onedrive = true,
                DataSourceDetail::Gdrive {
                    credential_account: Some(account),
                    ..
                }
                | DataSourceDetail::Dropbox {
                    credential_account: Some(account),
                    ..
                }
                | DataSourceDetail::S3 {
                    credential_account: Some(account),
                    ..
                } => remote_accounts.push(account.clone()),
                _ => {}
            }
        }

        let core_config =
            my_reader_core::api::datasource::DataSourceService::remove(config_path, id)?;
        config.apply_core_config(&core_config);

        for account in webdav_accounts_to_delete {
            credentials::delete_webdav_password(&account)?;
        }
        for account in remote_accounts {
            credentials::delete_remote_credentials(&account)?;
        }
        if is_onedrive {
            crate::auth::onedrive::onedrive_token_manager().invalidate(id);
            let _ = credentials::delete_onedrive_refresh_token(id);
        }

        Ok(())
    }

    pub async fn list_webdav_folders(
        data_source_id: &str,
        rel_path: &str,
        config_path: &Path,
        config: &AppConfig,
    ) -> Result<Vec<WebdavFolderEntry>, AppError> {
        let source = config
            .data_sources
            .iter()
            .find(|s| s.id == data_source_id)
            .ok_or_else(|| {
                AppError::NotFound(format!("DATASOURCE_NOT_FOUND: {}", data_source_id))
            })?;

        let credential = crate::storage::core_remote_credential(source).await?;
        Ok(
            my_reader_core::api::datasource::DataSourceService::list_directories(
                config_path,
                data_source_id,
                rel_path,
                &credential,
            )
            .await?
            .into_iter()
            .map(|entry| WebdavFolderEntry {
                name: entry.name,
                path: entry.path,
            })
            .collect(),
        )
    }

    pub async fn create_remote_folder(
        data_source_id: &str,
        parent_path: &str,
        name: &str,
        config_path: &Path,
        config: &AppConfig,
    ) -> Result<WebdavFolderEntry, AppError> {
        let source = config
            .data_sources
            .iter()
            .find(|source| source.id == data_source_id)
            .ok_or_else(|| AppError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}")))?;
        let credential = crate::storage::core_remote_credential(source).await?;
        let entry = my_reader_core::api::datasource::DataSourceService::create_directory(
            config_path,
            data_source_id,
            parent_path,
            name,
            &credential,
        )
        .await?;
        Ok(WebdavFolderEntry {
            name: entry.name,
            path: entry.path,
        })
    }

    // Keep the existing platform contract; group parameters only in a deliberate API migration.
    #[allow(clippy::too_many_arguments)]
    pub fn add_onedrive_data_source(
        name: &str,
        client_id: Option<&str>,
        tenant_id: Option<&str>,
        root_path: Option<&str>,
        user_name: Option<&str>,
        user_email: Option<&str>,
        refresh_token: Option<&str>,
        config_path: &Path,
        config: &mut AppConfig,
    ) -> Result<DataSourceDto, AppError> {
        Self::upsert_onedrive_data_source(
            None,
            name,
            client_id,
            tenant_id,
            root_path,
            user_name,
            user_email,
            refresh_token,
            config_path,
            config,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_onedrive_data_source(
        existing_id: Option<&str>,
        name: &str,
        client_id: Option<&str>,
        tenant_id: Option<&str>,
        root_path: Option<&str>,
        user_name: Option<&str>,
        user_email: Option<&str>,
        refresh_token: Option<&str>,
        config_path: &Path,
        config: &mut AppConfig,
    ) -> Result<DataSourceDto, AppError> {
        let core_state = my_reader_core::api::config::ConfigService::load_or_initialize(
            config_path,
            Some(config.to_core_config()),
        )?;
        let existing_id = existing_id.map(str::trim).filter(|s| !s.is_empty());
        let existing = existing_id.and_then(|id| {
            core_state
                .data_sources
                .iter()
                .find(|candidate| candidate.id() == id)
        });
        if existing_id.is_some() && existing.is_none() {
            return Err(AppError::NotFound(format!(
                "DATASOURCE_NOT_FOUND: {}",
                existing_id.unwrap_or_default()
            )));
        }

        let (
            preserved_name,
            preserved_enabled,
            preserved_client_id,
            preserved_tenant_id,
            preserved_root_path,
            preserved_readonly,
            preserved_created_at,
        ) = match existing {
            Some(my_reader_core::models::DataSource::Onedrive {
                name: existing_name,
                enabled,
                client_id: existing_cid,
                tenant_id: existing_tid,
                root_path: existing_root,
                readonly,
                created_at,
                ..
            }) => (
                Some(existing_name.clone()),
                *enabled,
                Some(existing_cid.clone()),
                existing_tid.clone(),
                existing_root.clone(),
                *readonly,
                *created_at,
            ),
            Some(_) => return Err(AppError::Config("DATASOURCE_TYPE_MISMATCH".into())),
            None => (None, true, None, None, None, None, None),
        };

        let refresh_token = refresh_token.filter(|t| !t.trim().is_empty());
        if refresh_token.is_none() {
            return Err(AppError::Auth("ONEDRIVE_REFRESH_TOKEN_REQUIRED".into()));
        }

        let resolved_name = if name.trim().is_empty() {
            preserved_name.as_deref().unwrap_or(name)
        } else {
            name
        };

        let mut prepared = my_reader_core::api::datasource::DataSourceService::prepare_for_upsert(
            config_path,
            my_reader_core::models::DataSource::Onedrive {
                id: existing_id.unwrap_or_default().into(),
                name: resolved_name.into(),
                enabled: preserved_enabled,
                client_id: client_id
                    .filter(|value| !value.trim().is_empty())
                    .map(ToOwned::to_owned)
                    .or(preserved_client_id)
                    .unwrap_or_default(),
                tenant_id: tenant_id
                    .filter(|value| !value.trim().is_empty())
                    .map(ToOwned::to_owned)
                    .or(preserved_tenant_id),
                display_name: user_name.map(ToOwned::to_owned),
                email: user_email.map(ToOwned::to_owned),
                root_path: root_path.map(ToOwned::to_owned).or(preserved_root_path),
                has_refresh_token: true,
                credential_reference: None,
                readonly: preserved_readonly,
                created_at: preserved_created_at,
            },
        )?;
        let source_id = prepared.id().to_owned();

        if let Some(rt) = refresh_token {
            let account = credentials::onedrive_refresh_token_account(&source_id);
            credentials::save_onedrive_refresh_token(&source_id, rt)?;
            crate::auth::onedrive::onedrive_token_manager().invalidate(&source_id);
            if let my_reader_core::models::DataSource::Onedrive {
                credential_reference,
                ..
            } = &mut prepared
            {
                *credential_reference = Some(account);
            }
        }

        let core_config =
            my_reader_core::api::datasource::DataSourceService::upsert(config_path, prepared)?;
        config.apply_core_config(&core_config);
        config
            .data_sources
            .iter()
            .find(|candidate| candidate.id == source_id)
            .map(DataSourceDto::from)
            .ok_or_else(|| AppError::Config("DATASOURCE_CONFIG_WRITE_FAILED".into()))
    }

    pub async fn list_onedrive_folders(
        data_source_id: &str,
        path: &str,
        config_path: &Path,
        config: &AppConfig,
    ) -> Result<Vec<OnedriveFolderEntry>, AppError> {
        let source = config
            .data_sources
            .iter()
            .find(|source| source.id == data_source_id)
            .ok_or_else(|| AppError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}")))?;
        let credential = crate::storage::core_remote_credential(source).await?;
        Ok(
            my_reader_core::api::datasource::DataSourceService::list_directories(
                config_path,
                data_source_id,
                path,
                &credential,
            )
            .await?
            .into_iter()
            .map(|entry| OnedriveFolderEntry {
                name: entry.name,
                path: entry.path,
                item_id: None,
            })
            .collect(),
        )
    }
}
