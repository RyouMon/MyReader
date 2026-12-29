use crate::types::{
    ReaderAnnotation, ReaderBookmark, ReaderLocatorJson, ReadingPosition, ReadingPositionCandidate,
    ReadingStatistics,
};

my_reader_bindings::mobile_service! {
    "services/reading.rs";
    my_reader_core::api::reading::ReadingService;
    rename sidecar_root => sidecar_root_path;
    rename library_root => library_root_path;
    rename locator_json => locator;
    reading_list_favorite_book_ids = list_favorite_book_ids;
    reading_set_favorite_book = set_favorite_book;
    reading_get_position = get_reading_position;
    reading_list_positions = list_reading_positions;
    reading_set_position = set_reading_position;
    reading_list_position_candidates = list_reading_position_candidates;
    reading_list_bookmarks = list_reader_bookmarks;
    reading_add_bookmark = add_reader_bookmark;
    reading_remove_bookmark = remove_reader_bookmark;
    reading_list_annotations = list_reader_annotations;
    reading_add_annotation = add_reader_annotation;
    reading_update_annotation = update_reader_annotation;
    reading_remove_annotation = remove_reader_annotation;
    reading_add_session_interval = add_reading_session_interval;
    reading_get_statistics = get_reading_statistics;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::library_create_managed_local_myreader;
    use crate::types::ManagedLocalLibraryRequest;
    use crate::CoreFfiError;

    #[tokio::test]
    async fn rejects_unsafe_numbers_before_opening_the_sidecar() {
        let dir = tempfile::tempdir().unwrap();
        let absent = dir.path().join("unregistered");
        let path = absent.display().to_string();
        for id in [1.25, f64::NAN, f64::INFINITY, 9_007_199_254_740_992.0] {
            assert!(matches!(
                reading_get_position(path.clone(), id, "EPUB".into()).await,
                Err(CoreFfiError::Core(message)) if message.contains("bookId")
            ));
        }
        assert!(matches!(
            reading_set_favorite_book(path.clone(), path, 1.0, true, 0.5).await,
            Err(CoreFfiError::Core(message)) if message.contains("recordedAtMs")
        ));
        assert!(!absent.exists());
    }

    #[tokio::test]
    async fn generated_reading_calls_preserve_locators_and_ordered_statistics() {
        let dir = tempfile::tempdir().unwrap();
        let libraries = dir.path().join("libraries");
        let result = library_create_managed_local_myreader(
            dir.path().join("config.json").display().to_string(),
            ManagedLocalLibraryRequest {
                libraries_root_path: libraries.display().to_string(),
                libraries_root_uri: None,
                name: "Reading".into(),
                added_at: None,
            },
            100.0,
        )
        .await
        .unwrap();
        let root = libraries.join(result.library.id).display().to_string();
        let locator = serde_json::json!({"href":"第一章.xhtml","type":"application/xhtml+xml","locations":{"progression":0.25}});
        reading_set_position(
            root.clone(),
            root.clone(),
            7.0,
            "epub".into(),
            ReaderLocatorJson(locator.to_string()),
            Some(0.25),
            101.0,
        )
        .await
        .unwrap();
        let position = reading_get_position(root.clone(), 7.0, "EPUB".into())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(position.display_progression, Some(0.25));
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&position.locator.0).unwrap(),
            locator
        );
        let bookmark = reading_add_bookmark(
            root.clone(),
            root.clone(),
            7.0,
            "EPUB".into(),
            "chapter".into(),
            ReaderLocatorJson(locator.to_string()),
            102.0,
        )
        .await
        .unwrap();
        assert_eq!(bookmark.book_id, 7.0);
        assert_eq!(bookmark.locator_key, "chapter");
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&bookmark.locator.0).unwrap(),
            locator
        );
        for (id, day, seconds) in [
            ("55d8297022be4293a8c145df10732a01", "2026-03-02", 17.0),
            ("55d8297022be4293a8c145df10732a02", "2026-03-01", 31.0),
        ] {
            reading_add_session_interval(
                root.clone(),
                root.clone(),
                id.into(),
                7.0,
                "EPUB".into(),
                day.into(),
                100.0,
                seconds,
                110.0,
            )
            .await
            .unwrap();
        }
        let stats =
            reading_get_statistics(root.clone(), root, "2026-03-01".into(), "2026-03-02".into())
                .await
                .unwrap();
        assert_eq!(stats.total_duration_seconds, 48.0);
        assert_eq!(
            stats
                .days
                .iter()
                .map(|entry| (entry.day.as_str(), entry.duration_seconds))
                .collect::<Vec<_>>(),
            [("2026-03-01", 31.0), ("2026-03-02", 17.0)]
        );
    }
}
