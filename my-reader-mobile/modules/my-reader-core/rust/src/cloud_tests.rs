use crate::{book_transfer, data_source, storage, sync, types, CoreFfiError};
use my_reader_core::models;
use serde_json::json;

fn source(kind: &str) -> models::DataSource {
    serde_json::from_value(json!({
        "type": kind, "id": format!("{kind}-1"), "name": "Reader", "enabled": false,
        "rootPath": "/Books", "readonly": true, "createdAt": 123.5,
        "endpoint": "https://storage.example", "username": "reader", "hasPassword": true,
        "clientId": "client", "tenantId": "consumers", "accountId": "account",
        "displayName": "Reader Account", "email": "reader@example.com", "hasRefreshToken": true,
        "rootFolderId": "folder-id", "credentialReference": "secure-reference",
        "bucket": "books", "region": "us-east-1", "virtualHostStyle": true, "hasCredentials": true
    }))
    .unwrap()
}

#[test]
fn source_records_preserve_provider_identity_and_credential_references() {
    for kind in ["local", "webdav", "onedrive", "gdrive", "dropbox", "s3"] {
        let original = source(kind);
        let record = types::DataSource::from(original.clone());
        assert_eq!(record.kind, kind);
        let restored = models::DataSource::try_from(record).unwrap();
        assert_eq!(
            serde_json::to_value(restored).unwrap(),
            serde_json::to_value(original).unwrap()
        );
    }
}

#[test]
fn invalid_cloud_records_fail_before_crossing_the_native_boundary() {
    for kind in ["gdrive", "dropbox"] {
        let mut record = types::DataSource::from(source(kind));
        record.client_id = None;
        assert!(models::DataSource::try_from(record)
            .unwrap_err()
            .to_string()
            .contains("clientId"));
    }
    let mut record = types::DataSource::from(source("s3"));
    record.bucket = None;
    assert!(models::DataSource::try_from(record)
        .unwrap_err()
        .to_string()
        .contains("bucket"));
}

#[test]
fn provider_flags_default_to_false_and_unknown_kinds_are_rejected() {
    let mut record = types::DataSource::from(source("s3"));
    record.virtual_host_style = None;
    record.has_credentials = None;
    let restored = models::DataSource::try_from(record.clone()).unwrap();
    assert!(matches!(
        restored,
        models::DataSource::S3 {
            virtual_host_style: false,
            has_credentials: false,
            ..
        }
    ));
    record.kind = "unknown".into();
    assert!(matches!(
        models::DataSource::try_from(record),
        Err(CoreFfiError::Core(message)) if message == "Unsupported data source type: unknown"
    ));
    assert!(matches!(
        models::RemoteCredential::try_from(credential("unknown")),
        Err(CoreFfiError::Core(message)) if message == "Unsupported credential type: unknown"
    ));
}

fn registered_library(dir: &tempfile::TempDir, kind: &str) -> storage::LibraryAccess {
    let path = dir.path().join("config.json");
    let remote = kind != "local";
    let source_id = remote.then(|| format!("{kind}-1"));
    let mut config = models::AppConfig::empty();
    if remote {
        config.data_sources.push(source(kind));
    }
    config.libraries.push(
        serde_json::from_value(json!({
            "id": "library", "name": "Library", "path": "file:///unresolved",
            "sourcePath": "Library", "sourceType": kind, "dataSourceId": source_id
        }))
        .unwrap(),
    );
    my_reader_core::api::config::ConfigService::save(&path, config).unwrap();
    storage::LibraryAccess {
        config_path: path.to_string_lossy().into_owned(),
        library_id: "library".into(),
        library_root_path: dir.path().join("granted").to_string_lossy().into_owned(),
        data_source_id: source_id,
        credential: remote.then(|| credential(kind)),
    }
}

