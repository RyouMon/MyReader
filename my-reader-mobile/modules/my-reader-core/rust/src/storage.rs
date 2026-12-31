use std::path::Path;

use crate::{
    types::{RemoteCredential, RemoteFileStat},
    CoreFfiError,
};
use my_reader_core::{
    api::{library::LibraryService, sync::SyncService},
    models::{Library, LibraryStorageConfig, RemoteDownloadRequest},
};

/// One operation's registered library and platform-granted access. Never returned to JS.
#[derive(Clone, uniffi::Record)]
pub struct LibraryAccess {
    pub config_path: String,
    pub library_id: String,
    pub library_root_path: String,
    pub data_source_id: Option<String>,
    pub credential: Option<RemoteCredential>,
}

impl LibraryAccess {
    async fn storage(
        &self,
    ) -> Result<
        (
            my_reader_core::api::library::LibraryOperation,
            LibraryStorageConfig,
        ),
        CoreFfiError,
    > {
        let operation =
            LibraryService::registered_operation(Path::new(&self.config_path), &self.library_id)?;
        let (_, storage) = self.resolve(None).await?;
        Ok((operation, storage))
    }

    pub(crate) async fn resolve(
        &self,
        sidecar_root: Option<&str>,
    ) -> Result<(Library, LibraryStorageConfig), CoreFfiError> {
        let config_path = Path::new(&self.config_path);
        let (library, storage) = SyncService::registered_library_storage(
            config_path,
            &self.library_id,
            &self.library_root_path,
            self.data_source_id.as_deref(),
            self.credential.clone().map(TryInto::try_into).transpose()?,
        )
        .await?;
        LibraryService::validate_registered_roots(
            config_path,
            &library,
            sidecar_root.map(Path::new),
            Path::new(&self.library_root_path),
        )?;
        Ok((library, storage))
    }
}

my_reader_bindings::mobile_service! {
    "services/sync.rs";
    my_reader_core::api::sync::SyncService;
    sync storage_scope_remote_root = scope_remote_root;
}

my_reader_bindings::mobile_service! {
    "services/storage.rs";
    my_reader_core::api::storage::StorageService;
    receiver(access: LibraryAccess) => &access.storage().await?.1;
    storage_stat = stat;
    storage_download_request = download_request;
    storage_read = read;
    storage_write = write;
    storage_delete = delete;
    storage_list = list(prefix => path);
}
