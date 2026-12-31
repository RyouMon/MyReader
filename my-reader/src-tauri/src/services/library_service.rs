use std::path::{Path, PathBuf};

use my_reader_core::api::library::LibraryService as CoreLibraryService;
use tauri::AppHandle;
use uuid::Uuid;

use crate::asset_scope;
use crate::cache;
use crate::error::AppError;
use crate::models::{AppConfig, LibraryConfig, LibraryInfo, LibrarySourceType};
use crate::utils::paths::{
    library_catalog, library_container_dir, library_root_path, library_sidecar_path,
};

pub struct LibraryService;

impl LibraryService {
    pub async fn list_libraries(
        app_data_dir: &Path,
        config: &AppConfig,
    ) -> Result<Vec<LibraryInfo>, AppError> {
        let mut infos = Vec::new();
        for lib in &config.libraries {
            let book_count = library_catalog(lib, app_data_dir)
                .count_library_books()
                .await
                .unwrap_or(0);
            infos.push(library_info_from_config(lib, book_count));
        }
        Ok(infos)
    }

    pub async fn add_library(
        app_data_dir: &Path,
        path: &str,
        name: Option<&str>,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        ensure_config(app_data_dir, config)?;
        let (core_config, library) = my_reader_core::api::library::LibraryService::add_local(
            &crate::config::config_path(app_data_dir),
            my_reader_core::models::LocalLibraryRequest {
                library_root_path: path.to_owned(),
                path: path.to_owned(),
                source_path: None,
                sidecar_container_parent_path: Some(
                    app_data_dir
                        .join("libraries")
                        .to_string_lossy()
                        .into_owned(),
                ),
                name: name.map(ToOwned::to_owned),
                metadata_uri: None,
                added_at: None,
                security_scoped_bookmark: None,
            },
        )
        .await?;
        config.apply_core_config(&core_config);
        Ok(library_info_from_core(library))
    }

    pub async fn create_myreader_library(
        app_data_dir: &Path,
        path: &str,
        name: Option<&str>,
        recorded_at_ms: i64,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        ensure_config(app_data_dir, config)?;
        let (core_config, library) =
            my_reader_core::api::library::LibraryService::create_local_myreader(
                &crate::config::config_path(app_data_dir),
                my_reader_core::models::LocalLibraryRequest {
                    library_root_path: path.to_owned(),
                    path: path.to_owned(),
                    source_path: None,
                    sidecar_container_parent_path: Some(
                        app_data_dir
                            .join("libraries")
                            .to_string_lossy()
                            .into_owned(),
                    ),
                    name: name.map(ToOwned::to_owned),
                    metadata_uri: None,
                    added_at: None,
                    security_scoped_bookmark: None,
                },
                recorded_at_ms,
            )
            .await?;
        config.apply_core_config(&core_config);
        Ok(library_info_from_core(library))
    }

