use my_reader_core::api::app_update::{AppUpdateService, UpdateTarget};
use tokio::sync::OnceCell;

use crate::CoreFfiError;

static UPDATER: OnceCell<AppUpdateService> = OnceCell::const_new();

my_reader_bindings::mobile_records! {
    "services/app_update/mod.rs";
    output AppUpdateSnapshot = my_reader_core::api::app_update::AppUpdateSnapshot;
}

fn updater() -> Result<&'static AppUpdateService, CoreFfiError> {
    UPDATER
        .get()
        .ok_or_else(|| CoreFfiError::core("UPDATE_NOT_INITIALIZED"))
}

#[uniffi::export(async_runtime = "tokio")]
pub async fn app_update_initialize(
    directory: String,
    current_version: String,
) -> Result<AppUpdateSnapshot, CoreFfiError> {
    if !cfg!(target_os = "android") {
        return Err(CoreFfiError::core("UPDATE_UNSUPPORTED_PLATFORM"));
    }
    let service = UPDATER
        .get_or_try_init(|| async {
            AppUpdateService::new(
                directory.into(),
                current_version,
                UpdateTarget {
                    os: "android".into(),
                    arch: std::env::consts::ARCH.into(),
                    package: "apk".into(),
                },
            )
            .await
            .map_err(CoreFfiError::from_core)
        })
        .await?;
    Ok(service.snapshot().into())
}

my_reader_bindings::mobile_service! {
    "services/app_update/mod.rs";
    my_reader_core::api::app_update::AppUpdateService;
    receiver() => updater()?;
    direct i64;
    sync app_update_snapshot = snapshot;
    app_update_check = check;
    app_update_download = download;
    app_update_set_preferences = set_preferences;
    app_update_installer_path = installer_path;
}

#[cfg(all(test, not(target_os = "android")))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn ffi_keeps_snapshot_preferences_and_installation_as_separate_operations() {
        assert!(app_update_snapshot().is_err());
        assert!(app_update_initialize("unused".into(), "1.0.0".into())
            .await
            .is_err());
        let directory = tempfile::tempdir().unwrap();
        let service = AppUpdateService::new(
            directory.path().into(),
            "1.0.0".into(),
            UpdateTarget {
                os: "android".into(),
                arch: "aarch64".into(),
                package: "apk".into(),
            },
        )
        .await
        .unwrap();
        assert!(UPDATER.set(service).is_ok());
        assert_eq!(app_update_snapshot().unwrap().current_version, "1.0.0");
        let snapshot = app_update_set_preferences(false, true).await.unwrap();
        assert!(!snapshot.auto_check);
        assert!(snapshot.auto_download);
        assert_eq!(app_update_check(false, 1).await.unwrap().status, "idle");
        assert_eq!(app_update_download().await.unwrap().status, "idle");
        assert!(app_update_installer_path().await.is_err());
        assert!(snapshot.release_url.is_none());
        assert_eq!(snapshot.downloaded_bytes, 0.0);
    }
}
