use super::*;

fn voice() -> TtsVoiceRef {
    TtsVoiceRef::System {
        voice_id: "system".into(),
    }
}

#[tokio::test]
async fn analysis_reports_model_output_and_cached_plans_do_not_generate_again() {
    use crate::models::LlmStreamEvent;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();
    let events = std::sync::Mutex::new(Vec::new());
    let progress = |event| events.lock().unwrap().push(event);
    let requests = vec![request(1), request(2)];
    NarrationService::analyze_batch_with_progress(
        root.path(),
        &config,
        requests.clone(),
        None,
        Some(&progress),
    )
    .await
    .unwrap();
    {
        let mut events = events.lock().unwrap();
        assert!(matches!(events.first(), Some(LlmStreamEvent::Started)));
        assert!(events
            .iter()
            .any(|event| matches!(event, LlmStreamEvent::Text(text) if text.contains("segments"))));
        events.clear();
    }
    NarrationService::analyze_batch_with_progress(
        root.path(),
        &config,
        requests,
        None,
        Some(&progress),
    )
    .await
    .unwrap();
    assert!(events.lock().unwrap().is_empty());
    assert_eq!(server.requests.lock().unwrap().len(), 1);
    assert_eq!(
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test]
async fn saving_analysis_waits_for_another_library_writer() {
    use std::time::Duration;
    let root = tempfile::tempdir().unwrap();
    let settings = setup(root.path()).await;
    let context = LibraryContext::open(root.path()).await.unwrap();
    let repository = NarrationRepository::new(context.database());
    let source = request(1);
    let session = repository
        .session(42, &source.content_version)
        .await
        .unwrap();
    let writer = rusqlite::Connection::open(context.path()).unwrap();
    writer.execute_batch("BEGIN IMMEDIATE").unwrap();
    let plan = NarrationPlan {
        fallback: false,
        ..NarrationPlan::narrator(&source.text)
    };
    let mut save =
        Box::pin(repository.commit(&session, &settings, "concurrent", &source, &plan, None));
    assert!(tokio::time::timeout(Duration::from_millis(100), &mut save)
        .await
        .is_err());
    writer.execute_batch("ROLLBACK").unwrap();
    save.await.unwrap();
    assert_eq!(
        repository.cached(&session, "concurrent").await.unwrap(),
        Some(plan)
    );
}

#[tokio::test]
async fn chapter_analysis_is_reused_by_playback_and_voice_changes() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    let mut settings = setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();
    let requests = (1..=8).map(request).collect::<Vec<_>>();
    NarrationService::analyze_batch(root.path(), &config, requests.clone(), None)
        .await
        .unwrap();
    assert_eq!(server.requests.lock().unwrap().len(), 1);
    let entries =
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap();
    assert_eq!(entries.len(), 8);
    for (source, entry) in requests.iter().zip(&entries) {
        let jobs = NarrationService::prepare(root.path(), &config, source.clone(), voice(), None)
            .await
            .unwrap();
        assert_eq!(jobs, vec![entry.speech.clone()]);
        assert_eq!(entry.source_key, source.source_key);
    }
    settings.characters[1].instructions = "温柔".into();
    settings.characters[1].voice = Some(voice());
    NarrationService::save_settings(root.path(), settings)
        .await
        .unwrap();
    let changed =
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap();
    assert_eq!(changed[0].id, entries[0].id);
    assert_eq!(changed[0].speech.instructions, "温柔\ncalm");
    assert_eq!(changed[0].speech.voice, voice());
    NarrationService::analyze_batch(root.path(), &config, requests, None)
        .await
        .unwrap();
    assert_eq!(server.requests.lock().unwrap().len(), 1);
    assert!(
        NarrationService::reading_plan(root.path(), &config, 42, "different-edition", voice())
            .await
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn legacy_missing_models_reset_bindings_without_erasing_annotations() {
    use crate::services::tts::TtsService;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    let mut settings = setup(root.path()).await;
    add_tts_profile(&config, "voice-provider");
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();
    NarrationService::analyze_batch(root.path(), &config, vec![request(1)], None)
        .await
        .unwrap();
    let original =
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap();
    assert_eq!(
        original[0].speech.voice,
        settings.characters[1].voice.clone().unwrap()
    );

    TtsService::remove_provider(&config, "voice-provider").unwrap();
    let context = LibraryContext::open(root.path()).await.unwrap();
    let repository = NarrationRepository::new(context.database());
    let restored = voices::reconcile(&repository, &config, settings.clone())
        .await
        .unwrap();
    assert_eq!(restored.characters[1].voice, None);
    assert_eq!(restored.characters[1].id, settings.characters[1].id);
    assert_eq!(
        restored.characters[1].instructions,
        settings.characters[1].instructions
    );
    assert_eq!(restored.identity_revision, settings.identity_revision);
    assert_eq!(restored.revision, settings.revision + 1);
    assert_eq!(
        voices::reconcile(&repository, &config, restored.clone())
            .await
            .unwrap(),
        restored
    );
    settings = restored;
    let fallback =
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap();
    assert_eq!(fallback[0].speech.voice, voice());
    assert_eq!(fallback[0].id, original[0].id);
    assert_eq!(
        NarrationService::get_settings(root.path(), 42)
            .await
            .unwrap()
            .characters[1]
            .voice,
        settings.characters[1].voice
    );

    add_tts_profile(&config, "current-model");
    settings.characters[1].voice = Some(TtsVoiceRef::Provider {
        profile_id: "current-model".into(),
        voice_id: "new-voice".into(),
    });
    settings.characters[1].instructions = "温柔".into();
    NarrationService::save_settings(root.path(), settings.clone())
        .await
        .unwrap();
    let saved = repository.settings(42).await.unwrap();
    assert_eq!(
        voices::reconcile(&repository, &config, saved.clone())
            .await
            .unwrap(),
        saved
    );
    let current =
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap();
    assert_eq!(current[0].id, original[0].id);
    assert_eq!(
        current[0].speech.voice,
        settings.characters[1].voice.clone().unwrap()
    );
    assert_eq!(current[0].speech.instructions, "温柔\ncalm");
    assert_eq!(
        NarrationService::prepare(root.path(), &config, request(1), voice(), None)
            .await
            .unwrap(),
        vec![current[0].speech.clone()]
    );
    // An unlisted voice still reaches the provider; only a missing model inherits the reader voice.
    assert_eq!(server.requests.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn clearing_a_synthesis_chunk_preserves_others_and_never_skips_source_text() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();
    let mut source = request(1);
    source.text = format!("{}🙂END", "abc ".repeat(1200));
    NarrationService::analyze_batch(root.path(), &config, vec![source.clone()], None)
        .await
        .unwrap();
    let entries =
        NarrationService::reading_plan(root.path(), &config, 42, &source.content_version, voice())
            .await
            .unwrap();
    assert!(entries.len() >= 2);
    assert_eq!(
        entries
            .iter()
            .map(|e| e.speech.text.as_str())
            .collect::<String>(),
        source.text
    );
    NarrationService::clear_reading_plan(
        root.path(),
        42,
        &source.content_version,
        vec![entries[0].id.clone()],
    )
    .await
    .unwrap();
    let retained =
        NarrationService::reading_plan(root.path(), &config, 42, &source.content_version, voice())
            .await
            .unwrap();
    assert_eq!(retained, entries[1..]);
    let playback = NarrationService::prepare(root.path(), &config, source.clone(), voice(), None)
        .await
        .unwrap();
    assert_eq!(
        playback.iter().map(|e| e.text.as_str()).collect::<String>(),
        source.text
    );
    assert_eq!(server.requests.lock().unwrap().len(), 2);
    NarrationService::clear_reading_plan(root.path(), 42, &source.content_version, Vec::new())
        .await
        .unwrap();
    assert!(NarrationService::reading_plan(
        root.path(),
        &config,
        42,
        &source.content_version,
        voice()
    )
    .await
    .unwrap()
    .is_empty());
    assert_eq!(
        NarrationService::get_settings(root.path(), 42)
            .await
            .unwrap()
            .characters
            .len(),
        2
    );
}

#[tokio::test]
async fn clearing_rejects_a_late_batch_commit() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();
    let mut source = request(1);
    source.text = "slow passage".into();
    let path = root.path().to_owned();
    let config_copy = config.clone();
    let work = tokio::spawn(async move {
        NarrationService::analyze_batch(&path, &config_copy, vec![source], None).await
    });
    server.slow_request.notified().await;
    NarrationService::clear_reading_plan(root.path(), 42, "sha256:fixture", Vec::new())
        .await
        .unwrap();
    server.release_slow.notify_one();
    assert!(work
        .await
        .unwrap()
        .unwrap_err()
        .to_string()
        .contains("STALE_REQUEST"));
    assert!(
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap()
            .is_empty()
    );
}

#[test]
fn compact_output_validates_coverage_anchors_and_unicode() {
    let settings = BookNarrationSettings::new(42);
    let mut source = request(1);
    source.text = "你🙂 好".into();
    let input = vec![source.clone(), request(2)];
    let value = json!({"segments":[
        {"from":"u0","through":"u0","characterId":"narrator","delivery":"","parts":[{"start":"","characterId":"unknown","delivery":"angry"},{"start":" 好","characterId":"narrator","delivery":""}]},
        {"from":"u1","through":"u1","characterId":"narrator","delivery":"","parts":[]}
    ]});
    let plans = compact::decode(&input, &value, &settings).unwrap();
    assert_eq!(plans[0].segments[0].end_utf16, 3);
    assert_eq!(plans[0].segments[1].start_utf16, 3);
    assert_eq!(plans[0].segments[0].character_id, NARRATOR_ID);
    assert!(plans[0].segments[0].delivery.is_empty());
    for (field, invalid) in [("from", "u0"), ("through", "u2")] {
        let mut invalid_value = value.clone();
        invalid_value["segments"][1][field] = json!(invalid);
        assert!(compact::decode(&input, &invalid_value, &settings).is_err());
    }
    let mut missing = value.clone();
    missing["segments"].as_array_mut().unwrap().pop();
    assert!(compact::decode(&input, &missing, &settings).is_err());
    source.text = "你🙂 好 好".into();
    assert!(compact::decode(&[source, request(2)], &value, &settings).is_err());
}

#[tokio::test]
async fn analysis_adapts_to_small_context_and_does_not_mix_books() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    let mut small = profile(server.endpoint.clone());
    small.context_window = 8192;
    small.max_output_tokens = Some(1024);
    LlmService::upsert_profile(&config, small).unwrap();
    let units = (1..=25).map(request).collect::<Vec<_>>();
    NarrationService::analyze_batch(root.path(), &config, units.clone(), None)
        .await
        .unwrap();
    assert!(server.requests.lock().unwrap().len() >= 3);
    assert_eq!(
        NarrationService::reading_plan(root.path(), &config, 42, "sha256:fixture", voice())
            .await
            .unwrap()
            .len(),
        25
    );
    let mut other = request(26);
    other.book_id = 43;
    assert!(NarrationService::analyze_batch(
        root.path(),
        &config,
        vec![units[0].clone(), other],
        None
    )
    .await
    .is_err());
}

#[tokio::test]
async fn oversized_scene_history_is_compressed_in_bounded_batches() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    let settings = setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();
    let context = LibraryContext::open(root.path()).await.unwrap();
    let repository = NarrationRepository::new(context.database());
    let session = repository.session(42, "sha256:fixture").await.unwrap();
    for index in 1..=64 {
        let mut source = request(index);
        source.text = "场景描述。".repeat(150);
        let plan = NarrationPlan {
            fallback: false,
            ..NarrationPlan::narrator(&source.text)
        };
        repository
            .commit(
                &session,
                &settings,
                &format!("old-{index}"),
                &source,
                &plan,
                None,
            )
            .await
            .unwrap();
    }
    NarrationService::analyze_batch(root.path(), &config, vec![request(65)], None)
        .await
        .unwrap();
    let calls = server.requests.lock().unwrap();
    let summaries = calls
        .iter()
        .filter(|call| {
            call["messages"][0]["content"]
                .as_str()
                .unwrap()
                .starts_with("Summarize")
        })
        .count();
    assert!(summaries > 1);
    for call in calls.iter() {
        let bytes = call["messages"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["content"].as_str().unwrap().len() + 32)
            .sum::<usize>();
        assert!(bytes + call["max_completion_tokens"].as_u64().unwrap() as usize <= 32768);
    }
}

