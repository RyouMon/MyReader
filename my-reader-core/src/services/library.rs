use std::path::{Path, PathBuf};

use opendal::services::Fs;
use opendal::Operator;
use uuid::Uuid;

use crate::{
    infrastructure::storage,
    library::{metadata::download_and_validate_metadata, LibraryContext},
    models::{
        AppConfig, DataSource, Library, LibrarySourceType, LibraryType, LocalLibraryRequest,
        ManagedLocalLibraryRequest, MyReaderLibraryMarker, RemoteCredential, RemoteLibraryRequest,
        SidecarSyncMode, MYREADER_LIBRARY_MARKER_RELATIVE_PATH,
    },
    repositories::calibre::CatalogRepository,
    services::config,
    sync::persistence::async_io::ensure_database_document,
    CoreError,
};

pub struct LibraryService;

impl LibraryService {
    /// Acquire before starting work that could create or mutate library files.
    pub fn operation(sidecar_root: &Path) -> Result<crate::database::LibraryOperation, CoreError> {
        crate::database::operation(sidecar_root)
    }

    pub fn registered_operation(
        config_path: &Path,
        id: &str,
    ) -> Result<crate::database::LibraryOperation, CoreError> {
        Self::operation(&crate::library::app_library_container(config_path, id)?)
    }

    /// Check per-operation paths against the same registration used to select storage.
    /// Remote caches and mobile imports follow the current sandbox, while iOS can
    /// resolve a security-scoped bookmark to a new absolute path on each access.
    pub fn validate_registered_roots(
        config_path: &Path,
        library: &Library,
        sidecar_root: Option<&Path>,
        content_root: &Path,
    ) -> Result<(), CoreError> {
        let container = crate::library::app_library_container(config_path, &library.id)?;
        if sidecar_root.is_some_and(|root| root != container) {
            return Err(CoreError::Config("LIBRARY_SIDECAR_ROOT_MISMATCH".into()));
        }
        let valid = if !content_root.is_absolute() {
            false
        } else if !library.is_remote() && library.security_scoped_bookmark.is_some() {
            true
        } else if library.is_remote()
            || library.path.starts_with("file:")
            || library.path.starts_with("content:")
        {
            content_root == container
        } else {
            let registered = Path::new(&library.path);
            content_root == registered
                || dunce::canonicalize(content_root).as_deref().ok() == Some(registered)
        };
        if !valid {
            return Err(CoreError::Config("LIBRARY_CONTENT_ROOT_MISMATCH".into()));
        }
        Ok(())
    }

    pub async fn create_managed_local_myreader(
        config_path: &Path,
        request: ManagedLocalLibraryRequest,
        recorded_at_ms: i64,
    ) -> Result<(AppConfig, Library), CoreError> {
        if recorded_at_ms < 0 {
            return Err(CoreError::Config("RECORDED_AT_INVALID".into()));
        }
        let libraries_root = managed_parent(config_path, Some(&request.libraries_root_path))?;
        let name = request.name.trim();
        if name.is_empty() {
            return Err(CoreError::Config("LIBRARY_NAME_REQUIRED".into()));
        }

        let id = Uuid::new_v4().to_string();
        let library_root = libraries_root.join(&id);
        let public_root = request
            .libraries_root_uri
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|root| format!("{}/{}", root.trim_end_matches('/'), id))
            .unwrap_or_else(|| library_root.to_string_lossy().into_owned());
        let library = Library {
            id,
            name: name.to_owned(),
            path: public_root,
            library_type: LibraryType::MyReader,
            book_count: 0,
            metadata_uri: None,
            added_at: request.added_at,
            data_source_id: None,
            source_type: Some(LibrarySourceType::Local),
            source_path: None,
            metadata_etag: None,
            security_scoped_bookmark: None,
        };
        config::ConfigService::ensure_library_can_add(config_path, &library)?;
        if library_root.exists() {
            return Err(CoreError::Config("LIBRARY_CONTAINER_ALREADY_EXISTS".into()));
        }

        let marker = MyReaderLibraryMarker::new(&Uuid::new_v4().to_string())
            .map_err(CoreError::DataIntegrity)?;
        let result = async {
            initialize_local_myreader_cache(&library_root, &marker, recorded_at_ms).await?;
            let state = config::ConfigService::add_library(config_path, library.clone())?;
            Ok((state, library.clone()))
        }
        .await;

