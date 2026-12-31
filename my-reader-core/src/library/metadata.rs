use std::path::Path;

use chrono::{SecondsFormat, TimeZone, Utc};
use opendal::Operator;

use crate::{infrastructure::storage, CoreError};

pub(crate) async fn download_and_validate_metadata(
    operator: &Operator,
    source_path: &str,
    container: &Path,
) -> Result<(u64, crate::database::LibraryOperation), CoreError> {
    drop(crate::database::operation(container)?);
    let remote_path = storage::join_remote_path(source_path, "metadata.db")?;
    let bytes = operator.read(&remote_path).await.map_err(|error| {
        if error.kind() == opendal::ErrorKind::NotFound {
            CoreError::MetadataDbNotFound(remote_path.clone())
        } else {
            storage::storage_error(error)
        }
    })?;
    if bytes.is_empty() {
        return Err(CoreError::Storage("REMOTE_METADATA_DB_EMPTY".into()));
    }
    // A slow remote request does not block removal. Acquire before creating
    // anything, then let the caller keep the lease until config is committed.
    let operation = crate::database::operation(container)?;
    super::check_container(container)?;
    std::fs::create_dir_all(container)?;
    let temporary = tempfile::NamedTempFile::new_in(container)?.into_temp_path();
    tokio::fs::write(&temporary, bytes.to_vec()).await?;
    let count =
        crate::repositories::calibre::CatalogRepository::validate_calibre_metadata(&temporary)
            .await?;
    temporary
        .persist(container.join("metadata.db"))
        .map_err(|error| error.error)?;
    Ok((count, operation))
}

pub(crate) fn catalog_timestamp(recorded_at_ms: i64) -> Result<String, CoreError> {
    if recorded_at_ms < 0 {
        return Err(CoreError::Config("RECORDED_AT_INVALID".into()));
    }
    Utc.timestamp_millis_opt(recorded_at_ms)
        .single()
        .map(|timestamp| timestamp.to_rfc3339_opts(SecondsFormat::Millis, true))
        .ok_or_else(|| CoreError::Config("RECORDED_AT_INVALID".into()))
}