#[test]
fn adjacent_delivery_runs_merge_without_crossing_characters_or_instructions() {
    let mut source = request(1);
    source.text = "第一句。第二句。第三句。第四句。".into();
    let mut settings = BookNarrationSettings::new(42);
    let mut other = settings.characters[0].clone();
    other.id = "other".into();
    other.name = "Other".into();
    settings.characters.push(other);
    let mut plan = NarrationPlan::narrator(&source.text);
    let base = plan.segments[0].clone();
    plan.segments = (0..4)
        .map(|i| {
            let mut segment = base.clone();
            segment.start_utf16 = i * 4;
            segment.end_utf16 = (i + 1) * 4;
            if i == 2 {
                segment.character_id = "other".into();
            }
            if i == 3 {
                segment.delivery = "angry".into();
            }
            segment
        })
        .collect();
    let entries = super::super::reading_plan::resolve(
        &[],
        &std::collections::BTreeMap::new(),
        &source,
        &plan,
        &settings,
        &voice(),
        "key",
    )
    .unwrap();
    assert_eq!(entries.len(), 3);
    assert_eq!(entries[0].speech.text, "第一句。第二句。");
    assert_eq!(entries[0].speech.end_utf16, 8);
    assert_eq!(entries[1].character_id, "other");
    assert_eq!(entries[2].speech.instructions, "angry");
    assert_eq!(
        entries
            .iter()
            .map(|e| e.speech.text.as_str())
            .collect::<String>(),
        source.text
    );
}