        if result.is_err() {
            let _ = std::fs::remove_dir_all(&library_root);
        }
        result
    }

    pub async fn create_local_myreader(
        config_path: &Path,
        request: LocalLibraryRequest,
        recorded_at_ms: i64,
    ) -> Result<(AppConfig, Library), CoreError> {
        if recorded_at_ms < 0 {
            return Err(CoreError::Config("RECORDED_AT_INVALID".into()));
        }
        let sidecar_parent = managed_parent(
            config_path,
            request.sidecar_container_parent_path.as_deref(),
        )?;
        let requested_library_root = request.library_root_path.trim().to_owned();
        let (library_root, created_library_root) =
            resolve_empty_library_root(&requested_library_root)?;
        let requested_path = request.path.trim();
        if requested_path.is_empty() {
            return Err(CoreError::Config("LIBRARY_PATH_REQUIRED".into()));
        }
        let source_path = request
            .source_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned);
        let name = request
            .name
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned)
            .or_else(|| {
                library_root
                    .file_name()
                    .and_then(|value| value.to_str())
                    .map(ToOwned::to_owned)
            })
            .filter(|value| !value.is_empty())
            .ok_or_else(|| CoreError::Config("LIBRARY_NAME_REQUIRED".into()))?;
        let id = Uuid::new_v4().to_string();
        let library_uuid = Uuid::new_v4().to_string();
        let marker = MyReaderLibraryMarker::new(&library_uuid)
            .map_err(|error| CoreError::DataIntegrity(error.to_owned()))?;
        let path = if requested_path == requested_library_root {
            library_root.to_string_lossy().into_owned()
        } else {
            requested_path.to_owned()
        };
        let library = Library {
            id: id.clone(),
            name,
            path,
            library_type: LibraryType::MyReader,
            book_count: 0,
            metadata_uri: None,
            added_at: request.added_at,
            data_source_id: None,
            source_type: Some(LibrarySourceType::Local),
            source_path,
            metadata_etag: None,
            security_scoped_bookmark: request.security_scoped_bookmark,
        };
        config::ConfigService::ensure_library_can_add(config_path, &library)?;

        let sidecar_root = sidecar_parent.join(&id);
        if sidecar_root.exists() {
            return Err(CoreError::Config("LIBRARY_CONTAINER_ALREADY_EXISTS".into()));
        }

        let result = async {
            std::fs::create_dir_all(library_root.join("Books"))?;
            write_myreader_marker(&library_root, &marker)?;
            std::fs::create_dir_all(&sidecar_root)?;
            let context = LibraryContext::open(&sidecar_root).await?;
            let database_path = context.path();
            let identity = context.identity_for_uuid(&library_uuid).await?;
            ensure_database_document(database_path, &identity, recorded_at_ms).await?;
            let state = config::ConfigService::add_library(config_path, library.clone())?;
            Ok((state, library.clone()))
        }
        .await;

        if result.is_err() {
            rollback_local_myreader_creation(&library_root, &sidecar_root, created_library_root);
        }
        result
    }

    pub async fn open_local_myreader(
        config_path: &Path,
        request: LocalLibraryRequest,
        recorded_at_ms: i64,
    ) -> Result<(AppConfig, Library), CoreError> {
        if recorded_at_ms < 0 {
            return Err(CoreError::Config("RECORDED_AT_INVALID".into()));
        }
        let sidecar_parent = managed_parent(
            config_path,
            request.sidecar_container_parent_path.as_deref(),
        )?;
        let requested_library_root = request.library_root_path.trim();
        let library_root = resolve_existing_library_root(requested_library_root)?;
        if library_root.join("metadata.db").exists() {
            return Err(CoreError::LibraryContainsMetadataDb);
        }
        let marker = Self::read_myreader_marker(&library_root)?;
        let root = library_root
            .to_str()
            .ok_or_else(|| CoreError::Config("LIBRARY_PATH_INVALID_UTF8".into()))?;
        let operator = Operator::new(Fs::default().root(root)).map_err(storage::storage_error)?;
        let snapshots = crate::sync::storage::StorageAdapter::new(&operator)
            .load_range(&crate::sync::storage::snapshot_prefix(&marker.library_uuid))
            .await?;
        if snapshots.is_empty() {
            return Err(CoreError::DataIntegrity(
                "LOCAL_MYREADER_AUTOMERGE_SNAPSHOT_NOT_FOUND".into(),
            ));
        }

        let requested_path = request.path.trim();
        if requested_path.is_empty() {
            return Err(CoreError::Config("LIBRARY_PATH_REQUIRED".into()));
        }
        let source_path = request
            .source_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned);
        let name = request
            .name
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned)
            .or_else(|| {
                library_root
                    .file_name()
                    .and_then(|value| value.to_str())
                    .map(ToOwned::to_owned)
            })
            .filter(|value| !value.is_empty())
            .ok_or_else(|| CoreError::Config("LIBRARY_NAME_REQUIRED".into()))?;
        let id = Uuid::new_v4().to_string();
        let sidecar_root = sidecar_parent.join(&id);
        let library = Library {
            id,
            name,
            path: if requested_path == requested_library_root {
                library_root.to_string_lossy().into_owned()
            } else {
                requested_path.to_owned()
            },
            library_type: LibraryType::MyReader,
            book_count: 0,
            metadata_uri: None,
            added_at: request.added_at,
            data_source_id: None,
            source_type: Some(LibrarySourceType::Local),
            source_path,
            metadata_etag: None,
            security_scoped_bookmark: request.security_scoped_bookmark,
        };
        config::ConfigService::ensure_library_can_add(config_path, &library)?;
        if sidecar_root.exists() {
            return Err(CoreError::Config("LIBRARY_CONTAINER_ALREADY_EXISTS".into()));
        }

        let result = async {
            std::fs::create_dir_all(&sidecar_root)?;
            let context = LibraryContext::open(&sidecar_root).await?;
            let database_path = context.path();
            let identity = context.identity_for_uuid(&marker.library_uuid).await?;
            ensure_database_document(database_path, &identity, recorded_at_ms).await?;
            crate::services::sync::SyncService::sync_sidecar_with_operator(
                &sidecar_root,
                &library_root,
                recorded_at_ms,
                SidecarSyncMode::Full,
                &operator,
                true,
            )
            .await?;
            let mut library = library;
            library.book_count = u64::try_from(
                CatalogRepository::open_myreader(&sidecar_root, &library_root)
                    .await?
                    .get_book_count()
                    .await?,
            )
            .unwrap_or(u64::MAX);
            let state = config::ConfigService::add_library(config_path, library.clone())?;
            Ok((state, library))
        }
        .await;

        if result.is_err() {
            let _ = std::fs::remove_dir_all(&sidecar_root);
        }
        result
    }

    pub async fn create_remote_myreader(
        config_path: &Path,
        request: RemoteLibraryRequest,
        credential: &RemoteCredential,
        recorded_at_ms: i64,
    ) -> Result<(AppConfig, Library), CoreError> {
        validate_remote_myreader_request(config_path, &request, recorded_at_ms)?;
        let config_snapshot = config::ConfigService::load(config_path)?
            .ok_or_else(|| CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        let source = config_snapshot
            .data_sources
            .iter()
            .find(|source| source.id() == request.data_source_id)
            .ok_or_else(|| {
                CoreError::NotFound(format!("DATASOURCE_NOT_FOUND: {}", request.data_source_id))
            })?;
        ensure_remote_source_writable(source)?;
        let source_type = remote_source_type(source)?;
        let source_name = source.name();
        let source_path = storage::normalize_remote_path(&request.source_path)?;
        let base_operator = storage::build_remote_operator(source, credential)?;
        ensure_remote_myreader_create_target(&base_operator, &source_path).await?;
        let scoped_storage = storage::resolve_remote_storage(source, credential, &source_path)?;
        let scoped_operator = storage::transport::build_storage_operator(&scoped_storage)?;
        create_remote_myreader_with_operators(
            config_path,
            request,
            source_type,
            source_name,
            recorded_at_ms,
            &base_operator,
            &scoped_operator,
        )
        .await
    }

    pub async fn open_remote_myreader(
        config_path: &Path,
        request: RemoteLibraryRequest,
        credential: &RemoteCredential,
        recorded_at_ms: i64,
    ) -> Result<(AppConfig, Library), CoreError> {
        validate_remote_myreader_request(config_path, &request, recorded_at_ms)?;
        let config_snapshot = config::ConfigService::load(config_path)?
            .ok_or_else(|| CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        let source = config_snapshot
            .data_sources
            .iter()
            .find(|source| source.id() == request.data_source_id)
            .ok_or_else(|| {
                CoreError::NotFound(format!("DATASOURCE_NOT_FOUND: {}", request.data_source_id))
            })?;
        ensure_remote_source_writable(source)?;
        let source_type = remote_source_type(source)?;
        let source_name = source.name();
        let source_path = storage::normalize_remote_path(&request.source_path)?;
        let base_operator = storage::build_remote_operator(source, credential)?;
        let scoped_storage = storage::resolve_remote_storage(source, credential, &source_path)?;
        let scoped_operator = storage::transport::build_storage_operator(&scoped_storage)?;
        open_remote_myreader_with_operators(
            config_path,
            request,
            source_type,
            source_name,
            recorded_at_ms,
            &base_operator,
            &scoped_operator,
        )
        .await
    }

    pub fn read_myreader_marker(library_root: &Path) -> Result<MyReaderLibraryMarker, CoreError> {
        crate::library::read_myreader_marker(library_root)
    }

    pub async fn add_local(
        config_path: &Path,
        request: LocalLibraryRequest,
    ) -> Result<(AppConfig, Library), CoreError> {
        let sidecar_parent = managed_parent(
            config_path,
            request.sidecar_container_parent_path.as_deref(),
        )?;
        let requested_library_root = request.library_root_path.trim();
        let library_root = dunce::canonicalize(requested_library_root)
            .map_err(|error| CoreError::Config(format!("INVALID_LIBRARY_PATH: {error}")))?;
        if !CatalogRepository::validate_library(&library_root.to_string_lossy()) {
            return Err(CoreError::MetadataDbNotFound(
                library_root.display().to_string(),
            ));
        }

        let requested_path = request.path.trim();
        if requested_path.is_empty() {
            return Err(CoreError::Config("LIBRARY_PATH_REQUIRED".into()));
        }
        let source_path = request
            .source_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned);
        let path = if requested_path == requested_library_root {
            library_root.to_string_lossy().into_owned()
        } else {
            requested_path.to_owned()
        };
        let name = request
            .name
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned)
            .or_else(|| {
                library_root
                    .file_name()
                    .and_then(|value| value.to_str())
                    .map(ToOwned::to_owned)
            })
            .filter(|value| !value.is_empty())
            .ok_or_else(|| CoreError::Config("LIBRARY_NAME_REQUIRED".into()))?;
        let id = Uuid::new_v4().to_string();
        let book_count =
            crate::repositories::calibre::CatalogRepository::validate_calibre_metadata(
                &library_root.join("metadata.db"),
            )
            .await?;
        let library = Library {
            id: id.clone(),
            name,
            path,
            library_type: LibraryType::Calibre,
            book_count,
            metadata_uri: request.metadata_uri,
            added_at: request.added_at,
            data_source_id: None,
            source_type: Some(LibrarySourceType::Local),
            source_path,
            metadata_etag: None,
            security_scoped_bookmark: request.security_scoped_bookmark,
        };

        config::ConfigService::ensure_library_can_add(config_path, &library)?;

        let sidecar_root = sidecar_parent.join(&id);
        if sidecar_root.exists() {
            return Err(CoreError::Config("LIBRARY_CONTAINER_ALREADY_EXISTS".into()));
        }
        let result = (|| {
            crate::database::ensure_library_data_dir(
                sidecar_root
                    .to_str()
                    .ok_or_else(|| CoreError::Config("LIBRARY_PATH_INVALID_UTF8".into()))?,
            )?;
            let state = config::ConfigService::add_library(config_path, library.clone())?;
            Ok((state, library))
        })();

        if result.is_err() {
            let _ = std::fs::remove_dir_all(&sidecar_root);
        }
        result
    }

    pub async fn add_remote(
        config_path: &Path,
        request: RemoteLibraryRequest,
        credential: &RemoteCredential,
    ) -> Result<(AppConfig, Library), CoreError> {
        validate_request(config_path, &request)?;
        let config_snapshot = config::ConfigService::load(config_path)?
            .ok_or_else(|| CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        let source = config_snapshot
            .data_sources
            .iter()
            .find(|source| source.id() == request.data_source_id)
            .ok_or_else(|| {
                CoreError::NotFound(format!("DATASOURCE_NOT_FOUND: {}", request.data_source_id))
            })?;
        let source_type = remote_source_type(source)?;
        let source_name = source.name().to_owned();
        let operator = storage::build_remote_operator(source, credential)?;
        add_remote_library_with_operator(config_path, request, source_type, &source_name, &operator)
            .await
    }

    pub async fn refresh_remote(
        config_path: &Path,
        library_id: &str,
        local_root_path: &Path,
        credential: &RemoteCredential,
    ) -> Result<(AppConfig, Library), CoreError> {
        let config_snapshot = config::ConfigService::load(config_path)?
            .ok_or_else(|| CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        let library = config_snapshot
            .libraries
            .iter()
            .find(|library| library.id == library_id)
            .cloned()
            .ok_or_else(|| CoreError::LibraryNotFound(library_id.to_owned()))?;
        if library.library_type != LibraryType::Calibre {
            return Err(CoreError::Config("LIBRARY_NOT_CALIBRE".into()));
        }
        if !library.is_remote() {
            return Err(CoreError::Config("LIBRARY_NOT_REMOTE".into()));
        }
        Self::validate_registered_roots(config_path, &library, None, local_root_path)?;
        let data_source_id = library
            .data_source_id
            .as_deref()
            .ok_or_else(|| CoreError::Config("REMOTE_LIBRARY_MISSING_DATASOURCE".into()))?;
        let source = config_snapshot
            .data_sources
            .iter()
            .find(|source| source.id() == data_source_id)
            .ok_or_else(|| {
                CoreError::NotFound(format!("DATASOURCE_NOT_FOUND: {data_source_id}"))
            })?;
        remote_source_type(source)?;
        let operator = storage::build_remote_operator(source, credential)?;
        let source_path = library
            .source_path
            .as_deref()
            .ok_or_else(|| CoreError::Config("REMOTE_LIBRARY_MISSING_SOURCE_PATH".into()))?;
        let (book_count, _operation) =
            download_and_validate_metadata(&operator, source_path, local_root_path).await?;
        let mut next_library = library;
        next_library.book_count = book_count;
        let state = config::ConfigService::replace_library(config_path, next_library.clone())?;
        Ok((state, next_library))
    }

    /// Both platforms keep the app-owned container beside config.json. The
    /// registered source path may point at the user's library or an old sandbox.
    pub async fn remove(path: &Path, id: &str) -> Result<AppConfig, CoreError> {
        Self::remove_with_cleanup(path, id, || Ok(())).await
    }

    /// Run platform cleanup after draining work but before committing removal.
    pub async fn remove_with_cleanup(
        path: &Path,
        id: &str,
        cleanup: impl FnOnce() -> Result<(), CoreError> + Send + 'static,
    ) -> Result<AppConfig, CoreError> {
        let container = crate::library::app_library_container(path, id)?;
        let removal = crate::database::close_library_store(&container).await?;
        let path = path.to_owned();
        let id = id.to_owned();
        tokio::task::spawn_blocking(move || {
            let Some(current) = config::ConfigService::load(&path)? else {
                return Err(CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()));
            };
            if !current.libraries.iter().any(|library| library.id == id) {
                crate::library::removal::cleanup(&path, &id)?;
                return Ok(current);
            }
            cleanup()?;
            let config = config::ConfigService::remove_library(&path, &id)?;
            removal.commit();
            if let Err(error) = crate::library::removal::cleanup(&path, &id) {
                tracing::warn!(%id, %error, "Library cleanup will retry on startup");
            }
            Ok(config)
        })
        .await
        .map_err(std::io::Error::other)?
    }

    pub fn switch(path: &Path, id: &str) -> Result<AppConfig, CoreError> {
        config::ConfigService::switch_library(path, id)
    }
}

fn resolve_empty_library_root(value: &str) -> Result<(PathBuf, bool), CoreError> {
    if value.is_empty() {
        return Err(CoreError::Config("LIBRARY_ROOT_PATH_REQUIRED".into()));
    }
    let requested = PathBuf::from(value);
    let requested = if requested.is_absolute() {
        requested
    } else {
        std::env::current_dir()?.join(requested)
    };
    let existed = requested.exists();
    let root = if existed {
        dunce::canonicalize(&requested)
            .map_err(|error| CoreError::Config(format!("INVALID_LIBRARY_PATH: {error}")))?
    } else {
        let parent = requested
            .parent()
            .ok_or_else(|| CoreError::Config("INVALID_LIBRARY_PATH".into()))?;
        let name = requested
            .file_name()
            .ok_or_else(|| CoreError::Config("INVALID_LIBRARY_PATH".into()))?;
        dunce::canonicalize(parent)
            .map_err(|error| CoreError::Config(format!("INVALID_LIBRARY_PATH: {error}")))?
            .join(name)
    };
    if existed {
        if !root.is_dir() {
            return Err(CoreError::Config("LIBRARY_ROOT_NOT_DIRECTORY".into()));
        }
        if std::fs::read_dir(&root)?.next().transpose()?.is_some() {
            return Err(CoreError::LibraryRootNotEmpty);
        }
    }
    Ok((root, !existed))
}