    pub async fn create_myreader_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        path: &str,
        name: Option<&str>,
        recorded_at_ms: i64,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let info =
            Self::create_myreader_library(app_data_dir, path, name, recorded_at_ms, config).await?;
        if let Err(error) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after creating MyReader library. error: {error}"
            );
        }
        Ok(info)
    }

    pub async fn create_default_myreader_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        name: &str,
        recorded_at_ms: i64,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let managed_libraries_root = app_data_dir.join("managed-libraries");
        std::fs::create_dir_all(&managed_libraries_root)?;
        let library_root = managed_libraries_root.join(Uuid::new_v4().to_string());
        Self::create_myreader_library_with_scope_sync(
            app,
            app_data_dir,
            &library_root.to_string_lossy(),
            Some(name),
            recorded_at_ms,
            config,
        )
        .await
    }

    pub async fn open_myreader_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        path: &str,
        name: Option<&str>,
        recorded_at_ms: i64,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        ensure_config(app_data_dir, config)?;
        let (core_config, library) =
            my_reader_core::api::library::LibraryService::open_local_myreader(
                &crate::config::config_path(app_data_dir),
                my_reader_core::models::LocalLibraryRequest {
                    library_root_path: path.to_owned(),
                    path: path.to_owned(),
                    source_path: None,
                    sidecar_container_parent_path: Some(
                        app_data_dir
                            .join("libraries")
                            .to_string_lossy()
                            .into_owned(),
                    ),
                    name: name.map(ToOwned::to_owned),
                    metadata_uri: None,
                    added_at: None,
                    security_scoped_bookmark: None,
                },
                recorded_at_ms,
            )
            .await?;
        config.apply_core_config(&core_config);
        if let Err(error) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after opening MyReader library. error: {error}"
            );
        }
        Ok(library_info_from_core(library))
    }

    pub async fn create_remote_myreader_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        data_source_id: &str,
        remote_path: &str,
        name: Option<&str>,
        recorded_at_ms: i64,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let info = remote_myreader_library(
            app_data_dir,
            data_source_id,
            remote_path,
            name,
            recorded_at_ms,
            config,
            true,
        )
        .await?;
        if let Err(error) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after creating remote MyReader library. error: {error}"
            );
        }
        Ok(info)
    }

    pub async fn open_remote_myreader_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        data_source_id: &str,
        remote_path: &str,
        name: Option<&str>,
        recorded_at_ms: i64,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let info = remote_myreader_library(
            app_data_dir,
            data_source_id,
            remote_path,
            name,
            recorded_at_ms,
            config,
            false,
        )
        .await?;
        if let Err(error) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after opening remote MyReader library. error: {error}"
            );
        }
        Ok(info)
    }

    /// Add a local library and refresh the asset protocol scope so the reader can fetch files.
    pub async fn add_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        path: &str,
        name: Option<&str>,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let info = Self::add_library(app_data_dir, path, name, config).await?;
        if let Err(e) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after adding library. error: {e}"
            );
        }
        Ok(info)
    }

    /// Add a WebDAV library: download metadata.db into the app container.
    pub async fn add_webdav_library(
        app_data_dir: &Path,
        data_source_id: &str,
        remote_path: &str,
        name: Option<&str>,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        add_remote_library_impl(app_data_dir, data_source_id, remote_path, name, config).await
    }

    /// Add a WebDAV library and refresh the asset protocol scope.
    pub async fn add_webdav_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        data_source_id: &str,
        remote_path: &str,
        name: Option<&str>,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let info =
            Self::add_webdav_library(app_data_dir, data_source_id, remote_path, name, config)
                .await?;
        if let Err(e) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after adding WebDAV library. error: {e}"
            );
        }
        Ok(info)
    }

    /// Add a OneDrive library: download metadata.db into the app container.
    pub async fn add_onedrive_library(
        app_data_dir: &Path,
        data_source_id: &str,
        remote_path: &str,
        name: Option<&str>,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        add_remote_library_impl(app_data_dir, data_source_id, remote_path, name, config).await
    }

    /// Add a OneDrive library and refresh the asset protocol scope.
    pub async fn add_onedrive_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        data_source_id: &str,
        remote_path: &str,
        name: Option<&str>,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let info =
            Self::add_onedrive_library(app_data_dir, data_source_id, remote_path, name, config)
                .await?;
        if let Err(e) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after adding OneDrive library. error: {e}"
            );
        }
        Ok(info)
    }

    /// Refresh a WebDAV library: re-download metadata.db.
    pub async fn refresh_webdav_library(
        app_data_dir: &Path,
        id: &str,
        config: &AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        refresh_remote_library_impl(app_data_dir, id, config).await
    }

    /// Refresh a OneDrive library: re-download metadata.db.
    pub async fn refresh_onedrive_library(
        app_data_dir: &Path,
        id: &str,
        config: &AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        refresh_remote_library_impl(app_data_dir, id, config).await
    }

    /// Add a Calibre library for any configured remote provider.
    pub async fn add_remote_library_with_scope_sync<R: tauri::Runtime>(
        app: &AppHandle<R>,
        app_data_dir: &Path,
        data_source_id: &str,
        remote_path: &str,
        name: Option<&str>,
        config: &mut AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let info = add_remote_library_impl(app_data_dir, data_source_id, remote_path, name, config)
            .await?;
        if let Err(error) = asset_scope::sync_for_reader_libraries(app, &config.libraries) {
            tracing::error!(
                "Failed to extend asset protocol scope after adding remote library. error: {error}"
            );
        }
        Ok(info)
    }

    /// Refresh a Calibre library for any configured remote provider.
    pub async fn refresh_remote_library(
        app_data_dir: &Path,
        id: &str,
        config: &AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        refresh_remote_library_impl(app_data_dir, id, config).await
    }

    pub async fn refresh_library(
        app_data_dir: &Path,
        id: &str,
        config: &AppConfig,
    ) -> Result<LibraryInfo, AppError> {
        let lib = config
            .libraries
            .iter()
            .find(|l| l.id == id)
            .ok_or_else(|| AppError::LibraryNotFound(format!("LIBRARY_NOT_FOUND: {}", id)))?;

        if lib.source_type == Some(LibrarySourceType::Webdav) {
            return Err(AppError::Config("WEBDAV_LIBRARY_USE_ASYNC_REFRESH".into()));
        }

        let _operation = CoreLibraryService::operation(&library_sidecar_path(lib, app_data_dir))?;
        if lib.is_myreader() {
            let books = library_catalog(lib, app_data_dir)
                .list_library_book_summaries()
                .await?;
            let book_ids = books.iter().map(|book| book.id).collect::<Vec<_>>();
            cache::clear_orphaned_library_cache_files(id, &book_ids)?;
            return Ok(library_info_from_config(lib, books.len()));
        }

        let (lib_path_canon, books) =
            my_reader_core::api::catalog::CatalogService::inspect_library(Path::new(&lib.path))
                .await?;
        let lib_path_str = lib_path_canon.to_string_lossy().to_string();
        let book_count = books.len();
        let book_ids: Vec<i64> = books.iter().map(|book| book.id).collect();

        cache::clear_orphaned_library_cache_files(id, &book_ids)?;

        let lib_name = lib_path_canon
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Unnamed Library")
            .to_string();

        Ok(LibraryInfo {
            name: lib_name,
            path: lib_path_str,
            ..library_info_from_config(lib, book_count)
        })
    }

    pub async fn remove_library(
        app_data_dir: &Path,
        id: &str,
        config: &mut AppConfig,
    ) -> Result<(), AppError> {
        Self::remove_library_with_cache(
            app_data_dir,
            id,
            config,
            cache::reader_cache_extracted_root(),
        )
        .await
    }

    async fn remove_library_with_cache(
        app_data_dir: &Path,
        id: &str,
        config: &mut AppConfig,
        cache_root: PathBuf,
    ) -> Result<(), AppError> {
        // Only the on-disk registry can authorize removing a container.
        let cache_id = id.to_owned();
        let core_config = CoreLibraryService::remove_with_cleanup(
            &crate::config::config_path(app_data_dir),
            id,
            move || cache::clear_library_cache_files(&cache_root, &cache_id).map_err(Into::into),
        )
        .await?;
        config.apply_core_config(&core_config);
        Ok(())
    }

    pub fn switch_library(
        app_data_dir: &Path,
        id: &str,
        config: &mut AppConfig,
    ) -> Result<(), AppError> {
        ensure_config(app_data_dir, config)?;
        let core_config = my_reader_core::api::library::LibraryService::switch(
            &crate::config::config_path(app_data_dir),
            id,
        )?;
        config.apply_core_config(&core_config);
        Ok(())
    }

    pub fn resolve_library_path(
        library_id: Option<&str>,
        app_data_dir: &Path,
        config: &AppConfig,
    ) -> Result<(String, String), AppError> {
        let lib_id = library_id
            .map(ToString::to_string)
            .or_else(|| config.active_library_id.clone())
            .ok_or_else(|| AppError::NoActiveLibrary("NO_ACTIVE_LIBRARY".into()))?;

        let lib = config
            .libraries
            .iter()
            .find(|lib| lib.id == lib_id)
            .ok_or_else(|| AppError::LibraryNotFound(format!("LIBRARY_NOT_FOUND: {}", lib_id)))?;

        let root = library_root_path(lib, app_data_dir);
        Ok((lib_id, root.to_string_lossy().to_string()))
    }
    pub fn resolve_library(
        library_id: Option<&str>,
        config: &AppConfig,
    ) -> Result<LibraryConfig, AppError> {
        let lib_id = library_id
            .map(ToString::to_string)
            .or_else(|| config.active_library_id.clone())
            .ok_or_else(|| AppError::NoActiveLibrary("NO_ACTIVE_LIBRARY".into()))?;

        config
            .libraries
            .iter()
            .find(|lib| lib.id == lib_id)
            .cloned()
            .ok_or_else(|| AppError::LibraryNotFound(format!("LIBRARY_NOT_FOUND: {}", lib_id)))
    }
}

