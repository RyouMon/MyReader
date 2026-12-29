//! Shared backend for MyReader desktop and mobile applications.

#[cfg(feature = "mobile-bindings")]
uniffi::setup_scaffolding!();

pub mod api;
pub mod models;

mod database;
#[allow(dead_code, unused_imports)]
mod entities;
mod error;
mod infrastructure;
mod library;
mod migration;
mod repositories;
mod services;
mod sync;

pub use error::{CoreError, TtsErrorKind};

#[cfg(any(test, feature = "test-support"))]
pub mod test_support {
    pub use crate::database::{open_db, sqlite_file_url};
    pub use crate::sync::{document, persistence};

    pub mod entities {
        pub use crate::entities::*;
    }
}