fn managed_parent(config_path: &Path, supplied: Option<&str>) -> Result<PathBuf, CoreError> {
    let root = crate::library::app_libraries_root(config_path)?;
    if let Some(value) = supplied.map(str::trim) {
        if value.is_empty() {
            return Err(CoreError::Config("LIBRARIES_ROOT_PATH_REQUIRED".into()));
        }
        if Path::new(value) != root {
            return Err(CoreError::Config("LIBRARY_SIDECAR_ROOT_MISMATCH".into()));
        }
    }
    Ok(root)
}

fn resolve_existing_library_root(value: &str) -> Result<PathBuf, CoreError> {
    if value.is_empty() {
        return Err(CoreError::Config("LIBRARY_ROOT_PATH_REQUIRED".into()));
    }
    let requested = PathBuf::from(value);
    let requested = if requested.is_absolute() {
        requested
    } else {
        std::env::current_dir()?.join(requested)
    };
    let root = dunce::canonicalize(&requested)
        .map_err(|error| CoreError::Config(format!("INVALID_LIBRARY_PATH: {error}")))?;
    if !root.is_dir() {
        return Err(CoreError::Config("LIBRARY_ROOT_NOT_DIRECTORY".into()));
    }
    Ok(root)
}

fn write_myreader_marker(
    library_root: &Path,
    marker: &MyReaderLibraryMarker,
) -> Result<(), CoreError> {
    let path = library_root.join(MYREADER_LIBRARY_MARKER_RELATIVE_PATH);
    let parent = path
        .parent()
        .ok_or_else(|| CoreError::Config("MYREADER_LIBRARY_MARKER_PATH_INVALID".into()))?;
    std::fs::create_dir_all(parent)?;
    let temporary = parent.join(format!("library.json.{}.tmp", Uuid::new_v4()));
    let mut bytes = serde_json::to_vec_pretty(marker)?;
    bytes.push(b'\n');
    std::fs::write(&temporary, bytes)?;
    if let Err(error) = std::fs::rename(&temporary, &path) {
        let _ = std::fs::remove_file(&temporary);
        return Err(error.into());
    }
    Ok(())
}

fn rollback_local_myreader_creation(
    library_root: &Path,
    sidecar_root: &Path,
    created_library_root: bool,
) {
    let _ = std::fs::remove_dir_all(sidecar_root);
    let _ = std::fs::remove_file(library_root.join(MYREADER_LIBRARY_MARKER_RELATIVE_PATH));
    let _ = std::fs::remove_dir(library_root.join(".myreader"));
    let _ = std::fs::remove_dir(library_root.join("Books"));
    if created_library_root {
        let _ = std::fs::remove_dir(library_root);
    }
}

#[allow(clippy::too_many_arguments)]
async fn create_remote_myreader_with_operators(
    config_path: &Path,
    request: RemoteLibraryRequest,
    source_type: LibrarySourceType,
    source_name: &str,
    recorded_at_ms: i64,
    base_operator: &Operator,
    scoped_operator: &Operator,
) -> Result<(AppConfig, Library), CoreError> {
    let source_path = storage::normalize_remote_path(&request.source_path)?;
    let (library, local_root) = remote_myreader_registration(
        &request,
        source_type,
        source_name,
        &source_path,
        config_path,
    )?;
    config::ConfigService::ensure_library_can_add(config_path, &library)?;
    if local_root.exists() {
        return Err(CoreError::Config("LIBRARY_CONTAINER_ALREADY_EXISTS".into()));
    }

    let marker = MyReaderLibraryMarker::new(&Uuid::new_v4().to_string())
        .map_err(CoreError::DataIntegrity)?;
    let result = async {
        create_remote_myreader_directories(base_operator, &source_path).await?;
        write_remote_myreader_marker(base_operator, &source_path, &marker).await?;
        initialize_local_myreader_cache(&local_root, &marker, recorded_at_ms).await?;
        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_root,
            &local_root,
            recorded_at_ms,
            SidecarSyncMode::PushOnly,
            scoped_operator,
            true,
        )
        .await?;
        let state = config::ConfigService::add_library(config_path, library.clone())?;
        Ok((state, library.clone()))
    }
    .await;

    if result.is_err() {
        let _ = std::fs::remove_dir_all(&local_root);
        rollback_remote_myreader_creation(base_operator, &source_path).await;
    }
    result
}

#[allow(clippy::too_many_arguments)]
async fn open_remote_myreader_with_operators(
    config_path: &Path,
    request: RemoteLibraryRequest,
    source_type: LibrarySourceType,
    source_name: &str,
    recorded_at_ms: i64,
    base_operator: &Operator,
    scoped_operator: &Operator,
) -> Result<(AppConfig, Library), CoreError> {
    let source_path = storage::normalize_remote_path(&request.source_path)?;
    let marker = read_remote_myreader_marker(base_operator, &source_path).await?;
    let snapshots = crate::sync::storage::StorageAdapter::new(scoped_operator)
        .load_range(&crate::sync::storage::snapshot_prefix(&marker.library_uuid))
        .await?;
    if snapshots.is_empty() {
        return Err(CoreError::DataIntegrity(
            "REMOTE_MYREADER_AUTOMERGE_SNAPSHOT_NOT_FOUND".into(),
        ));
    }

    let (mut library, local_root) = remote_myreader_registration(
        &request,
        source_type,
        source_name,
        &source_path,
        config_path,
    )?;
    config::ConfigService::ensure_library_can_add(config_path, &library)?;
    if local_root.exists() {
        return Err(CoreError::Config("LIBRARY_CONTAINER_ALREADY_EXISTS".into()));
    }

    let result = async {
        initialize_local_myreader_cache(&local_root, &marker, recorded_at_ms).await?;
        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_root,
            &local_root,
            recorded_at_ms,
            SidecarSyncMode::Full,
            scoped_operator,
            true,
        )
        .await?;
        library.book_count = u64::try_from(
            CatalogRepository::open_myreader(&local_root, &local_root)
                .await?
                .get_book_count()
                .await?,
        )
        .unwrap_or(u64::MAX);
        let state = config::ConfigService::add_library(config_path, library.clone())?;
        Ok((state, library.clone()))
    }
    .await;

    if result.is_err() {
        let _ = std::fs::remove_dir_all(&local_root);
    }
    result
}

fn remote_myreader_registration(
    request: &RemoteLibraryRequest,
    source_type: LibrarySourceType,
    source_name: &str,
    source_path: &str,
    config_path: &Path,
) -> Result<(Library, PathBuf), CoreError> {
    let id = Uuid::new_v4().to_string();
    let local_root = managed_parent(config_path, Some(&request.libraries_root_path))?.join(&id);
    let public_root = request
        .libraries_root_uri
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .map(|root| format!("{}/{}", root.trim_end_matches('/'), id))
        .unwrap_or_else(|| local_root.to_string_lossy().into_owned());
    let name = request
        .name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| source_path.rsplit('/').next().map(ToOwned::to_owned))
        .filter(|value| !value.is_empty())
        .or_else(|| {
            let name = source_name.trim();
            (!name.is_empty()).then(|| name.to_owned())
        })
        .ok_or_else(|| CoreError::Config("LIBRARY_NAME_REQUIRED".into()))?;
    Ok((
        Library {
            id,
            name,
            path: public_root,
            library_type: LibraryType::MyReader,
            book_count: 0,
            metadata_uri: None,
            added_at: request.added_at,
            data_source_id: Some(request.data_source_id.clone()),
            source_type: Some(source_type),
            source_path: Some(if source_path.is_empty() {
                "/".into()
            } else {
                format!("/{source_path}")
            }),
            metadata_etag: None,
            security_scoped_bookmark: None,
        },
        local_root,
    ))
}

async fn initialize_local_myreader_cache(
    local_root: &Path,
    marker: &MyReaderLibraryMarker,
    recorded_at_ms: i64,
) -> Result<(), CoreError> {
    std::fs::create_dir_all(local_root.join("Books"))?;
    write_myreader_marker(local_root, marker)?;
    let context = LibraryContext::open(local_root).await?;
    let database_path = context.path();
    let identity = context.identity_for_uuid(&marker.library_uuid).await?;
    ensure_database_document(database_path, &identity, recorded_at_ms).await?;
    Ok(())
}

async fn ensure_remote_myreader_create_target(
    operator: &Operator,
    source_path: &str,
) -> Result<(), CoreError> {
    let prefix = if source_path.is_empty() {
        "/".to_owned()
    } else {
        format!("{source_path}/")
    };
    // OpenDAL 0.51's OneDrive backend reports every missing path ending in `/`
    // as an empty directory, so only stat the normalized target path.
    if remote_path_exists(operator, source_path).await? {
        return Err(CoreError::LibraryFolderAlreadyExists);
    }
    let entries = match operator.list(&prefix).await {
        Ok(entries) => entries,
        Err(error) if error.kind() == opendal::ErrorKind::NotFound => Vec::new(),
        Err(error) => return Err(storage::storage_error(error)),
    };
    if entries.iter().any(|entry| {
        let relative = entry.path().trim_end_matches('/');
        relative != source_path.trim_end_matches('/')
    }) {
        return Err(CoreError::LibraryFolderAlreadyExists);
    }
    Ok(())
}

async fn remote_path_exists(operator: &Operator, path: &str) -> Result<bool, CoreError> {
    if path.is_empty() {
        return Ok(true);
    }
    match operator.stat(path).await {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == opendal::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(storage::storage_error(error)),
    }
}

async fn create_remote_myreader_directories(
    operator: &Operator,
    source_path: &str,
) -> Result<(), CoreError> {
    if !source_path.is_empty() {
        operator
            .create_dir(&format!("{source_path}/"))
            .await
            .map_err(storage::storage_error)?;
    }
    for relative in [".myreader", "Books"] {
        let path = storage::join_remote_path(source_path, relative)?;
        operator
            .create_dir(&format!("{path}/"))
            .await
            .map_err(storage::storage_error)?;
    }
    Ok(())
}

async fn write_remote_myreader_marker(
    operator: &Operator,
    source_path: &str,
    marker: &MyReaderLibraryMarker,
) -> Result<(), CoreError> {
    let path = storage::join_remote_path(source_path, MYREADER_LIBRARY_MARKER_RELATIVE_PATH)?;
    let mut bytes = serde_json::to_vec_pretty(marker)?;
    bytes.push(b'\n');
    operator
        .write(&path, bytes)
        .await
        .map(|_| ())
        .map_err(storage::storage_error)
}

