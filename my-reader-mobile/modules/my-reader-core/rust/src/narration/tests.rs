use super::*;
use my_reader_core::models as core;

#[tokio::test]
async fn ffi_preserves_book_identity_and_voice_settings_and_exact_fallback_text() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().to_str().unwrap().to_owned();
    let mut settings = narration_get_settings(root.clone(), 7.0).await.unwrap();
    settings.characters.push(
        core::BookCharacter {
            id: "alice".into(),
            name: "Alice".into(),
            nicknames: vec!["A".into()],
            description: "A teacher".into(),
            archetype: None,
            voice: Some(core::TtsVoiceRef::Provider {
                profile_id: "p".into(),
                voice_id: "a".into(),
            }),
            instructions: "gentle".into(),
            source: Some(core::CharacterSource {
                title: "Novel".into(),
                url: "https://en.wikipedia.org/wiki/Novel".into(),
            }),
        }
        .into(),
    );
    settings.characters.push(
        core::BookCharacter {
            id: "bob".into(),
            name: "Bob".into(),
            nicknames: vec![],
            description: "A student".into(),
            archetype: Some(core::VoiceArchetype::YouthMale),
            voice: None,
            instructions: "lively".into(),
            source: None,
        }
        .into(),
    );
    let saved = narration_save_settings(root.clone(), settings)
        .await
        .unwrap();
    let restored = narration_get_settings(root.clone(), 7.0).await.unwrap();
    assert_eq!(restored.revision, saved.revision);
    assert_eq!(
        restored.characters[2].archetype.as_deref(),
        Some("youthMale")
    );
    assert_eq!(restored.characters[1].id, "alice");
    assert_eq!(restored.characters[1].nicknames, ["A"]);
    assert_eq!(restored.characters[1].description, "A teacher");
    assert_eq!(
        restored.characters[1].source.as_ref().unwrap().title,
        "Novel"
    );
    assert_eq!(
        restored.characters[1]
            .voice
            .as_ref()
            .unwrap()
            .profile_id
            .as_deref(),
        Some("p")
    );
    let result = narration_prepare(
        root.clone(),
        directory
            .path()
            .join("config.json")
            .to_str()
            .unwrap()
            .into(),
        core::NarrationRequest {
            book_id: 7,
            content_version: "v".into(),
            source_key: "locator".into(),
            position: 0.5,
            text: "Hi😀".into(),
            before: "".into(),
            after: "".into(),
        }
        .try_into()
        .unwrap(),
        NarrationVoice {
            engine: "system".into(),
            profile_id: None,
            voice_id: "system-a".into(),
        },
        None,
    )
    .await
    .unwrap();
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].text, "Hi😀");
    assert_eq!(result[0].end_utf16, 4);
    assert_eq!(result[0].start_utf16, 0);
    let voice =
        <core::TtsVoiceRef as uniffi::Lower<crate::UniFfiTag>>::lower(result[0].voice.clone());
    let voice = <NarrationVoice as uniffi::Lift<crate::UniFfiTag>>::try_lift(voice).unwrap();
    assert_eq!(voice.engine, "system");
    assert_eq!(voice.voice_id, "system-a");
    assert_eq!(voice.profile_id, None);
    narration_cancel(root.clone(), 7.0).await.unwrap();
    assert!(narration_get_settings(root, 7.5).await.is_err());
}

#[tokio::test]
async fn invalid_plan_voices_return_configuration_errors_before_opening_the_library() {
    let directory = tempfile::tempdir().unwrap();
    let library = directory.path().join("unopened");
    for (engine, code) in [
        ("unknown", "TTS_ENGINE_INVALID"),
        ("provider", "TTS_PROFILE_REQUIRED"),
    ] {
        let result = narration_reading_plan(
            library.display().to_string(),
            directory.path().join("config.json").display().to_string(),
            7.0,
            "v".into(),
            NarrationVoice {
                engine: engine.into(),
                profile_id: None,
                voice_id: "a".into(),
            },
        )
        .await;
        assert!(matches!(result, Err(CoreFfiError::Config(message)) if message == code));
    }
    assert!(!library.exists());
}

#[test]
fn ffi_keeps_import_provenance() {
    let candidate = core::CharacterImportCandidate {
        name: "Alice".into(),
        nicknames: vec!["A".into()],
        description: "Teacher".into(),
        source: core::CharacterSource {
            title: "Cast".into(),
            url: "https://en.wikipedia.org/wiki/Cast".into(),
        },
    };
    // Exercise the actual UniFFI wire format, including the nested Core record.
    use uniffi::{Lift, Lower};
    let wire = <CharacterImportCandidate as Lower<crate::UniFfiTag>>::lower(candidate);
    let restored = <CharacterImportCandidate as Lift<crate::UniFfiTag>>::try_lift(wire).unwrap();
    assert_eq!(restored.source.url, "https://en.wikipedia.org/wiki/Cast");
    assert_eq!(restored.nicknames, ["A"]);
    let request: CharacterImportRequest = core::CharacterImportRequest {
        book_id: 7,
        title: "Novel".into(),
        authors: vec!["Author".into()],
        language: "en".into(),
    }
    .try_into()
    .unwrap();
    let restored: core::CharacterImportRequest = request.try_into().unwrap();
    assert_eq!(restored.book_id, 7);
    assert_eq!(restored.authors, ["Author"]);
}
