pub use crate::services::catalog::{CatalogContext, CatalogLibrary, CatalogService};

#[cfg_attr(feature = "mobile-bindings", uniffi::export)]
pub fn catalog_validate_library(library_root_path: String) -> bool {
    CatalogService::validate_library(std::path::Path::new(&library_root_path))
}