async fn read_remote_myreader_marker(
    operator: &Operator,
    source_path: &str,
) -> Result<MyReaderLibraryMarker, CoreError> {
    let path = storage::join_remote_path(source_path, MYREADER_LIBRARY_MARKER_RELATIVE_PATH)?;
    let bytes = operator.read(&path).await.map_err(|error| {
        if error.kind() == opendal::ErrorKind::NotFound {
            CoreError::LibraryMarkerNotFound(path.clone())
        } else {
            storage::storage_error(error)
        }
    })?;
    let marker =
        serde_json::from_slice::<MyReaderLibraryMarker>(&bytes.to_vec()).map_err(|error| {
            CoreError::DataIntegrity(format!("MYREADER_LIBRARY_MARKER_INVALID: {error}"))
        })?;
    marker.validate().map_err(|error| {
        CoreError::DataIntegrity(format!("MYREADER_LIBRARY_MARKER_INVALID: {error}"))
    })?;
    Ok(marker)
}

async fn rollback_remote_myreader_creation(operator: &Operator, source_path: &str) {
    if source_path.is_empty() {
        return;
    }
    let _ = operator
        .delete_with(&format!("{source_path}/"))
        .recursive(true)
        .await;
}

async fn add_remote_library_with_operator(
    config_path: &Path,
    request: RemoteLibraryRequest,
    source_type: LibrarySourceType,
    source_name: &str,
    operator: &Operator,
) -> Result<(AppConfig, Library), CoreError> {
    let source_path = storage::normalize_remote_path(&request.source_path)?;
    let id = Uuid::new_v4().to_string();
    let local_root = managed_parent(config_path, Some(&request.libraries_root_path))?.join(&id);
    let public_root = request
        .libraries_root_uri
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .map(|root| format!("{}/{}", root.trim_end_matches('/'), id))
        .unwrap_or_else(|| local_root.to_string_lossy().into_owned());
    let name = request
        .name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| source_path.rsplit('/').next().map(ToOwned::to_owned))
        .filter(|value| !value.is_empty())
        .or_else(|| {
            let name = source_name.trim();
            (!name.is_empty()).then(|| name.to_owned())
        })
        .ok_or_else(|| CoreError::Config("LIBRARY_NAME_REQUIRED".into()))?;
    let mut library = Library {
        id,
        name,
        path: public_root.clone(),
        library_type: LibraryType::Calibre,
        book_count: 0,
        metadata_uri: Some(format!("{public_root}/metadata.db")),
        added_at: request.added_at,
        data_source_id: Some(request.data_source_id),
        source_type: Some(source_type),
        source_path: Some(format!("/{source_path}")),
        metadata_etag: None,
        security_scoped_bookmark: None,
    };

    config::ConfigService::ensure_library_can_add(config_path, &library)?;
    if local_root.exists() {
        return Err(CoreError::Config("LIBRARY_CONTAINER_ALREADY_EXISTS".into()));
    }
    std::fs::create_dir_all(&local_root)?;

    let result = async {
        crate::database::ensure_library_data_dir(
            local_root
                .to_str()
                .ok_or_else(|| CoreError::Config("LIBRARY_PATH_INVALID_UTF8".into()))?,
        )?;
        let (count, _operation) =
            download_and_validate_metadata(operator, &source_path, &local_root).await?;
        library.book_count = count;
        let state = config::ConfigService::add_library(config_path, library.clone())?;
        Ok((state, library.clone()))
    }
    .await;

    if result.is_err() {
        let _ = std::fs::remove_dir_all(&local_root);
    }
    result
}

fn remote_source_type(source: &DataSource) -> Result<LibrarySourceType, CoreError> {
    let kind = source.source_type();
    if kind.is_remote() {
        Ok(kind)
    } else {
        Err(CoreError::Config("DATASOURCE_NOT_REMOTE".into()))
    }
}

fn ensure_remote_source_writable(source: &DataSource) -> Result<(), CoreError> {
    remote_source_type(source)?;
    if source.readonly() {
        return Err(CoreError::Config("DATASOURCE_READ_ONLY".into()));
    }
    Ok(())
}

fn validate_remote_myreader_request(
    config_path: &Path,
    request: &RemoteLibraryRequest,
    recorded_at_ms: i64,
) -> Result<(), CoreError> {
    if recorded_at_ms < 0 {
        return Err(CoreError::Config("RECORDED_AT_INVALID".into()));
    }
    validate_request(config_path, request)
}