#[test]
fn compact_output_matches_anchor_in_remaining_suffix_after_prior_boundary() {
    let mut settings = BookNarrationSettings::new(42);
    settings.characters.push(BookCharacter {
        id: "char-chen".into(),
        name: "陈默".into(),
        nicknames: vec![],
        description: "Teacher".into(),
        archetype: None,
        voice: None,
        instructions: String::new(),
        source: None,
    });
    let mut source = request(1);
    source.text = "“你好，”他说，“你好！”".into();
    let value = json!({"segments":[
        {"from":"u0","through":"u0","characterId":"narrator","delivery":"","parts":[
            {"start":"","characterId":"char-chen","delivery":"calm"},
            {"start":"他说，","characterId":"narrator","delivery":""},
            {"start":"“你好","characterId":"char-chen","delivery":"warm"}
        ]}
    ]});
    let plans = compact::decode(&[source.clone()], &value, &settings).unwrap();
    assert_eq!(plans[0].segments.len(), 3);
    let utf16: Vec<u16> = source.text.encode_utf16().collect();
    let parts: Vec<String> = plans[0]
        .segments
        .iter()
        .map(|s| String::from_utf16(&utf16[s.start_utf16 as usize..s.end_utf16 as usize]).unwrap())
        .collect();
    assert_eq!(parts, vec!["“你好，”", "他说，", "“你好！”"]);
}

