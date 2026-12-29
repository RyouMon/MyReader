use std::path::Path;

use crate::{
    types::{RemoteCredential, RemoteFileStat},
    CoreFfiError,
};
use my_reader_core::{
    api::sync::SyncService,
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
    pub(crate) async fn resolve(&self) -> Result<(Library, LibraryStorageConfig), CoreFfiError> {
        SyncService::registered_library_storage(
            Path::new(&self.config_path),
            &self.library_id,
            &self.library_root_path,
            self.data_source_id.as_deref(),
            self.credential.clone().map(TryInto::try_into).transpose()?,
        )
        .await
        .map_err(CoreFfiError::from_core)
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
    receiver(access: LibraryAccess) => &access.resolve().await?.1;
    direct RemoteDownloadRequest;
    storage_stat = stat;
    storage_download_request = download_request;
    storage_read = read;
    storage_write = write;
    storage_delete = delete;
    storage_list = list(prefix => path);
}