#[tokio::test]
async fn registered_storage_uses_the_scoped_provider_and_fresh_credentials() {
    for kind in ["webdav", "onedrive", "gdrive", "dropbox", "s3"] {
        let dir = tempfile::tempdir().unwrap();
        let mut access = registered_library(&dir, kind);
        let (_, storage) = access.resolve().await.unwrap();
        let resolved = serde_json::to_value(storage).unwrap();
        assert_eq!(resolved["kind"], kind);
        assert_eq!(resolved["root"], "/Books/Library");
        match kind {
            "webdav" => assert_eq!(resolved["password"], "password"),
            "s3" => {
                assert_eq!(resolved["accessKeyId"], "key");
                assert_eq!(resolved["sessionToken"], "session");
            }
            _ => assert_eq!(resolved["accessToken"], "token"),
        }
        if kind == "gdrive" {
            assert_eq!(resolved["rootFolderId"], "folder-id");
        }
        access.credential = None;
        assert!(matches!(
            access.resolve().await,
            Err(CoreFfiError::Config(_))
        ));
    }
    assert_eq!(
        storage::storage_scope_remote_root(Some("/Books".into()), "Library".into()).unwrap(),
        "/Books/Library"
    );
    assert!(storage::storage_scope_remote_root(None, "../escape".into()).is_err());
}

#[tokio::test]
async fn mismatched_registration_stops_storage_sync_and_upload_before_network_access() {
    let dir = tempfile::tempdir().unwrap();
    let mut access = registered_library(&dir, "s3");
    access.credential = Some(credential("dropbox"));
    assert!(matches!(
        access.resolve().await,
        Err(CoreFfiError::Config(_))
    ));
    access.credential = Some(credential("s3"));
    access.data_source_id = Some("stale-source".into());
    let task = "stale-source".to_owned();
    let sidecar = dir
        .path()
        .join("never-opened")
        .to_string_lossy()
        .into_owned();
    assert!(matches!(
        storage::storage_stat(access.clone(), "file".into()).await,
        Err(CoreFfiError::Config(_))
    ));
    assert!(matches!(
        sync::sync_run_library(
            task.clone(),
            access.clone(),
            sidecar.clone(),
            100.0,
            types::LibrarySyncScope("all".into()),
            false,
            types::SidecarSyncMode("full".into()),
        )
        .await,
        Err(CoreFfiError::Config(_))
    ));
    assert!(sync::sync_release_task(task.clone()));
    assert!(matches!(
        book_transfer::book_transfer_run_pending_uploads(task.clone(), access, sidecar.clone(),)
            .await,
        Err(CoreFfiError::Config(_))
    ));
    assert!(book_transfer::book_transfer_release_task(task));
    assert!(!std::path::Path::new(&sidecar).exists());
}

fn credential(kind: &str) -> types::RemoteCredential {
    types::RemoteCredential {
        kind: kind.into(),
        password: Some("password".into()),
        access_token: Some("token".into()),
        access_key_id: Some("key".into()),
        secret_access_key: Some(" secret ".into()),
        session_token: Some("session".into()),
    }
}

#[test]
fn credentials_remain_typed_and_missing_tokens_are_rejected() {
    for kind in ["gdrive", "dropbox", "s3"] {
        let actual =
            serde_json::to_value(models::RemoteCredential::try_from(credential(kind)).unwrap())
                .unwrap();
        let expected = if kind == "s3" {
            json!({"type": "s3", "accessKeyId": "key", "secretAccessKey": " secret ", "sessionToken": "session"})
        } else {
            json!({"type": kind, "accessToken": "token"})
        };
        assert_eq!(actual, expected);
        let mut missing = credential(kind);
        missing.access_token = None;
        missing.secret_access_key = None;
        assert!(models::RemoteCredential::try_from(missing).is_err());
    }
}