#[tokio::test]
async fn batch_analysis_skips_cached_interior_units_and_passes_neighbor_context() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();

    // Pre-cache unit 2.
    let mut u1 = request(1);
    u1.before = "前文铺垫".into();
    let u2 = request(2);
    let mut u3 = request(3);
    u3.after = "后文揭晓".into();
    NarrationService::analyze_batch(root.path(), &config, vec![u2.clone()], None)
        .await
        .unwrap();
    assert_eq!(server.requests.lock().unwrap().len(), 1);

    // Analyzing [u1, u2, u3] should skip u2 and only send u1 and u3 in separate uncached spans.
    NarrationService::analyze_batch(root.path(), &config, vec![u1, u2, u3], None)
        .await
        .unwrap();
    let requests = server.requests.lock().unwrap();
    assert_eq!(requests.len(), 3);
    let req_u1: Value = serde_json::from_str(
        requests[1]["messages"].as_array().unwrap().last().unwrap()["content"]
            .as_str()
            .unwrap(),
    )
    .unwrap();
    assert_eq!(req_u1["units"].as_array().unwrap().len(), 1);
    assert_eq!(req_u1["contextBefore"], "前文铺垫");
    let req_u3: Value = serde_json::from_str(
        requests[2]["messages"].as_array().unwrap().last().unwrap()["content"]
            .as_str()
            .unwrap(),
    )
    .unwrap();
    assert_eq!(req_u3["units"].as_array().unwrap().len(), 1);
    assert_eq!(req_u3["contextAfter"], "后文揭晓");
}

#[tokio::test]
async fn batch_analysis_halves_batch_on_output_limit_and_recovers() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    let mut model = profile(server.endpoint.clone());
    model.model = "split-on-large-batch".into();
    LlmService::upsert_profile(&config, model).unwrap();

    let batch = vec![request(1), request(2), request(3), request(4)];
    NarrationService::analyze_batch(root.path(), &config, batch, None)
        .await
        .unwrap();

    let entries = NarrationService::reading_plan(
        root.path(),
        &config,
        42,
        "sha256:fixture",
        TtsVoiceRef::System {
            voice_id: "system".into(),
        },
    )
    .await
    .unwrap();
    assert_eq!(entries.len(), 4);
    let requests = server.requests.lock().unwrap();
    // 1st attempt with 4 units hits LLM_OUTPUT_LIMIT, then splits into 2+2 and succeeds.
    assert!(requests.len() >= 3);
}

#[tokio::test]
async fn reassign_reading_plan_entry_updates_speaker_without_reanalyzing() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();

    let unit = request(1);
    NarrationService::analyze_batch(root.path(), &config, vec![unit.clone()], None)
        .await
        .unwrap();
    let default_voice = TtsVoiceRef::System {
        voice_id: "system".into(),
    };
    let entries = NarrationService::reading_plan(
        root.path(),
        &config,
        42,
        "sha256:fixture",
        default_voice.clone(),
    )
    .await
    .unwrap();
    assert!(!entries.is_empty());
    let target = entries
        .iter()
        .find(|entry| entry.character_id != NARRATOR_ID)
        .unwrap_or(&entries[0]);
    let new_character_id = if target.character_id == NARRATOR_ID {
        "char-chen"
    } else {
        NARRATOR_ID
    };

    let requests_before = server.requests.lock().unwrap().len();
    NarrationService::reassign_reading_plan_entry(
        root.path(),
        42,
        "sha256:fixture",
        &target.id,
        new_character_id,
    )
    .await
    .unwrap();

    let updated = NarrationService::reading_plan(
        root.path(),
        &config,
        42,
        "sha256:fixture",
        default_voice.clone(),
    )
    .await
    .unwrap();
    let changed = updated
        .iter()
        .find(|entry| {
            entry.speech.start_utf16 <= target.speech.start_utf16
                && entry.speech.end_utf16 >= target.speech.end_utf16
        })
        .expect("reassigned entry still covers original span");
    assert_eq!(changed.character_id, new_character_id);

    // Playback preparation uses the cached updated plan without calling the LLM again.
    let prepared = NarrationService::prepare(root.path(), &config, unit, default_voice, None)
        .await
        .unwrap();
    assert!(!prepared.is_empty());
    assert_eq!(server.requests.lock().unwrap().len(), requests_before);

    // Reject unknown characters.
    let err = NarrationService::reassign_reading_plan_entry(
        root.path(),
        42,
        "sha256:fixture",
        &target.id,
        "missing-character",
    )
    .await
    .unwrap_err();
    assert!(err.to_string().contains("REQUEST_INVALID"));
}

