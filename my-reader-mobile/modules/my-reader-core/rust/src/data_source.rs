use crate::types::{AppConfig, DataSource, RemoteCredential, RemoteDirectoryEntry};

my_reader_bindings::mobile_service! {
    "services/datasource.rs";
    my_reader_core::api::datasource::DataSourceService;
    direct RemoteDirectoryEntry;
    data_source_upsert = upsert(path => config_path);
    data_source_prepare_for_upsert = prepare_for_upsert(path => config_path);
    data_source_remove = remove(path => config_path, id => data_source_id);
    data_source_test_connection = test_connection;
    data_source_list_directories = list_directories;
    data_source_create_directory = create_directory;
}
