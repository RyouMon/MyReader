//! The config registration is the commit record. Only move the app container,
//! never the registered source, and never infer ownership from a path prefix.
use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::{models::AppConfig, CoreError};

fn staging_root(path: &Path) -> Result<PathBuf, CoreError> {
    let root = path.with_file_name(".library-removals");
    if root.is_symlink() {
        return Err(CoreError::Config("LIBRARY_CONTAINER_PATH_INVALID".into()));
    }
    Ok(root)
}

fn staged_container(path: &Path, id: &str) -> Result<PathBuf, CoreError> {
    super::app_library_container(path, id)?;
    let staged = staging_root(path)?.join(id).join("container");
    super::check_container(&staged)?;
    Ok(staged)
}

// Caller holds the config lock throughout rename, commit and rollback. Startup
// cannot mistake a deletion in progress for an interrupted one.
pub(crate) fn unregister(
    path: &Path,
    id: &str,
    commit: impl FnOnce() -> Result<AppConfig, CoreError>,
) -> Result<AppConfig, CoreError> {
    let container = super::app_library_container(path, id)?;
    if !container.try_exists()? {
        return commit();
    }
    if !container.is_dir() {
        return Err(std::io::Error::from(std::io::ErrorKind::NotADirectory).into());
    }
    let staged = staged_container(path, id)?;
    if staged.try_exists()? {
        return Err(CoreError::Config("LIBRARY_REMOVAL_CONFLICT".into()));
    }
    let parent = staged.parent().unwrap();
    fs::create_dir_all(parent)?;
    fs::rename(&container, &staged)?;
    commit().inspect_err(|_| {
        if let Err(error) = restore(&staged, &container) {
            tracing::error!(?container, %error, "Library rollback will retry on startup");
        }
    })
}

fn restore(staged: &Path, container: &Path) -> Result<(), CoreError> {
    if container.try_exists()? {
        return Err(CoreError::Config("LIBRARY_REMOVAL_CONFLICT".into()));
    }
    fs::create_dir_all(container.parent().unwrap())?;
    fs::rename(staged, container)?;
    let _ = fs::remove_dir(staged.parent().unwrap());
    Ok(())
}

pub(crate) fn cleanup(path: &Path, id: &str) -> Result<(), CoreError> {
    let staged = staged_container(path, id)?;
    match fs::remove_dir_all(&staged) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
        _ => {}
    }
    let _ = fs::remove_dir(staged.parent().unwrap());
    Ok(())
}

pub(crate) fn recover(path: &Path, config: Option<&AppConfig>) -> Result<(), CoreError> {
    let root = staging_root(path)?;
    if !root.try_exists()? {
        return Ok(());
    }
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if !entry.file_type()?.is_dir() {
            continue;
        }
        let Some(id) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let staged = staged_container(path, &id)?;
        if !staged.try_exists()? {
            continue;
        }
        let config = config.ok_or_else(|| CoreError::NotFound("APP_CONFIG_NOT_FOUND".into()))?;
        if config.libraries.iter().any(|library| library.id == id) {
            restore(&staged, &super::app_library_container(path, &id)?)?;
        } else if let Err(error) = cleanup(path, &id) {
            tracing::warn!(%id, %error, "Library cleanup will retry on startup");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::config::ConfigService;

    #[test]
    fn startup_recovers_both_sides_of_the_config_commit_and_preserves_unknown_files() {
        let app = tempfile::tempdir().unwrap();
        let config = app.path().join("config.json");
        let current = app.path().join("libraries/kept");
        let kept = staged_container(&config, "kept").unwrap();
        let deleted = staged_container(&config, "deleted").unwrap();
        let legacy = app.path().join("libraries/.removing-unknown");
        for path in [&kept, &deleted, &legacy] {
            fs::create_dir_all(path).unwrap();
            fs::write(path.join("book"), b"original").unwrap();
        }
        // Without the config there is no evidence that either removal committed.
        assert!(ConfigService::load_or_initialize(&config, None).is_err());
        assert!(kept.is_dir() && deleted.is_dir() && !config.exists());
        let state = serde_json::from_value(serde_json::json!({
            "libraries":[{"id":"kept","name":"Kept","path":current}]
        }))
        .unwrap();
        let saved = ConfigService::save(&config, state).unwrap();
        for _ in 0..2 {
            assert_eq!(
                ConfigService::load_or_initialize(&config, None).unwrap(),
                saved
            );
            assert_eq!(fs::read(current.join("book")).unwrap(), b"original");
            assert_eq!(fs::read(legacy.join("book")).unwrap(), b"original");
            assert!(!kept.exists());
            assert!(!deleted.exists());
        }
    }

    #[tokio::test]
    async fn retry_after_cleanup_failure_removes_only_detached_files() {
        let app = tempfile::tempdir().unwrap();
        let config = app.path().join("config.json");
        let saved = ConfigService::save(&config, AppConfig::empty()).unwrap();
        let staged = staged_container(&config, "gone").unwrap();
        let current = app.path().join("libraries/gone");
        fs::create_dir_all(&current).unwrap();
        fs::create_dir_all(staged.parent().unwrap()).unwrap();
        fs::write(&staged, b"blocked").unwrap();
        assert_eq!(
            ConfigService::load_or_initialize(&config, None).unwrap(),
            saved
        );
        assert!(staged.exists());
        fs::remove_file(&staged).unwrap();
        fs::create_dir(&staged).unwrap();
        let after = crate::services::library::LibraryService::remove(&config, "gone")
            .await
            .unwrap();
        assert_eq!(after, saved);
        assert!(!staged.exists());
        assert!(current.is_dir());
    }

    #[test]
    fn recovery_does_not_overwrite_an_existing_library() {
        let app = tempfile::tempdir().unwrap();
        let config = app.path().join("config.json");
        let staged = staged_container(&config, "one").unwrap();
        let current = app.path().join("libraries/one");
        fs::create_dir_all(&staged).unwrap();
        fs::create_dir_all(&current).unwrap();
        let state = serde_json::from_value(
            serde_json::json!({"libraries":[{"id":"one","name":"One","path":current}]}),
        )
        .unwrap();
        ConfigService::save(&config, state).unwrap();
        assert!(ConfigService::load_or_initialize(&config, None).is_err());
        assert!(current.is_dir() && staged.is_dir());
    }

    #[cfg(unix)]
    #[test]
    fn startup_never_follows_links_out_of_the_staging_area() {
        let app = tempfile::tempdir().unwrap();
        let config = app.path().join("config.json");
        ConfigService::save(&config, AppConfig::empty()).unwrap();
        let staged = staged_container(&config, "one").unwrap();
        fs::create_dir_all(staged.parent().unwrap()).unwrap();
        let source = tempfile::tempdir().unwrap();
        fs::write(source.path().join("book"), b"original").unwrap();
        std::os::unix::fs::symlink(source.path(), &staged).unwrap();
        assert!(ConfigService::load_or_initialize(&config, None).is_err());
        assert_eq!(fs::read(source.path().join("book")).unwrap(), b"original");
    }
}