fn slice_segments(text: &str, plan: &NarrationPlan) -> Vec<(String, String, String)> {
    let utf16: Vec<u16> = text.encode_utf16().collect();
    plan.segments
        .iter()
        .map(|s| {
            (
                s.character_id.clone(),
                String::from_utf16(&utf16[s.start_utf16 as usize..s.end_utf16 as usize]).unwrap(),
                s.delivery.clone(),
            )
        })
        .collect()
}

#[test]
fn compact_output_separates_narration_outside_dialogue_quotes_from_character_speech() {
    let mut settings = BookNarrationSettings::new(42);
    settings.characters.push(BookCharacter {
        id: "char-lin".into(),
        name: "林岚".into(),
        nicknames: vec![],
        description: "Architect".into(),
        archetype: None,
        voice: None,
        instructions: String::new(),
        source: None,
    });
    settings.characters.push(BookCharacter {
        id: "char-chen".into(),
        name: "陈默".into(),
        nicknames: vec![],
        description: "Photographer".into(),
        archetype: None,
        voice: None,
        instructions: String::new(),
        source: None,
    });

    type ExpectedSegment<'a> = (&'a str, &'a str, &'a str);
    let cases: Vec<(&str, &str, &str, Vec<ExpectedSegment<'_>>)> = vec![
        (
            "林岚是一位年轻干练的建筑设计师，她收起黑伞，轻声说道：“陈默，你比约定的时间晚了十分钟。”",
            "char-lin",
            "gentle",
            vec![
                (
                    NARRATOR_ID,
                    "林岚是一位年轻干练的建筑设计师，她收起黑伞，轻声说道：",
                    "",
                ),
                ("char-lin", "“陈默，你比约定的时间晚了十分钟。”", "gentle"),
            ],
        ),
        (
            "“算你还有点良心。”她收起保温杯，“我们去站台边走走吧。”",
            "char-lin",
            "warm",
            vec![
                ("char-lin", "“算你还有点良心。”", "warm"),
                (NARRATOR_ID, "她收起保温杯，", ""),
                ("char-lin", "“我们去站台边走走吧。”", "warm"),
            ],
        ),
        (
            "“走吧。”陈默低声说。",
            "char-chen",
            "soft",
            vec![
                ("char-chen", "“走吧。”", "soft"),
                (NARRATOR_ID, "陈默低声说。", ""),
            ],
        ),
        (
            "He whispered, \"Wait for me\".",
            "char-chen",
            "quiet",
            vec![
                (NARRATOR_ID, "He whispered, ", ""),
                ("char-chen", "\"Wait for me\".", "quiet"),
            ],
        ),
        (
            "林岚说：“他刚才叫我‘老同学’，我差点没认出来。”",
            "char-lin",
            "amused",
            vec![
                (NARRATOR_ID, "林岚说：", ""),
                (
                    "char-lin",
                    "“他刚才叫我‘老同学’，我差点没认出来。”",
                    "amused",
                ),
            ],
        ),
        (
            "他笑著說：「我們走吧。」",
            "char-chen",
            "warm",
            vec![
                (NARRATOR_ID, "他笑著說：", ""),
                ("char-chen", "「我們走吧。」", "warm"),
            ],
        ),
        (
            "林岚叹了口气，说道：“这件事说来话长，那年冬天我在站台等了整整两个小时。",
            "char-lin",
            "sigh",
            vec![
                (NARRATOR_ID, "林岚叹了口气，说道：", ""),
                (
                    "char-lin",
                    "“这件事说来话长，那年冬天我在站台等了整整两个小时。",
                    "sigh",
                ),
            ],
        ),
    ];

    for (text, character_id, delivery, expected) in cases {
        let mut source = request(1);
        source.text = text.into();
        let value = json!({"segments":[
            {"from":"u0","through":"u0","characterId":character_id,"delivery":delivery,"parts":[]}
        ]});
        let plans = compact::decode(&[source], &value, &settings).unwrap();
        let actual = slice_segments(text, &plans[0]);
        let expected_owned: Vec<(String, String, String)> = expected
            .into_iter()
            .map(|(id, slice, d)| (id.to_owned(), slice.to_owned(), d.to_owned()))
            .collect();
        assert_eq!(actual, expected_owned, "failed for text: {text}");
    }
}

