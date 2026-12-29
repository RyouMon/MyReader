#[derive(uniffi::Record)]
pub struct PreparedPublication {
    pub package_path: String,
    pub parser_url: Option<String>,
}

impl From<my_reader_core::api::publication::PreparedPublication> for PreparedPublication {
    fn from(result: my_reader_core::api::publication::PreparedPublication) -> Self {
        Self {
            package_path: result.package_path().to_string_lossy().into_owned(),
            parser_url: result.parser_url,
        }
    }
}

my_reader_bindings::mobile_service! {
    "services/publication/mod.rs";
    module my_reader_core::api::publication;
    publication_prepare = prepare(source => source_path, cache => cache_root);
}