async fn add_remote_library_impl(
    app_data_dir: &Path,
    data_source_id: &str,
    remote_path: &str,
    name: Option<&str>,
    config: &mut AppConfig,
) -> Result<LibraryInfo, AppError> {
    ensure_config(app_data_dir, config)?;
    let source = config
        .data_sources
        .iter()
        .find(|source| source.id == data_source_id)
        .cloned()
        .ok_or_else(|| AppError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}")))?;
    let credential = crate::storage::core_remote_credential(&source).await?;
    let (core_config, library) = my_reader_core::api::library::LibraryService::add_remote(
        &crate::config::config_path(app_data_dir),
        my_reader_core::models::RemoteLibraryRequest {
            data_source_id: data_source_id.to_owned(),
            source_path: remote_path.to_owned(),
            libraries_root_path: app_data_dir
                .join("libraries")
                .to_string_lossy()
                .into_owned(),
            libraries_root_uri: None,
            name: name.map(ToOwned::to_owned),
            added_at: None,
        },
        &credential,
    )
    .await?;
    config.apply_core_config(&core_config);
    Ok(library_info_from_core(library))
}

#[allow(clippy::too_many_arguments)]
async fn remote_myreader_library(
    app_data_dir: &Path,
    data_source_id: &str,
    remote_path: &str,
    name: Option<&str>,
    recorded_at_ms: i64,
    config: &mut AppConfig,
    create: bool,
) -> Result<LibraryInfo, AppError> {
    ensure_config(app_data_dir, config)?;
    let source = config
        .data_sources
        .iter()
        .find(|source| source.id == data_source_id)
        .cloned()
        .ok_or_else(|| AppError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}")))?;
    let credential = crate::storage::core_remote_credential(&source).await?;
    let request = my_reader_core::models::RemoteLibraryRequest {
        data_source_id: data_source_id.to_owned(),
        source_path: remote_path.to_owned(),
        libraries_root_path: app_data_dir
            .join("libraries")
            .to_string_lossy()
            .into_owned(),
        libraries_root_uri: None,
        name: name.map(ToOwned::to_owned),
        added_at: None,
    };
    let (core_config, library) = if create {
        my_reader_core::api::library::LibraryService::create_remote_myreader(
            &crate::config::config_path(app_data_dir),
            request,
            &credential,
            recorded_at_ms,
        )
        .await?
    } else {
        my_reader_core::api::library::LibraryService::open_remote_myreader(
            &crate::config::config_path(app_data_dir),
            request,
            &credential,
            recorded_at_ms,
        )
        .await?
    };
    config.apply_core_config(&core_config);
    Ok(library_info_from_core(library))
}