#[test]
fn compact_output_preserves_pure_dialogue_monologue_and_narrator_scare_quotes() {
    let mut settings = BookNarrationSettings::new(42);
    settings.characters.push(BookCharacter {
        id: "char-lin".into(),
        name: "林岚".into(),
        nicknames: vec![],
        description: "Architect".into(),
        archetype: None,
        voice: None,
        instructions: String::new(),
        source: None,
    });

    for (text, character_id, delivery) in [
        ("“你来了？”", "char-lin", "curious"),
        (
            "他果然还是老样子，一点都没变。",
            "char-lin",
            "inner monologue",
        ),
        ("这可真是个“好消息”。", "char-lin", "inner monologue"),
        (
            "这是一次所谓的“技术升级”，没人知道后果。",
            NARRATOR_ID,
            "calm",
        ),
    ] {
        let mut source = request(1);
        source.text = text.into();
        let value = json!({"segments":[
            {"from":"u0","through":"u0","characterId":character_id,"delivery":delivery,"parts":[]}
        ]});
        let plans = compact::decode(&[source], &value, &settings).unwrap();
        assert_eq!(
            slice_segments(text, &plans[0]),
            vec![(
                character_id.to_owned(),
                text.to_owned(),
                delivery.to_owned()
            )],
            "should preserve single segment for: {text}"
        );
    }

    // Explicit LLM split of third-person framing + unquoted inner monologue stays intact.
    let monologue_text = "林岚心想：他果然还是老样子，一点都没变。";
    let mut source = request(1);
    source.text = monologue_text.into();
    let value = json!({"segments":[
        {"from":"u0","through":"u0","characterId":NARRATOR_ID,"delivery":"","parts":[
            {"start":"","characterId":NARRATOR_ID,"delivery":""},
            {"start":"他果然还是","characterId":"char-lin","delivery":"inner monologue, soft"}
        ]}
    ]});
    let plans = compact::decode(&[source], &value, &settings).unwrap();
    assert_eq!(
        slice_segments(monologue_text, &plans[0]),
        vec![
            (
                NARRATOR_ID.to_owned(),
                "林岚心想：".to_owned(),
                String::new()
            ),
            (
                "char-lin".to_owned(),
                "他果然还是老样子，一点都没变。".to_owned(),
                "inner monologue, soft".to_owned(),
            ),
        ]
    );
}

#[test]
fn narration_prompt_explicitly_separates_narration_dialogue_and_monologue() {
    let settings = BookNarrationSettings::new(42);
    let system = prompt(&settings, "").content;
    assert!(system.starts_with("You assign"));
    assert!(system.contains("quotation"));
    assert!(system.contains("inner monologue"));
    assert!(system.contains("narrator"));
}

#[test]
fn prune_roster_for_batch_trims_large_series_roster_to_active_cast() {
    let mut settings = BookNarrationSettings::new(42);
    // Add 30 characters: first 3 have voices, char-15 matches by given-name prefix,
    // char-20 matches by history ID, char-25 matches by nickname in batch text.
    for idx in 1..=30 {
        let mut character = BookCharacter {
            id: format!("char-{idx}"),
            name: match idx {
                15 => "莱因哈特·冯·罗严克拉姆".into(),
                16 => "尤利安·敏兹".into(),
                17 => "卡内连‧鲁兹".into(),
                25 => "杨威利".into(),
                _ => format!("路人角色{idx}"),
            },
            nicknames: if idx == 25 {
                vec!["魔术师杨".into()]
            } else {
                Vec::new()
            },
            description: String::new(),
            archetype: if idx == 4 {
                Some(crate::models::VoiceArchetype::YouthMale)
            } else {
                None
            },
            voice: if idx <= 3 {
                Some(TtsVoiceRef::System {
                    voice_id: format!("v-{idx}"),
                })
            } else {
                None
            },
            instructions: String::new(),
            source: None,
        };
        if idx == 20 {
            character.name = "吉尔菲艾斯".into();
        }
        settings.characters.push(character);
    }

    let mut req = request(1);
    req.text = "莱因哈特看着窗外，尤里安与鲁兹提到魔术师杨的战术。".into();
    let history = vec![HistoryEntry {
        seq: 1,
        cache_key: "hist-0".into(),
        position: 0.01,
        request: request(0),
        plan: NarrationPlan {
            segments: vec![NarrationSegment {
                start_utf16: 0,
                end_utf16: 4,
                character_id: "char-20".into(),
                delivery: String::new(),
            }],
            fallback: false,
        },
    }];

    let pruned = prune_roster_for_batch(&settings, &[req], &history, "");
    let ids: Vec<&str> = pruned.iter().map(|c| c.id.as_str()).collect();
    assert!(ids.contains(&NARRATOR_ID));
    assert!(ids.contains(&"char-15"), "prefix match included");
    assert!(ids.contains(&"char-16"), "transliteration variant included");
    assert!(ids.contains(&"char-17"), "unique surname match included");
    assert!(ids.contains(&"char-25"), "nickname match included");
    assert!(ids.contains(&"char-20"), "history speaker included");
    assert!(ids.contains(&"char-1"), "voiced cast padded in");
    assert!(ids.contains(&"char-2"));
    assert!(ids.contains(&"char-3"));
    assert!(ids.contains(&"char-4"), "archetype-mapped cast padded in");
    assert!(
        !ids.contains(&"char-29"),
        "absent unvoiced character pruned"
    );
    assert!(ids.len() <= 12);

    // Small rosters (<= 20) are never pruned.
    settings.characters.truncate(15);
    let full = prune_roster_for_batch(&settings, &[request(1)], &[], "");
    assert_eq!(full.len(), 15);
}