fn validate_request(config_path: &Path, request: &RemoteLibraryRequest) -> Result<(), CoreError> {
    if request.data_source_id.trim().is_empty() {
        return Err(CoreError::Config("DATASOURCE_ID_REQUIRED".into()));
    }
    managed_parent(config_path, Some(&request.libraries_root_path))?;
    storage::normalize_remote_path(&request.source_path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::sync::persistence::{ensure_database_document, ensure_database_identity};
    use std::io::{Cursor, Write};

    use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
    use opendal::services::Fs;
    use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

    use super::*;

    #[tokio::test]
    async fn refresh_only_writes_its_registered_cache_and_cannot_resurrect_it() {
        use tokio::{
            io::{AsyncReadExt, AsyncWriteExt},
            net::TcpListener,
            time::{timeout, Duration},
        };

        let app = tempfile::tempdir().unwrap();
        let config = app.path().join("config.json");
        let target = app.path().join("libraries/remote");
        let other = app.path().join("libraries/other");
        std::fs::create_dir_all(&other).unwrap();
        std::fs::write(other.join("metadata.db"), b"other books").unwrap();
        let db = app.path().join("remote.db");
        seed_calibre_database(&db);
        let bytes = std::fs::read(db).unwrap();
        let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let state = serde_json::from_value(serde_json::json!({
            "dataSources": [{"id":"source", "name":"Server", "type":"webdav",
                "endpoint":format!("http://{}",server.local_addr().unwrap()), "username":"fixture", "hasPassword":true}],
            "libraries":[{"id":"remote","name":"Remote","path":"file:///old/libraries/remote","sourceType":"webdav",
                "dataSourceId":"source","sourcePath":"/books"},
                {"id":"other","name":"Other","path":other}]
        })).unwrap();
        config::ConfigService::save(&config, state).unwrap();
        let credential = RemoteCredential::Webdav {
            password: "stub".into(),
        };
        let limit = Duration::from_secs(5);
        let wrong = LibraryService::refresh_remote(&config, "remote", &other, &credential);
        assert!(
            matches!(timeout(limit, wrong).await.unwrap(), Err(CoreError::Config(e)) if e == "LIBRARY_CONTENT_ROOT_MISMATCH")
        );
        assert_eq!(
            std::fs::read(other.join("metadata.db")).unwrap(),
            b"other books"
        );

        for remove in [false, true] {
            let refresh = LibraryService::refresh_remote(&config, "remote", &target, &credential);
            let respond = async {
                let (mut stream, _) = server.accept().await.unwrap();
                let mut request = [0; 2048];
                let n = stream.read(&mut request).await.unwrap();
                assert!(request[..n].starts_with(b"GET /books/metadata.db "));
                if remove {
                    LibraryService::remove(&config, "remote").await.unwrap();
                    assert!(!target.exists());
                }
                stream
                    .write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            bytes.len()
                        )
                        .as_bytes(),
                    )
                    .await
                    .unwrap();
                stream.write_all(&bytes).await.unwrap();
            };
            let (result, ()) = timeout(limit, async { tokio::join!(refresh, respond) })
                .await
                .unwrap();
            if remove {
                assert!(
                    matches!(result, Err(CoreError::NotFound(e)) if e == "LIBRARY_DATABASE_REMOVED")
                );
                assert!(!target.exists());
                let state = config::ConfigService::load(&config).unwrap().unwrap();
                assert_eq!(state.libraries.len(), 1);
                assert_eq!(state.libraries[0].id, "other");
            } else {
                assert_eq!(result.unwrap().1.book_count, 1);
                assert_eq!(std::fs::read(target.join("metadata.db")).unwrap(), bytes);
            }
        }
    }

    #[tokio::test]
    async fn rejects_custom_managed_roots_before_creating_local_or_remote_state() {
        let app = tempfile::tempdir().unwrap();
        let path = app.path().join("config.json");
        let alternate = app.path().join("other");
        let root = alternate.to_string_lossy().into_owned();
        let result = LibraryService::create_managed_local_myreader(
            &path,
            ManagedLocalLibraryRequest {
                libraries_root_path: root.clone(),
                libraries_root_uri: None,
                name: "Books".into(),
                added_at: None,
            },
            1,
        )
        .await;
        assert!(
            matches!(result, Err(CoreError::Config(e)) if e == "LIBRARY_SIDECAR_ROOT_MISMATCH")
        );
        let external = app.path().join("external");
        let local = LocalLibraryRequest {
            library_root_path: external.display().to_string(),
            path: external.display().to_string(),
            source_path: None,
            sidecar_container_parent_path: Some(root.clone()),
            name: None,
            metadata_uri: None,
            added_at: None,
            security_scoped_bookmark: None,
        };
        for result in [
            LibraryService::create_local_myreader(&path, local.clone(), 1).await,
            LibraryService::open_local_myreader(&path, local.clone(), 1).await,
            LibraryService::add_local(&path, local).await,
        ] {
            assert!(
                matches!(result, Err(CoreError::Config(e)) if e == "LIBRARY_SIDECAR_ROOT_MISMATCH")
            );
        }
        let remote = RemoteLibraryRequest {
            data_source_id: "source".into(),
            source_path: "/books".into(),
            libraries_root_path: root,
            libraries_root_uri: None,
            name: None,
            added_at: None,
        };
        let credential = RemoteCredential::Webdav {
            password: "stub".into(),
        };
        for result in [
            LibraryService::add_remote(&path, remote.clone(), &credential).await,
            LibraryService::create_remote_myreader(&path, remote.clone(), &credential, 1).await,
            LibraryService::open_remote_myreader(&path, remote, &credential, 1).await,
        ] {
            assert!(
                matches!(result, Err(CoreError::Config(e)) if e == "LIBRARY_SIDECAR_ROOT_MISMATCH")
            );
        }
        assert!(!alternate.exists());
        assert!(!external.exists());
        assert!(!path.exists());
    }

    #[tokio::test]
    async fn remove_library_drains_transactions_and_is_idempotent_for_concurrent_callers() {
        use sea_orm::TransactionTrait;

        let app = tempfile::tempdir().unwrap();
        let config_path = app.path().join("config.json");
        let id = "旧书库 #1";
        let container = app.path().join("libraries").join(id);
        let source = app.path().join("external");
        std::fs::create_dir(&source).unwrap();
        std::fs::write(source.join("book.epub"), b"original").unwrap();
        let config = serde_json::from_value(serde_json::json!({
            "libraries": [{"id": id, "name": "Books", "path": source}],
            "activeLibraryId": id,
        }))
        .unwrap();
        config::ConfigService::save(&config_path, config).unwrap();
        let context = LibraryContext::open(&container).await.unwrap();
        let transaction = context.database().begin().await.unwrap();
        let mut removal = Box::pin(LibraryService::remove(&config_path, id));
        assert!(futures::poll!(removal.as_mut()).is_pending());
        assert!(LibraryContext::open(&container).await.is_err());
        transaction.commit().await.unwrap();
        let (first, second) = tokio::join!(removal, LibraryService::remove(&config_path, id));
        let state = first.unwrap();
        assert_eq!(state, second.unwrap());
        assert!(state.libraries.is_empty());
        assert!(state.active_library_id.is_none());
        assert!(context.database().ping().await.is_err());
        assert!(LibraryContext::open(&container).await.is_err());
        assert!(!container.exists());
        assert_eq!(
            std::fs::read(source.join("book.epub")).unwrap(),
            b"original"
        );
    }

    #[tokio::test]
    async fn remove_library_never_deletes_unknown_or_traversal_paths() {
        let app = tempfile::tempdir().unwrap();
        let config_path = app.path().join("config.json");
        let other = app.path().join("libraries/other");
        std::fs::create_dir_all(&other).unwrap();
        let config = config::ConfigService::save(&config_path, AppConfig::empty()).unwrap();
        for id in ["", "..", "../other", "other/.", "..\\other", "/other"] {
            assert!(matches!(
                LibraryService::remove(&config_path, id).await,
                Err(CoreError::Config(_))
            ));
        }
        assert_eq!(
            LibraryService::remove(&config_path, "other").await.unwrap(),
            config
        );
        assert!(other.is_dir());
    }

    #[test]
    fn remove_library_restores_the_container_if_config_cannot_be_updated() {
        let app = tempfile::tempdir().unwrap();
        let container = app.path().join("libraries/one");
        std::fs::create_dir_all(&container).unwrap();
        std::fs::write(container.join("book.epub"), b"original").unwrap();
        let config_path = app.path().join("config.json");
        std::fs::write(&config_path, b"invalid json").unwrap();
        assert!(
            crate::library::removal::unregister(&config_path, "one", || {
                config::ConfigService::remove_library(&config_path, "one")
            })
            .is_err()
        );
        assert_eq!(
            std::fs::read(container.join("book.epub")).unwrap(),
            b"original"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn remove_library_rejects_a_linked_container_root() {
        let app = tempfile::tempdir().unwrap();
        let source = tempfile::tempdir().unwrap();
        let config_path = app.path().join("config.json");
        std::fs::create_dir(source.path().join("one")).unwrap();
        std::os::unix::fs::symlink(source.path(), app.path().join("libraries")).unwrap();
        let state = serde_json::from_value(serde_json::json!({
            "libraries": [{"id": "one", "name": "Books", "path": source.path()}]
        }))
        .unwrap();
        let saved = config::ConfigService::save(&config_path, state).unwrap();
        assert!(LibraryService::remove(&config_path, "one").await.is_err());
        assert_eq!(
            config::ConfigService::load(&config_path).unwrap(),
            Some(saved)
        );
        assert!(source.path().join("one").is_dir());
    }

    #[test]
    fn marker_read_errors_only_report_missing_when_the_file_is_absent() {
        let directory = tempfile::tempdir().unwrap();
        assert!(matches!(
            LibraryService::read_myreader_marker(directory.path()),
            Err(CoreError::LibraryMarkerNotFound(_))
        ));
        // A directory at the file path is an I/O failure, not permission to try Calibre.
        std::fs::create_dir_all(directory.path().join(MYREADER_LIBRARY_MARKER_RELATIVE_PATH))
            .unwrap();
        assert!(matches!(
            LibraryService::read_myreader_marker(directory.path()),
            Err(CoreError::Io(_))
        ));
    }

    fn seed_calibre_database(path: &Path) {
        let connection = rusqlite::Connection::open(path).unwrap();
        connection
            .execute_batch(include_str!("../../tests/fixtures/calibre_books.sql"))
            .unwrap();
        connection
            .execute_batch(
                "CREATE TABLE data (book INTEGER, format TEXT, name TEXT, uncompressed_size INTEGER);
                 CREATE TABLE library_id (uuid TEXT NOT NULL);
                 INSERT INTO library_id VALUES ('018f2f8d-980b-40ef-b72e-c6e86cb7cc28');",
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO books (id, title, sort, last_modified) VALUES (1, 'Book', 'Book', '2026-01-01')",
                [],
            )
            .unwrap();
    }

    fn write_cbz_fixture(path: &Path) {
        let mut cover = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(RgbImage::from_pixel(8, 12, Rgb([190, 60, 30])))
            .write_to(&mut cover, ImageFormat::Png)
            .unwrap();
        let file = std::fs::File::create(path).unwrap();
        let mut archive = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        archive.start_file("ComicInfo.xml", options).unwrap();
        archive
            .write_all(
                br#"<ComicInfo><Title>The Dispossessed</Title><Writer>Ursula K. Le Guin</Writer></ComicInfo>"#,
            )
            .unwrap();
        archive.start_file("page1.png", options).unwrap();
        archive.write_all(cover.get_ref()).unwrap();
        archive.finish().unwrap();
    }

    #[tokio::test]
    async fn should_validate_count_and_persist_when_local_library_is_added() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let library_root = directory.path().join("Ursula K. Le Guin");
        let sidecars = directory.path().join("libraries");
        std::fs::create_dir_all(&library_root).unwrap();
        seed_calibre_database(&library_root.join("metadata.db"));

        let (state, library) = LibraryService::add_local(
            &config_path,
            LocalLibraryRequest {
                library_root_path: library_root.to_string_lossy().into_owned(),
                path: "file:///library".into(),
                source_path: None,
                sidecar_container_parent_path: Some(sidecars.to_string_lossy().into_owned()),
                name: None,
                metadata_uri: Some("file:///library/metadata.db".into()),
                added_at: Some(1.0),
                security_scoped_bookmark: None,
            },
        )
        .await
        .unwrap();

        assert_eq!(library.name, "Ursula K. Le Guin");
        assert_eq!(library.book_count, 1);
        assert_eq!(library.path, "file:///library");
        assert_eq!(library.source_type, Some(LibrarySourceType::Local));
        assert_eq!(
            state.active_library_id.as_deref(),
            Some(library.id.as_str())
        );
        assert!(sidecars.join(&library.id).join(".myreader").is_dir());
    }

    #[tokio::test]
    async fn implicit_sidecar_uses_the_same_container_for_access_and_removal() {
        let app = tempfile::tempdir().unwrap();
        let config_path = app.path().join("config.json");
        let external = tempfile::tempdir().unwrap();
        let content = dunce::canonicalize(external.path()).unwrap();
        seed_calibre_database(&content.join("metadata.db"));
        let (_, library) = LibraryService::add_local(
            &config_path,
            LocalLibraryRequest {
                library_root_path: content.display().to_string(),
                path: content.display().to_string(),
                source_path: None,
                sidecar_container_parent_path: None,
                name: None,
                metadata_uri: None,
                added_at: None,
                security_scoped_bookmark: None,
            },
        )
        .await
        .unwrap();
        let container = app.path().join("libraries").join(&library.id);
        LibraryService::validate_registered_roots(
            &config_path,
            &library,
            Some(&container),
            &content,
        )
        .unwrap();
        assert!(container.join(".myreader").is_dir());
        assert!(!content.join(".myreader").exists());
        let credential = RemoteCredential::Webdav {
            password: "stub".into(),
        };
        let refresh =
            LibraryService::refresh_remote(&config_path, &library.id, &content, &credential).await;
        assert!(matches!(refresh, Err(CoreError::Config(e)) if e == "LIBRARY_NOT_REMOTE"));
        LibraryService::remove(&config_path, &library.id)
            .await
            .unwrap();
        assert!(!container.exists());
        assert!(content.join("metadata.db").is_file());
    }

    #[tokio::test]
    async fn should_reject_duplicate_when_local_library_path_already_exists() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let library_root = directory.path().join("Library");
        std::fs::create_dir_all(&library_root).unwrap();
        seed_calibre_database(&library_root.join("metadata.db"));
        let request = || LocalLibraryRequest {
            library_root_path: library_root.to_string_lossy().into_owned(),
            path: "file:///library".into(),
            source_path: None,
            sidecar_container_parent_path: Some(
                directory
                    .path()
                    .join("libraries")
                    .to_string_lossy()
                    .into_owned(),
            ),
            name: None,
            metadata_uri: Some("file:///library/metadata.db".into()),
            added_at: None,
            security_scoped_bookmark: None,
        };
        LibraryService::add_local(&config_path, request())
            .await
            .unwrap();

        let error = LibraryService::add_local(&config_path, request())
            .await
            .unwrap_err();

        assert!(error.to_string().contains("LIBRARY_ALREADY_EXISTS"));
    }

    #[tokio::test]
    async fn should_create_managed_local_myreader_inside_its_library_container() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let libraries_root = directory.path().join("libraries");

        let (state, library) = LibraryService::create_managed_local_myreader(
            &config_path,
            ManagedLocalLibraryRequest {
                libraries_root_path: libraries_root.to_string_lossy().into_owned(),
                libraries_root_uri: Some("file:///documents/libraries".into()),
                name: "Travel".into(),
                added_at: Some(1.0),
            },
            100,
        )
        .await
        .unwrap();

        let library_root = libraries_root.join(&library.id);
        let marker = LibraryService::read_myreader_marker(&library_root).unwrap();
        let database_path =
            crate::database::library_db_path(&library_root.to_string_lossy()).unwrap();
        let identity = crate::sync::persistence::ensure_database_identity(
            database_path.to_str().unwrap(),
            &marker.library_uuid,
        )
        .unwrap();

        assert_eq!(library.name, "Travel");
        assert_eq!(
            library.path,
            format!("file:///documents/libraries/{}", library.id)
        );
        assert_eq!(library.library_type, LibraryType::MyReader);
        assert_eq!(library.source_type, Some(LibrarySourceType::Local));
        assert_eq!(library.source_path, None);
        assert_eq!(
            state.active_library_id.as_deref(),
            Some(library.id.as_str())
        );
        assert!(library_root.join("Books").is_dir());
        assert!(database_path.is_file());
        assert_eq!(identity.library_uuid.as_str(), marker.library_uuid);
    }

    #[tokio::test]
    async fn should_create_owned_local_myreader_library_without_metadata_database() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let library_root = directory.path().join("My Library");
        let sidecars = directory.path().join("libraries");

        let (state, library) = LibraryService::create_local_myreader(
            &config_path,
            LocalLibraryRequest {
                library_root_path: library_root.to_string_lossy().into_owned(),
                path: library_root.to_string_lossy().into_owned(),
                source_path: Some("content://tree/primary%3ABooks".into()),
                sidecar_container_parent_path: Some(sidecars.to_string_lossy().into_owned()),
                name: None,
                metadata_uri: Some("must-not-be-used".into()),
                added_at: Some(1.0),
                security_scoped_bookmark: None,
            },
            100,
        )
        .await
        .unwrap();

        let marker = LibraryService::read_myreader_marker(&library_root).unwrap();
        let database_path =
            crate::database::library_db_path(&sidecars.join(&library.id).to_string_lossy())
                .unwrap();
        let pending =
            crate::sync::persistence::list_pending_outbox(database_path.to_str().unwrap()).unwrap();

        assert_eq!(library.library_type, LibraryType::MyReader);
        assert_eq!(library.source_type, Some(LibrarySourceType::Local));
        assert_eq!(
            library.source_path.as_deref(),
            Some("content://tree/primary%3ABooks")
        );
        assert_eq!(library.metadata_uri, None);
        assert_eq!(
            state.active_library_id.as_deref(),
            Some(library.id.as_str())
        );
        assert!(library_root.join("Books").is_dir());
        assert!(!library_root.join("metadata.db").exists());
        assert!(database_path.is_file());
        assert!(!pending.is_empty());
        assert_eq!(
            crate::sync::persistence::ensure_database_identity(
                database_path.to_str().unwrap(),
                &marker.library_uuid,
            )
            .unwrap()
            .library_uuid
            .as_str(),
            marker.library_uuid
        );
    }

    #[tokio::test]
    async fn should_reject_duplicate_local_source_path_across_mirrors() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let sidecars = directory.path().join("libraries");
        let request = |name: &str| LocalLibraryRequest {
            library_root_path: directory.path().join(name).to_string_lossy().into_owned(),
            path: directory.path().join(name).to_string_lossy().into_owned(),
            source_path: Some("content://tree/primary%3AShared".into()),
            sidecar_container_parent_path: Some(sidecars.to_string_lossy().into_owned()),
            name: Some(name.into()),
            metadata_uri: None,
            added_at: None,
            security_scoped_bookmark: None,
        };

        LibraryService::create_local_myreader(&config_path, request("mirror-one"), 100)
            .await
            .unwrap();
        let error = LibraryService::create_local_myreader(&config_path, request("mirror-two"), 200)
            .await
            .unwrap_err();

        assert!(error.to_string().contains("LIBRARY_ALREADY_EXISTS"));
    }

    #[tokio::test]
    async fn should_open_existing_local_myreader_library_from_shared_snapshot() {
        let directory = tempfile::tempdir().unwrap();
        let config_one = directory.path().join("device-one.json");
        let config_two = directory.path().join("device-two/config.json");
        let library_root = directory.path().join("Shared Library");
        let sidecars_one = directory.path().join("libraries");
        let sidecars_two = directory.path().join("device-two/libraries");
        std::fs::create_dir_all(&sidecars_one).unwrap();
        std::fs::create_dir_all(&sidecars_two).unwrap();

        let (_, created) = LibraryService::create_local_myreader(
            &config_one,
            LocalLibraryRequest {
                library_root_path: library_root.to_string_lossy().into_owned(),
                path: library_root.display().to_string(),
                source_path: None,
                sidecar_container_parent_path: Some(sidecars_one.to_string_lossy().into_owned()),
                name: Some("Shared Library".into()),
                metadata_uri: None,
                added_at: None,
                security_scoped_bookmark: None,
            },
            100,
        )
        .await
        .unwrap();
        let source_file = directory.path().join("book.epub");
        tokio::fs::write(&source_file, b"epub").await.unwrap();
        let catalog = crate::services::catalog::CatalogContext {
            config_path: config_one.display().to_string(),
            library_id: created.id.clone(),
            sidecar_root_path: sidecars_one.join(&created.id).display().to_string(),
            content_root_path: library_root.display().to_string(),
        };
        catalog
            .import_local_book(crate::models::ImportBookRequest {
                source_file_path: source_file.to_string_lossy().into_owned(),
                source_file_name: None,
                title: Some("Book".into()),
                authors: vec!["Author".into()],
                recorded_at_ms: 200,
                consume_source_file: false,
            })
            .await
            .unwrap();
        let operator = Operator::new(
            Fs::default().root(library_root.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &sidecars_one.join(&created.id),
            &library_root,
            300,
            SidecarSyncMode::PushOnly,
            &operator,
            true,
        )
        .await
        .unwrap();

        let (_, opened) = LibraryService::open_local_myreader(
            &config_two,
            LocalLibraryRequest {
                library_root_path: library_root.to_string_lossy().into_owned(),
                path: "file:///shared-library".into(),
                source_path: None,
                sidecar_container_parent_path: Some(sidecars_two.to_string_lossy().into_owned()),
                name: None,
                metadata_uri: None,
                added_at: None,
                security_scoped_bookmark: None,
            },
            400,
        )
        .await
        .unwrap();

        assert_eq!(opened.library_type, LibraryType::MyReader);
        assert_eq!(opened.book_count, 1);
        assert_eq!(
            crate::services::catalog::CatalogService::list_myreader_books(
                &sidecars_two.join(&opened.id),
                &library_root,
            )
            .await
            .unwrap()[0]
                .title,
            "Book"
        );
    }

    #[tokio::test]
    async fn should_complete_sidecar_sync_when_remote_import_upload_is_pending() {
        let directory = tempfile::tempdir().unwrap();
        let remote_root = directory.path().join("remote");
        let remote_library = remote_root.join("Books/Library");
        std::fs::create_dir_all(remote_root.join("Books")).unwrap();
        let base_operator = Operator::new(
            Fs::default().root(remote_root.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let scoped_operator = Operator::new(
            Fs::default().root(remote_library.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let config_path = directory.path().join("config.json");
        crate::services::config::ConfigService::load_or_initialize(
            &config_path,
            Some(crate::models::AppConfig {
                schema_version: crate::models::APP_CONFIG_SCHEMA_VERSION,
                data_sources: vec![DataSource::Webdav {
                    id: "source".into(),
                    name: "Source".into(),
                    enabled: true,
                    endpoint: "https://example.com".into(),
                    username: "reader".into(),
                    root_path: None,
                    has_password: true,
                    credential_reference: None,
                    readonly: None,
                    created_at: None,
                }],
                libraries: Vec::new(),
                active_library_id: None,
                ..crate::models::AppConfig::empty()
            }),
        )
        .unwrap();
        let libraries_root = directory.path().join("libraries");
        let (_, library) = create_remote_myreader_with_operators(
            &config_path,
            RemoteLibraryRequest {
                data_source_id: "source".into(),
                source_path: "Books/Library".into(),
                libraries_root_path: libraries_root.to_string_lossy().into_owned(),
                libraries_root_uri: None,
                name: Some("Remote Library".into()),
                added_at: None,
            },
            LibrarySourceType::Webdav,
            "Source",
            100,
            &base_operator,
            &scoped_operator,
        )
        .await
        .unwrap();
        let local_root = libraries_root.join(&library.id);
        let source_file = directory.path().join("The Dispossessed.cbz");
        write_cbz_fixture(&source_file);
        let sync_lock = crate::services::sync::library_sync_lock(&local_root).unwrap();
        let sync_guard = sync_lock.lock().await;
        // Keep the lock held to prove staging is independent of sync. Allow slow file/SQLite
        // I/O on CI; the deadline only guards against a lock-order regression.
        let catalog = crate::services::catalog::CatalogContext {
            config_path: config_path.display().to_string(),
            library_id: library.id.clone(),
            sidecar_root_path: local_root.display().to_string(),
            content_root_path: local_root.display().to_string(),
        };
        let imported = tokio::time::timeout(
            std::time::Duration::from_secs(30),
            catalog.stage_remote_book_import(crate::models::ImportBookRequest {
                source_file_path: source_file.to_string_lossy().into_owned(),
                source_file_name: None,
                title: None,
                authors: vec!["Ursula K. Le Guin".into()],
                recorded_at_ms: 200,
                consume_source_file: true,
            }),
        )
        .await
        .expect("remote import must not wait for the background sync lock")
        .unwrap();
        drop(sync_guard);
        assert!(!source_file.exists());

        let local_books =
            crate::services::catalog::CatalogService::list_myreader_books(&local_root, &local_root)
                .await
                .unwrap();
        assert_eq!(local_books.len(), 1);
        assert_eq!(local_books[0].id, imported.id);
        assert!(
            crate::services::content::ContentService::has_pending_book_imports(&local_root)
                .await
                .unwrap()
        );
        assert_eq!(
            crate::services::book_transfer::BookTransferService::pending_book_uuids(&local_root)
                .await
                .unwrap(),
            vec![imported.uuid.clone().expect("imported book UUID")]
        );
        assert!(
            crate::services::book_transfer::BookTransferService::has_local_only_books(&local_root)
                .await
                .unwrap()
        );
        let queued_state = crate::services::content::ContentService::list_file_states(&local_root)
            .await
            .unwrap()
            .into_iter()
            .find(|state| state.local_state == crate::models::FileLocalState::DirtyPush)
            .unwrap();
        assert!(queued_state.is_locally_available());
        assert!(local_root.join(&queued_state.path).is_file());
        let cover_path = format!("{}/cover.jpg", imported.path);
        assert!(local_root.join(&cover_path).is_file());
        assert!(!scoped_operator.exists(&queued_state.path).await.unwrap());
        assert!(!scoped_operator.exists(&cover_path).await.unwrap());
        assert!(
            !crate::services::sync::SyncService::has_pending_work(&local_root)
                .await
                .unwrap(),
            "a file upload must not be reported as pending sidecar work"
        );

        let database_path =
            crate::database::library_db_path(&local_root.to_string_lossy()).unwrap();
        let database_path = database_path.to_str().unwrap();
        let library_uuid =
            crate::services::catalog::CatalogService::get_source_library_uuid(&local_root)
                .await
                .unwrap();
        let identity =
            crate::sync::persistence::ensure_database_identity(database_path, &library_uuid)
                .unwrap();
        let blocked = crate::sync::exchange::sync_database_with_operator(
            database_path,
            &scoped_operator,
            &identity,
            225,
            crate::sync::exchange::SyncMode::PushOnly,
        )
        .await
        .unwrap();
        assert_eq!(
            blocked.pushed, 0,
            "catalog changes must stay local until the book file is uploaded"
        );

        let remote_automerge = remote_library.join(".myreader/automerge");
        std::fs::remove_dir_all(&remote_automerge).unwrap();
        std::fs::write(&remote_automerge, b"blocked").unwrap();
        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_root,
            &local_root,
            250,
            SidecarSyncMode::PushOnly,
            &scoped_operator,
            true,
        )
        .await
        .expect("blocked catalog work should complete without touching book bytes");
        assert!(
            !scoped_operator.exists(&queued_state.path).await.unwrap(),
            "sidecar sync must not upload book bytes"
        );
        assert!(
            crate::services::content::ContentService::has_pending_book_imports(&local_root)
                .await
                .unwrap()
        );
        std::fs::remove_file(remote_automerge).unwrap();

        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_root,
            &local_root,
            300,
            SidecarSyncMode::PushOnly,
            &scoped_operator,
            true,
        )
        .await
        .unwrap();

        assert!(!scoped_operator.exists(&queued_state.path).await.unwrap());
        assert_eq!(
            crate::services::content::ContentService::get_file_state(
                &local_root,
                &queued_state.path,
            )
            .await
            .unwrap()
            .unwrap()
            .local_state
            .as_str(),
            "dirty_push",
            "catalog reconciliation must preserve a pending upload"
        );

        let local_book_path = local_root.join(&queued_state.path);
        let temporarily_missing_path = local_book_path.with_extension("missing");
        std::fs::rename(&local_book_path, &temporarily_missing_path).unwrap();
        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_root,
            &local_root,
            325,
            SidecarSyncMode::PushOnly,
            &scoped_operator,
            true,
        )
        .await
        .expect("a missing pending book file must not fail sidecar sync");
        assert_eq!(
            crate::services::content::ContentService::get_file_state(
                &local_root,
                &queued_state.path,
            )
            .await
            .unwrap()
            .unwrap()
            .local_state
            .as_str(),
            "source_missing"
        );
        std::fs::rename(&temporarily_missing_path, &local_book_path).unwrap();

        catalog
            .update_local_book_metadata(crate::models::UpdateBookMetadataRequest {
                book_id: imported.id,
                title: "The Dispossessed: An Ambiguous Utopia".into(),
                authors: vec!["Ursula Le Guin".into()],
                comment: None,
                tags: None,
                series: None,
                series_index: None,
                publisher: None,
                recorded_at_ms: 330,
            })
            .await
            .unwrap();

        let upload = crate::services::book_transfer::BookTransferService::upload_pending_books_with_operator(
            &local_root,
            &local_root,
            &scoped_operator,
        )
        .await
        .unwrap();
        assert_eq!(upload.completed_book_uuids, vec![imported.uuid.unwrap()]);

        let books =
            crate::services::catalog::CatalogService::list_myreader_books(&local_root, &local_root)
                .await
                .unwrap();
        assert_eq!(books.len(), 1);
        assert_eq!(books[0].title, "The Dispossessed: An Ambiguous Utopia");
        assert_eq!(books[0].authors, ["Ursula Le Guin"]);
        assert!(scoped_operator.exists(&queued_state.path).await.unwrap());
        assert!(scoped_operator.exists(&cover_path).await.unwrap());
        assert_eq!(
            crate::services::content::ContentService::get_file_state(
                &local_root,
                &queued_state.path,
            )
            .await
            .unwrap()
            .unwrap()
            .local_state
            .as_str(),
            "present"
        );
        assert!(
            !crate::services::content::ContentService::has_pending_book_imports(&local_root)
                .await
                .unwrap()
        );
        assert!(
            !crate::services::book_transfer::BookTransferService::has_local_only_books(&local_root)
                .await
                .unwrap()
        );

        let published = crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_root,
            &local_root,
            350,
            SidecarSyncMode::PushOnly,
            &scoped_operator,
            true,
        )
        .await
        .unwrap();
        assert!(published.pushed > 0);
    }

    #[tokio::test]
    async fn should_cancel_pending_upload_when_remote_book_is_deleted() {
        let directory = tempfile::tempdir().unwrap();
        let remote_root = directory.path().join("remote");
        let remote_library = remote_root.join("Books/Library");
        std::fs::create_dir_all(remote_root.join("Books")).unwrap();
        let base_operator = Operator::new(
            Fs::default().root(remote_root.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let scoped_operator = Operator::new(
            Fs::default().root(remote_library.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let config_path = directory.path().join("config.json");
        crate::services::config::ConfigService::load_or_initialize(
            &config_path,
            Some(crate::models::AppConfig {
                schema_version: crate::models::APP_CONFIG_SCHEMA_VERSION,
                data_sources: vec![DataSource::Webdav {
                    id: "source".into(),
                    name: "Source".into(),
                    enabled: true,
                    endpoint: "https://example.com".into(),
                    username: "reader".into(),
                    root_path: None,
                    has_password: true,
                    credential_reference: None,
                    readonly: None,
                    created_at: None,
                }],
                libraries: Vec::new(),
                active_library_id: None,
                ..crate::models::AppConfig::empty()
            }),
        )
        .unwrap();
        let libraries_root = directory.path().join("libraries");
        let (_, library) = create_remote_myreader_with_operators(
            &config_path,
            RemoteLibraryRequest {
                data_source_id: "source".into(),
                source_path: "Books/Library".into(),
                libraries_root_path: libraries_root.to_string_lossy().into_owned(),
                libraries_root_uri: None,
                name: Some("Remote Library".into()),
                added_at: None,
            },
            LibrarySourceType::Webdav,
            "Source",
            100,
            &base_operator,
            &scoped_operator,
        )
        .await
        .unwrap();
        let local_root = libraries_root.join(&library.id);
        let source_file = directory.path().join("Book.epub");
        tokio::fs::write(&source_file, b"epub-content")
            .await
            .unwrap();
        let catalog = crate::services::catalog::CatalogContext {
            config_path: config_path.display().to_string(),
            library_id: library.id.clone(),
            sidecar_root_path: local_root.display().to_string(),
            content_root_path: local_root.display().to_string(),
        };
        let imported = catalog
            .stage_remote_book_import(crate::models::ImportBookRequest {
                source_file_path: source_file.to_string_lossy().into_owned(),
                source_file_name: Some("Readable Book.epub".into()),
                title: None,
                authors: vec!["Author".into()],
                recorded_at_ms: 200,
                consume_source_file: false,
            })
            .await
            .unwrap();
        assert_eq!(imported.title, "Readable Book");
        let relative_path = format!("{}/Readable Book.epub", imported.path);

        catalog.delete_local_book(imported.id, 300).await.unwrap();
        let report = crate::services::book_transfer::BookTransferService::upload_pending_books_with_operator(
            &local_root,
            &local_root,
            &scoped_operator,
        )
        .await
        .unwrap();

        assert!(report.completed_book_uuids.is_empty());
        assert!(report.unavailable_book_uuids.is_empty());
        assert!(
            !crate::services::content::ContentService::has_pending_book_imports(&local_root)
                .await
                .unwrap()
        );
        assert!(!local_root.join(&relative_path).exists());
        assert!(!scoped_operator.exists(&relative_path).await.unwrap());
        assert_eq!(
            crate::services::content::ContentService::get_file_state(&local_root, &relative_path)
                .await
                .unwrap()
                .unwrap()
                .local_state
                .as_str(),
            "remote_delete_pending"
        );
    }

    #[tokio::test]
    async fn should_reject_remote_myreader_target_when_folder_already_exists() {
        let remote_root = tempfile::tempdir().unwrap();
        let operator = Operator::new(
            Fs::default().root(
                remote_root
                    .path()
                    .to_str()
                    .expect("temporary path is UTF-8"),
            ),
        )
        .unwrap();

        ensure_remote_myreader_create_target(&operator, "Books/Available")
            .await
            .expect("an absent target is available");

        std::fs::create_dir_all(remote_root.path().join("Books/Existing")).unwrap();
        let existing = ensure_remote_myreader_create_target(&operator, "Books/Existing")
            .await
            .unwrap_err();
        assert!(existing
            .to_string()
            .contains("LIBRARY_FOLDER_ALREADY_EXISTS"));
    }

    #[tokio::test]
    async fn should_remove_remote_target_when_local_initialization_fails() {
        let directory = tempfile::tempdir().unwrap();
        let remote_root = directory.path().join("remote");
        let source_path = "Books/Retryable";
        let remote_library = remote_root.join(source_path);
        std::fs::create_dir_all(remote_root.join("Books")).unwrap();
        let base_operator = Operator::new(
            Fs::default().root(remote_root.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let scoped_operator = Operator::new(
            Fs::default().root(remote_library.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let config_path = directory.path().join("config.json");
        crate::services::config::ConfigService::load_or_initialize(
            &config_path,
            Some(crate::models::AppConfig {
                schema_version: crate::models::APP_CONFIG_SCHEMA_VERSION,
                data_sources: vec![DataSource::Webdav {
                    id: "source".into(),
                    name: "Source".into(),
                    enabled: true,
                    endpoint: "https://example.com".into(),
                    username: "reader".into(),
                    root_path: None,
                    has_password: true,
                    credential_reference: None,
                    readonly: None,
                    created_at: None,
                }],
                libraries: Vec::new(),
                active_library_id: None,
                ..crate::models::AppConfig::empty()
            }),
        )
        .unwrap();
        let blocked_libraries_root = directory.path().join("libraries");
        std::fs::write(&blocked_libraries_root, b"not a directory").unwrap();

        let error = create_remote_myreader_with_operators(
            &config_path,
            RemoteLibraryRequest {
                data_source_id: "source".into(),
                source_path: source_path.into(),
                libraries_root_path: blocked_libraries_root.to_string_lossy().into_owned(),
                libraries_root_uri: None,
                name: Some("Retryable".into()),
                added_at: None,
            },
            LibrarySourceType::Webdav,
            "Source",
            100,
            &base_operator,
            &scoped_operator,
        )
        .await
        .expect_err("the local cache root is blocked by a file");

        assert!(matches!(error, CoreError::Io(_)), "{error}");
        assert!(!remote_library.exists());
        ensure_remote_myreader_create_target(&base_operator, source_path)
            .await
            .expect("the same remote name is available after rollback");
    }

    #[tokio::test]
    async fn should_converge_remote_myreader_files_across_two_devices() {
        let directory = tempfile::tempdir().unwrap();
        let remote_root = directory.path().join("remote");
        let remote_library = remote_root.join("Books/Library");
        std::fs::create_dir_all(remote_root.join("Books")).unwrap();
        let base_operator = Operator::new(
            Fs::default().root(remote_root.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let scoped_operator = Operator::new(
            Fs::default().root(remote_library.to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let source = DataSource::Webdav {
            id: "source".into(),
            name: "Source".into(),
            enabled: true,
            endpoint: "https://example.com".into(),
            username: "reader".into(),
            root_path: None,
            has_password: true,
            credential_reference: None,
            readonly: None,
            created_at: None,
        };
        let config_path_one = directory.path().join("device-one.json");
        let config_path_two = directory.path().join("device-two/config.json");
        for path in [&config_path_one, &config_path_two] {
            crate::services::config::ConfigService::load_or_initialize(
                path,
                Some(crate::models::AppConfig {
                    schema_version: crate::models::APP_CONFIG_SCHEMA_VERSION,
                    data_sources: vec![source.clone()],
                    libraries: Vec::new(),
                    active_library_id: None,
                    ..crate::models::AppConfig::empty()
                }),
            )
            .unwrap();
        }
        let device_one_root = directory.path().join("libraries");
        let request_one = RemoteLibraryRequest {
            data_source_id: "source".into(),
            source_path: "Books/Library".into(),
            libraries_root_path: device_one_root.to_string_lossy().into_owned(),
            libraries_root_uri: None,
            name: Some("Remote Library".into()),
            added_at: None,
        };
        let (_, library_one) = create_remote_myreader_with_operators(
            &config_path_one,
            request_one,
            LibrarySourceType::Webdav,
            "Source",
            100,
            &base_operator,
            &scoped_operator,
        )
        .await
        .unwrap();
        let local_one = device_one_root.join(&library_one.id);
        let source_file = directory.path().join("The Dispossessed.cbz");
        write_cbz_fixture(&source_file);
        let catalog = crate::services::catalog::CatalogContext {
            config_path: config_path_one.display().to_string(),
            library_id: library_one.id.clone(),
            sidecar_root_path: local_one.display().to_string(),
            content_root_path: local_one.display().to_string(),
        };
        let imported = catalog
            .stage_remote_book_import(crate::models::ImportBookRequest {
                source_file_path: source_file.to_string_lossy().into_owned(),
                source_file_name: None,
                title: None,
                authors: vec!["Ursula K. Le Guin".into()],
                recorded_at_ms: 200,
                consume_source_file: false,
            })
            .await
            .unwrap();
        crate::services::book_transfer::BookTransferService::upload_pending_books_with_operator(
            &local_one,
            &local_one,
            &scoped_operator,
        )
        .await
        .unwrap();
        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_one,
            &local_one,
            300,
            SidecarSyncMode::PushOnly,
            &scoped_operator,
            true,
        )
        .await
        .unwrap();

        let device_two_root = directory.path().join("device-two/libraries");
        let request_two = RemoteLibraryRequest {
            data_source_id: "source".into(),
            source_path: "Books/Library".into(),
            libraries_root_path: device_two_root.to_string_lossy().into_owned(),
            libraries_root_uri: None,
            name: None,
            added_at: None,
        };
        let (_, library_two) = open_remote_myreader_with_operators(
            &config_path_two,
            request_two,
            LibrarySourceType::Webdav,
            "Source",
            400,
            &base_operator,
            &scoped_operator,
        )
        .await
        .unwrap();
        let local_two = device_two_root.join(&library_two.id);
        let books =
            crate::services::catalog::CatalogService::list_myreader_books(&local_two, &local_two)
                .await
                .unwrap();
        assert_eq!(books.len(), 1);
        assert_eq!(books[0].id, imported.id);
        let relative_path = format!("{}/The Dispossessed.cbz", imported.path);
        let cover_path = format!("{}/cover.jpg", imported.path);
        let state =
            crate::services::content::ContentService::get_file_state(&local_two, &relative_path)
                .await
                .unwrap()
                .unwrap();
        assert_eq!(state.local_state.as_str(), "remote_only");
        assert!(scoped_operator.exists(&cover_path).await.unwrap());

        let remote_bytes = scoped_operator.read(&relative_path).await.unwrap();
        let local_file = local_two.join(&relative_path);
        tokio::fs::create_dir_all(local_file.parent().unwrap())
            .await
            .unwrap();
        let partial = local_file.with_extension("cbz.part");
        tokio::fs::write(&partial, remote_bytes.to_vec())
            .await
            .unwrap();
        tokio::fs::rename(&partial, &local_file).await.unwrap();
        let marker = LibraryService::read_myreader_marker(&local_two).unwrap();
        let database_path = crate::database::library_db_path(&local_two.to_string_lossy()).unwrap();
        let identity =
            ensure_database_identity(database_path.to_str().unwrap(), &marker.library_uuid)
                .unwrap();
        let document =
            ensure_database_document(database_path.to_str().unwrap(), &identity, 400).unwrap();
        let catalog_book = document
            .projection
            .catalog_books
            .iter()
            .find(|book| book.book_id == imported.id)
            .unwrap();
        crate::services::content::ContentService::finalize_verified_downloaded_file(
            &local_two,
            &relative_path,
            &local_file,
            catalog_book.size,
            &catalog_book.sha256,
        )
        .await
        .unwrap();

        catalog.delete_local_book(imported.id, 500).await.unwrap();
        assert!(scoped_operator.exists(&relative_path).await.unwrap());
        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_one,
            &local_one,
            600,
            SidecarSyncMode::PushOnly,
            &scoped_operator,
            true,
        )
        .await
        .unwrap();
        assert!(!scoped_operator.exists(&relative_path).await.unwrap());
        assert!(!scoped_operator.exists(&cover_path).await.unwrap());

        crate::services::sync::SyncService::sync_sidecar_with_operator(
            &local_two,
            &local_two,
            700,
            SidecarSyncMode::Full,
            &scoped_operator,
            true,
        )
        .await
        .unwrap();
        assert!(
            crate::services::catalog::CatalogService::list_myreader_books(&local_two, &local_two)
                .await
                .unwrap()
                .is_empty()
        );
        assert!(!local_file.exists());
    }

    #[tokio::test]
    async fn should_reject_local_library_when_catalog_is_unavailable() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let library_root = directory.path().join("Library");
        std::fs::create_dir_all(&library_root).unwrap();
        std::fs::write(library_root.join("metadata.db"), []).unwrap();

        let error = LibraryService::add_local(
            &config_path,
            LocalLibraryRequest {
                library_root_path: library_root.to_string_lossy().into_owned(),
                path: library_root.to_string_lossy().into_owned(),
                source_path: None,
                sidecar_container_parent_path: None,
                name: None,
                metadata_uri: None,
                added_at: None,
                security_scoped_bookmark: None,
            },
        )
        .await
        .unwrap_err();

        assert!(error.to_string().contains("CALIBRE_SCHEMA_UNSUPPORTED"));
        assert!(config::ConfigService::load(&config_path).unwrap().is_none());
    }

    #[tokio::test]
    async fn should_download_validate_and_persist_when_remote_metadata_exists() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let remote = tempfile::tempdir().unwrap();
        let remote_library = remote.path().join("Books/Library");
        std::fs::create_dir_all(&remote_library).unwrap();
        seed_calibre_database(&remote_library.join("metadata.db"));
        let libraries = directory.path().join("libraries");
        let source = DataSource::Webdav {
            id: "source".into(),
            name: "Source".into(),
            enabled: true,
            endpoint: "https://example.com".into(),
            username: "reader".into(),
            root_path: None,
            has_password: true,
            credential_reference: None,
            readonly: None,
            created_at: None,
        };
        crate::services::config::ConfigService::load_or_initialize(
            &config_path,
            Some(crate::models::AppConfig {
                schema_version: crate::models::APP_CONFIG_SCHEMA_VERSION,
                data_sources: vec![source],
                libraries: Vec::new(),
                active_library_id: None,
                ..crate::models::AppConfig::empty()
            }),
        )
        .unwrap();
        let operator = Operator::new(
            Fs::default().root(remote.path().to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let request = RemoteLibraryRequest {
            data_source_id: "source".into(),
            source_path: "/Books/Library/".into(),
            libraries_root_path: libraries.to_string_lossy().into_owned(),
            libraries_root_uri: Some("file:///libraries".into()),
            name: None,
            added_at: Some(1.0),
        };

        let (state, library) = add_remote_library_with_operator(
            &config_path,
            request,
            LibrarySourceType::Webdav,
            "Source",
            &operator,
        )
        .await
        .unwrap();

        assert_eq!(library.name, "Library");
        assert_eq!(library.book_count, 1);
        assert_eq!(library.source_path.as_deref(), Some("/Books/Library"));
        assert!(libraries.join(&library.id).join("metadata.db").is_file());
        assert_eq!(
            state.active_library_id.as_deref(),
            Some(library.id.as_str())
        );
    }

    #[tokio::test]
    async fn should_reject_remote_metadata_refresh_when_library_is_myreader() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let library = Library {
            id: "library".into(),
            name: "Library".into(),
            path: "file:///libraries/library".into(),
            library_type: LibraryType::MyReader,
            book_count: 0,
            metadata_uri: None,
            added_at: None,
            data_source_id: Some("source".into()),
            source_type: Some("webdav".into()),
            source_path: Some("/Books/Library".into()),
            metadata_etag: None,
            security_scoped_bookmark: None,
        };
        crate::services::config::ConfigService::load_or_initialize(
            &config_path,
            Some(crate::models::AppConfig {
                schema_version: crate::models::APP_CONFIG_SCHEMA_VERSION,
                data_sources: vec![DataSource::Webdav {
                    id: "source".into(),
                    name: "Source".into(),
                    enabled: true,
                    endpoint: "https://example.com".into(),
                    username: "reader".into(),
                    root_path: None,
                    has_password: true,
                    credential_reference: None,
                    readonly: None,
                    created_at: None,
                }],
                libraries: vec![library],
                active_library_id: Some("library".into()),
                ..crate::models::AppConfig::empty()
            }),
        )
        .unwrap();

        let error = LibraryService::refresh_remote(
            &config_path,
            "library",
            directory.path(),
            &RemoteCredential::Webdav {
                password: "secret".into(),
            },
        )
        .await
        .unwrap_err();

        assert!(error.to_string().contains("LIBRARY_NOT_CALIBRE"));
    }

    #[tokio::test]
    async fn should_use_source_name_when_remote_root_is_selected() {
        let directory = tempfile::tempdir().unwrap();
        let config_path = directory.path().join("config.json");
        let remote = tempfile::tempdir().unwrap();
        seed_calibre_database(&remote.path().join("metadata.db"));
        let libraries = directory.path().join("libraries");
        crate::services::config::ConfigService::load_or_initialize(
            &config_path,
            Some(crate::models::AppConfig {
                schema_version: crate::models::APP_CONFIG_SCHEMA_VERSION,
                data_sources: vec![DataSource::Webdav {
                    id: "source".into(),
                    name: "Remote Books".into(),
                    enabled: true,
                    endpoint: "https://example.com".into(),
                    username: "reader".into(),
                    root_path: None,
                    has_password: true,
                    credential_reference: None,
                    readonly: None,
                    created_at: None,
                }],
                libraries: Vec::new(),
                active_library_id: None,
                ..crate::models::AppConfig::empty()
            }),
        )
        .unwrap();
        let operator = Operator::new(
            Fs::default().root(remote.path().to_str().expect("temporary path is UTF-8")),
        )
        .unwrap();
        let request = RemoteLibraryRequest {
            data_source_id: "source".into(),
            source_path: "/".into(),
            libraries_root_path: libraries.to_string_lossy().into_owned(),
            libraries_root_uri: None,
            name: None,
            added_at: None,
        };

        let (_, library) = add_remote_library_with_operator(
            &config_path,
            request,
            LibrarySourceType::Webdav,
            "Remote Books",
            &operator,
        )
        .await
        .unwrap();

        assert_eq!(library.name, "Remote Books");
    }
}