async fn refresh_remote_library_impl(
    app_data_dir: &Path,
    id: &str,
    config: &AppConfig,
) -> Result<LibraryInfo, AppError> {
    ensure_config(app_data_dir, config)?;
    let library = config
        .libraries
        .iter()
        .find(|library| library.id == id)
        .ok_or_else(|| AppError::LibraryNotFound(format!("LIBRARY_NOT_FOUND: {id}")))?;
    let data_source_id = library
        .data_source_id
        .as_deref()
        .ok_or_else(|| AppError::Config("REMOTE_LIBRARY_MISSING_DATASOURCE".into()))?;
    let source = config
        .data_sources
        .iter()
        .find(|source| source.id == data_source_id)
        .ok_or_else(|| AppError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}")))?;
    let credential = crate::storage::core_remote_credential(source).await?;
    let local_root = library_container_dir(app_data_dir, id);
    let (_, library) = CoreLibraryService::refresh_remote(
        &crate::config::config_path(app_data_dir),
        id,
        &local_root,
        &credential,
    )
    .await?;

    let _operation = CoreLibraryService::operation(&local_root)?;
    let book_ids = my_reader_core::api::catalog::CatalogService::list_books(&local_root)
        .await?
        .into_iter()
        .map(|book| book.id)
        .collect::<Vec<_>>();
    cache::clear_orphaned_library_cache_files(id, &book_ids)?;
    cache::clear_library_missing_cover_markers(app_data_dir, id)?;

    Ok(library_info_from_core(library))
}