#[test]
fn resolve_maps_character_archetypes_to_global_voices_without_overriding_narrator_or_explicit_voices(
) {
    use std::collections::BTreeMap;

    use crate::models::VoiceArchetype;

    let mut settings = BookNarrationSettings::new(42);
    let default_voice = TtsVoiceRef::System {
        voice_id: "default-reader".into(),
    };
    let youth_female_voice = TtsVoiceRef::System {
        voice_id: "global-youth-female".into(),
    };
    let elder_male_voice = TtsVoiceRef::System {
        voice_id: "global-elder-male".into(),
    };
    let dedicated = TtsVoiceRef::System {
        voice_id: "lead-voice".into(),
    };
    let mut archetype_voices = BTreeMap::new();
    archetype_voices.insert(VoiceArchetype::YouthFemale, youth_female_voice.clone());
    archetype_voices.insert(VoiceArchetype::ElderMale, elder_male_voice.clone());

    settings.characters.extend([
        BookCharacter {
            id: "minor-youth-female".into(),
            name: "希尔德".into(),
            nicknames: vec![],
            description: "年轻聪慧的少女幕僚".into(),
            archetype: Some(VoiceArchetype::YouthFemale),
            voice: None,
            instructions: "清亮理性".into(),
            source: None,
        },
        BookCharacter {
            id: "minor-elder-male".into(),
            name: "梅尔卡兹".into(),
            nicknames: vec![],
            description: "沉稳宿将老人".into(),
            archetype: Some(VoiceArchetype::ElderMale),
            voice: None,
            instructions: "低沉威严".into(),
            source: None,
        },
        BookCharacter {
            id: "unconfigured-archetype".into(),
            name: "小男孩".into(),
            nicknames: vec![],
            description: "男童".into(),
            archetype: Some(VoiceArchetype::ChildMale),
            voice: None,
            instructions: String::new(),
            source: None,
        },
        BookCharacter {
            id: "main-lead".into(),
            name: "主角".into(),
            nicknames: vec![],
            description: "青年".into(),
            archetype: Some(VoiceArchetype::YouthMale),
            voice: Some(dedicated.clone()),
            instructions: String::new(),
            source: None,
        },
    ]);

    let make_plan = |id: &str, delivery: &str| NarrationPlan {
        segments: vec![NarrationSegment {
            start_utf16: 0,
            end_utf16: 4,
            character_id: id.into(),
            delivery: delivery.into(),
        }],
        fallback: false,
    };
    let mut source = request(1);
    source.text = "你好世界".into();

    let resolve_fn = crate::services::narration::reading_plan::resolve;
    let narrator_res = resolve_fn(
        &[],
        &archetype_voices,
        &source,
        &make_plan(NARRATOR_ID, ""),
        &settings,
        &default_voice,
        "k",
    )
    .unwrap();
    assert_eq!(narrator_res[0].speech.voice, default_voice);

    let youth_res = resolve_fn(
        &[],
        &archetype_voices,
        &source,
        &make_plan("minor-youth-female", "克制"),
        &settings,
        &default_voice,
        "k",
    )
    .unwrap();
    assert_eq!(youth_res[0].speech.voice, youth_female_voice);
    assert_eq!(youth_res[0].speech.instructions, "清亮理性\n克制");

    let elder_res = resolve_fn(
        &[],
        &archetype_voices,
        &source,
        &make_plan("minor-elder-male", ""),
        &settings,
        &default_voice,
        "k",
    )
    .unwrap();
    assert_eq!(elder_res[0].speech.voice, elder_male_voice);
    assert_eq!(elder_res[0].speech.instructions, "低沉威严");

    let unconfigured_res = resolve_fn(
        &[],
        &archetype_voices,
        &source,
        &make_plan("unconfigured-archetype", ""),
        &settings,
        &default_voice,
        "k",
    )
    .unwrap();
    assert_eq!(unconfigured_res[0].speech.voice, default_voice);

    let lead_res = resolve_fn(
        &[],
        &archetype_voices,
        &source,
        &make_plan("main-lead", ""),
        &settings,
        &default_voice,
        "k",
    )
    .unwrap();
    assert_eq!(lead_res[0].speech.voice, dedicated);

    // Unavailable archetype provider falls back cleanly to default voice.
    archetype_voices.insert(
        VoiceArchetype::ElderMale,
        TtsVoiceRef::Provider {
            profile_id: "missing-provider".into(),
            voice_id: "v1".into(),
        },
    );
    let fallback_res = resolve_fn(
        &[],
        &archetype_voices,
        &source,
        &make_plan("minor-elder-male", ""),
        &settings,
        &default_voice,
        "k",
    )
    .unwrap();
    assert_eq!(fallback_res[0].speech.voice, default_voice);
}