#[tokio::test]
async fn storage_exports_round_trip_bytes_and_surface_missing_files() {
    let dir = tempfile::tempdir().unwrap();
    let config = registered_library(&dir, "local");
    std::fs::create_dir_all(&config.library_root_path).unwrap();
    let path = "books/中文.epub".to_string();
    storage::storage_write(config.clone(), path.clone(), vec![0, 1, 255])
        .await
        .unwrap();
    assert!(dir.path().join("granted").join(&path).exists());
    assert_eq!(
        storage::storage_read(config.clone(), path.clone())
            .await
            .unwrap(),
        [0, 1, 255]
    );
    let stat = storage::storage_stat(config.clone(), path.clone())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(stat.size, 3.0);
    assert!(stat.mtime_ms > 0.0);
    assert!(storage::storage_list(config.clone(), "books/".into())
        .await
        .unwrap()
        .contains(&path));
    storage::storage_delete(config.clone(), path.clone())
        .await
        .unwrap();
    assert!(storage::storage_stat(config.clone(), path.clone())
        .await
        .unwrap()
        .is_none());
    assert!(storage::storage_read(config.clone(), path).await.is_err());
    assert!(storage::storage_stat(config.clone(), "../private".into())
        .await
        .is_err());
    assert!(
        storage::storage_download_request(config, "book.epub".into())
            .await
            .err()
            .unwrap()
            .to_string()
            .contains("NATIVE_DOWNLOAD_REQUEST_UNSUPPORTED")
    );
}

#[tokio::test]
async fn storage_operations_reject_parent_segments_before_touching_the_target() {
    let dir = tempfile::tempdir().unwrap();
    let access = registered_library(&dir, "local");
    let outside = dir.path().join("private");
    std::fs::write(&outside, b"keep").unwrap();
    let path = "../private".to_string();
    assert!(matches!(
        storage::storage_read(access.clone(), path.clone()).await,
        Err(CoreFfiError::Config(_))
    ));
    assert!(matches!(
        storage::storage_write(access.clone(), path.clone(), vec![]).await,
        Err(CoreFfiError::Config(_))
    ));
    assert!(matches!(
        storage::storage_delete(access.clone(), path.clone()).await,
        Err(CoreFfiError::Config(_))
    ));
    assert!(matches!(
        storage::storage_list(access, path).await,
        Err(CoreFfiError::Config(_))
    ));
    assert_eq!(std::fs::read(outside).unwrap(), b"keep");
}

#[tokio::test]
async fn s3_download_exports_preserve_signature_and_session_token() {
    let dir = tempfile::tempdir().unwrap();
    let config = registered_library(&dir, "s3");
    let result = storage::storage_download_request(config, "a book.epub".into())
        .await
        .unwrap();
    assert!(result.url.contains("/Books/Library/a%20book.epub"));
    assert!(result.url.contains("X-Amz-Signature="));
    assert!(result.url.contains("X-Amz-Security-Token=session"));
    assert!(!result.url.contains("secret"));
}

#[tokio::test]
async fn folder_creation_ffi_rejects_non_remote_sources_and_path_escape() {
    let dir = tempfile::tempdir().unwrap();
    let config = dir
        .path()
        .join("config.json")
        .to_string_lossy()
        .into_owned();
    let local: models::DataSource = serde_json::from_value(
        json!({"type": "local", "id": "local", "name": "Local", "rootPath": dir.path()}),
    )
    .unwrap();
    data_source::data_source_upsert(config.clone(), local.into())
        .await
        .unwrap();
    let error = data_source::data_source_create_directory(
        config.clone(),
        "local".into(),
        "/".into(),
        "New Books".into(),
        credential("webdav"),
    )
    .await
    .unwrap_err();
    assert!(error.to_string().contains("DATASOURCE_NOT_REMOTE"));
    assert!(!dir.path().join("New Books").exists());
    let error = data_source::data_source_create_directory(
        config,
        "local".into(),
        "/".into(),
        "../Outside".into(),
        credential("webdav"),
    )
    .await
    .unwrap_err();
    assert!(matches!(error, CoreFfiError::Config(_)));
}