fn library_info_from_config(library: &LibraryConfig, book_count: usize) -> LibraryInfo {
    LibraryInfo {
        id: library.id.clone(),
        name: library.name.clone(),
        path: library.path.clone(),
        library_type: library.library_type,
        book_count,
        source_type: library.source_type.clone(),
        data_source_id: library.data_source_id.clone(),
        source_path: library.source_path.clone(),
    }
}

fn library_info_from_core(library: my_reader_core::models::Library) -> LibraryInfo {
    LibraryInfo {
        id: library.id,
        name: library.name,
        path: library.path,
        library_type: library.library_type,
        book_count: usize::try_from(library.book_count).unwrap_or(usize::MAX),
        source_type: library.source_type,
        data_source_id: library.data_source_id,
        source_path: library.source_path,
    }
}

fn ensure_config(app_data_dir: &Path, config: &AppConfig) -> Result<(), AppError> {
    my_reader_core::api::config::ConfigService::load_or_initialize(
        &crate::config::config_path(app_data_dir),
        Some(config.to_core_config()),
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[tokio::test]
    async fn reader_cache_failure_keeps_the_library_registered_for_retry() {
        let app_data = tempfile::tempdir().unwrap();
        let dir = app_data.path();
        let mut config: AppConfig = serde_json::from_value(serde_json::json!({
            "libraries": [{"id": "lib", "name": "Library", "path": dir.join("books")}],
            "activeLibraryId": "lib"
        }))
        .unwrap();
        let container = library_container_dir(dir, "lib");
        let path = crate::config::config_path(dir);
        crate::config::save_config(&path, &config).unwrap();
        fs::create_dir_all(&container).unwrap();
        let root = dir.join("extracted");
        fs::write(&root, b"not a directory").unwrap();

        let error =
            LibraryService::remove_library_with_cache(dir, "lib", &mut config, root.clone())
                .await
                .unwrap_err();
        assert!(matches!(error, AppError::Io(_)));
        let persisted = crate::config::load_config(&path).unwrap();
        assert_eq!(persisted.active_library_id.as_deref(), Some("lib"));
        assert_eq!(config.libraries[0].id, "lib");
        assert!(container.is_dir());

        fs::remove_file(&root).unwrap();
        let cached = root.join(cache::build_archive_cache_key("lib", 1, "epub"));
        let other = root.join(cache::build_archive_cache_key("other", 1, "epub"));
        fs::create_dir_all(&cached).unwrap();
        fs::create_dir_all(&other).unwrap();
        LibraryService::remove_library_with_cache(dir, "lib", &mut config, root)
            .await
            .unwrap();
        assert!(!cached.exists());
        assert!(other.is_dir());
        assert!(!container.exists());
        assert!(config.libraries.is_empty());
        assert!(crate::config::load_config(&path)
            .unwrap()
            .libraries
            .is_empty());
    }
}