#[tokio::test]
async fn auto_cast_characters_assigns_within_selected_tree_targets_and_writes_instructions() {
    use crate::models::{
        LlmStreamEvent, NarrationAutoCastRequest, NarrationCastTarget, VoiceArchetype,
    };

    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    let mut settings = setup(root.path()).await;
    let preserved_voice = settings.characters[1].voice.clone();
    let preserved_instructions = settings.characters[1].instructions.clone();

    settings.characters.extend([
        BookCharacter {
            id: "char-julian".into(),
            name: "尤利安".into(),
            nicknames: vec![],
            description: "机敏好学的少年养子".into(),
            archetype: None,
            voice: None,
            instructions: String::new(),
            source: None,
        },
        BookCharacter {
            id: "char-hilde".into(),
            name: "希尔德".into(),
            nicknames: vec![],
            description: "冷静聪慧的贵族少女".into(),
            archetype: None,
            voice: None,
            instructions: String::new(),
            source: None,
        },
        BookCharacter {
            id: "char-merkatz".into(),
            name: "梅尔卡兹".into(),
            nicknames: vec![],
            description: "经验丰富的帝国老将老人".into(),
            archetype: None,
            voice: None,
            instructions: String::new(),
            source: None,
        },
    ]);
    let initial = NarrationService::save_settings(root.path(), settings)
        .await
        .unwrap();
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();

    // 1. Cast within global archetypes: writes archetype + personalized instructions, preserves char-chen.
    let events = std::sync::Mutex::new(Vec::new());
    let progress = |event: LlmStreamEvent| events.lock().unwrap().push(event);
    let updated = NarrationService::auto_cast_characters_with_progress(
        root.path(),
        &config,
        NarrationAutoCastRequest {
            book_id: 42,
            language: "zh-CN".into(),
            targets: vec![
                NarrationCastTarget::Archetype {
                    archetype: VoiceArchetype::YouthMale,
                },
                NarrationCastTarget::Archetype {
                    archetype: VoiceArchetype::YouthFemale,
                },
                NarrationCastTarget::Archetype {
                    archetype: VoiceArchetype::ElderMale,
                },
            ],
        },
        None,
        Some(&progress),
    )
    .await
    .unwrap();
    assert!(events
        .lock()
        .unwrap()
        .iter()
        .any(|event| matches!(event, LlmStreamEvent::Started)));
    assert_eq!(updated.identity_revision, initial.identity_revision);
    assert_eq!(updated.characters[1].voice, preserved_voice);
    assert_eq!(updated.characters[1].instructions, preserved_instructions);

    let julian = updated
        .characters
        .iter()
        .find(|c| c.id == "char-julian")
        .unwrap();
    assert_eq!(julian.archetype, Some(VoiceArchetype::YouthMale));
    assert_eq!(julian.voice, None);
    assert!(julian.instructions.contains("尤利安"));

    let hilde = updated
        .characters
        .iter()
        .find(|c| c.id == "char-hilde")
        .unwrap();
    assert_eq!(hilde.archetype, Some(VoiceArchetype::YouthFemale));
    assert!(hilde.instructions.contains("希尔德"));

    let merkatz = updated
        .characters
        .iter()
        .find(|c| c.id == "char-merkatz")
        .unwrap();
    assert_eq!(merkatz.archetype, Some(VoiceArchetype::ElderMale));

    // 2. Re-cast when user selects concrete provider/system voices in tree: maps to concrete voices and clears archetype.
    let v1 = TtsVoiceRef::System {
        voice_id: "sys-1".into(),
    };
    let v2 = TtsVoiceRef::System {
        voice_id: "sys-2".into(),
    };
    let recast = NarrationService::auto_cast_characters(
        root.path(),
        &config,
        NarrationAutoCastRequest {
            book_id: 42,
            language: "zh-CN".into(),
            targets: vec![
                NarrationCastTarget::Voice {
                    voice: v1.clone(),
                    label: "System · Voice 1".into(),
                    gender: Some("male".into()),
                },
                NarrationCastTarget::Voice {
                    voice: v2.clone(),
                    label: "System · Voice 2".into(),
                    gender: Some("female".into()),
                },
            ],
        },
        None,
    )
    .await
    .unwrap();
    for id in ["char-julian", "char-hilde", "char-merkatz"] {
        let ch = recast.characters.iter().find(|c| c.id == id).unwrap();
        assert_eq!(ch.archetype, None);
        assert!(ch.voice == Some(v1.clone()) || ch.voice == Some(v2.clone()));
    }
}
