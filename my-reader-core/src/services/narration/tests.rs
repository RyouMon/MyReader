mod character_drafts;
mod reading_plan;
mod scopes;

use super::*;
use crate::models::{BookCharacter, CharacterImportRequest, LlmProtocol, TtsVoiceRef};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

struct Fixture {
    endpoint: String,
    requests: Arc<Mutex<Vec<Value>>>,
    task: tokio::task::JoinHandle<()>,
    slow_request: Arc<tokio::sync::Notify>,
    release_slow: Arc<tokio::sync::Notify>,
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn fixture() -> Fixture {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let requests = Arc::new(Mutex::new(Vec::new()));
    let captured = requests.clone();
    let slow_request = Arc::new(tokio::sync::Notify::new());
    let release_slow = Arc::new(tokio::sync::Notify::new());
    let received = slow_request.clone();
    let release = release_slow.clone();
    let task = tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let captured = captured.clone();
            let received = received.clone();
            let release = release.clone();
            tokio::spawn(async move {
                let mut bytes = Vec::new();
                let (head, body) = loop {
                    let mut chunk = [0; 4096];
                    let count = stream.read(&mut chunk).await.unwrap();
                    if count == 0 {
                        return;
                    }
                    bytes.extend_from_slice(&chunk[..count]);
                    if let Some(end) = bytes.windows(4).position(|window| window == b"\r\n\r\n") {
                        let head = String::from_utf8_lossy(&bytes[..end]).to_string();
                        let length = head
                            .lines()
                            .find_map(|line| {
                                let (name, value) = line.split_once(':')?;
                                name.eq_ignore_ascii_case("content-length")
                                    .then(|| value.trim().parse::<usize>().unwrap())
                            })
                            .unwrap_or(0);
                        if bytes.len() >= end + 4 + length {
                            break (head, bytes[end + 4..end + 4 + length].to_vec());
                        }
                    }
                };
                let request: Value = serde_json::from_slice(&body)
                    .unwrap_or_else(|_| json!({"url":head.lines().next()}));
                captured.lock().unwrap().push(request.clone());
                let response = if head.contains("list=search") {
                    json!({"query":{"search":[{"pageid":1,"title":"Fixture book"}]}})
                } else if head.contains("prop=revisions") {
                    let mut content = format!("Fixture book by Writer\n== Characters ==\n; 陈默\nA teacher, alias 老陈. {}\n", "A long biography. ".repeat(300));
                    for index in 1..=30 {
                        content.push_str(&format!("; Person {index}\nA supporting character.\n"));
                    }
                    content.push_str("== Publication ==\nUnrelated publication history");
                    json!({"query":{"pages":[{"revisions":[{"slots":{"main":{"content":content}}}]}]}})
                } else {
                    let messages = request["messages"]
                        .as_array()
                        .or_else(|| request["input"].as_array())
                        .unwrap();
                    let system = messages[0]["content"].as_str().unwrap();
                    let result = if system.starts_with("Summarize") {
                        json!({"summary":"The classroom scene continues. char-chen is 陈默, alias 老陈; never change the stable ID."})
                    } else if system.starts_with("Extract") {
                        let input: Value = serde_json::from_str(
                            messages.last().unwrap()["content"].as_str().unwrap(),
                        )
                        .unwrap();
                        let content = input["sources"][0]["content"].as_str().unwrap();
                        if request["model"] == "slow-draft" {
                            received.notify_one();
                            release.notified().await;
                        }
                        let source_url = if request["model"] == "invalid-source" {
                            "https://unverified.invalid/"
                        } else {
                            input["sources"][0]["url"].as_str().unwrap()
                        };
                        let mut characters = vec![
                            json!({"name":"陈默","nicknames":["老陈"],"description":"A teacher","sourceUrl":source_url}),
                        ];
                        if request["model"] == "shared-nickname" && content == "second character" {
                            characters[0]["name"] = json!("老陈");
                            characters[0]["nicknames"] = json!(["陈默"]);
                        }
                        if request["model"] == "name-variants" {
                            characters[0]["name"] = json!(if content == "first character" {
                                "陳默"
                            } else {
                                "陈默"
                            });
                            characters.push(json!({"name":"陈　默","nicknames":["老师"],"description":"A teacher","sourceUrl":source_url}));
                        }
                        for index in 1..=30 {
                            if content.contains(&format!("; Person {index}\n")) {
                                characters.push(json!({"name":format!("Person {index}"),"nicknames":[],"description":"A supporting character","sourceUrl":source_url}));
                            }
                        }
                        if request["model"] == "bare-array" {
                            json!([
                                {"name": "莱因哈特", "nicknames": ["金发小子", null], "description": "银河帝国皇帝", "sourceUrl": source_url}
                            ])
                        } else {
                            let characters = if request["model"] == "no-characters" {
                                Vec::new()
                            } else if request["model"] == "large-cast" {
                                (1..=84)
                                    .map(|index| match index {
                                        1 => json!({"name":format!("角色{index}"),"nicknames":null,"description":"银河帝国角色","sourceUrl":source_url}),
                                        2 => json!({"name":format!("角色{index}"),"sourceUrl":source_url}),
                                        _ => json!({"name":format!("角色{index}"),"nicknames":[],"description":"银河帝国角色","sourceUrl":source_url}),
                                    })
                                    .collect()
                            } else if request["model"] == "echo-lines" {
                                content
                                    .lines()
                                    .filter(|line| !line.trim().is_empty())
                                    .map(|line| {
                                        let (name, desc) = line.split_once('：').unwrap_or((line, ""));
                                        json!({"name":name.trim(),"nicknames":[],"description":desc.trim(),"sourceUrl":source_url})
                                    })
                                    .collect()
                            } else {
                                characters
                            };
                            json!({"characters":characters})
                        }
                    } else if system.starts_with("Match each") {
                        let input: Value = serde_json::from_str(
                            messages.last().unwrap()["content"].as_str().unwrap(),
                        )
                        .unwrap();
                        let existing = input["existing"].as_array().unwrap();
                        json!({"matches":input["incoming"].as_array().unwrap().iter().map(|incoming| json!({"characterId":incoming["id"],"targetCharacterId":existing.iter().find(|character| character["name"] == incoming["name"]).map(|character| character["id"].clone())})).collect::<Vec<_>>()})
                    } else if system.starts_with("Assign each") {
                        let input: Value = serde_json::from_str(
                            messages.last().unwrap()["content"].as_str().unwrap(),
                        )
                        .unwrap();
                        let targets = input["targets"].as_array().unwrap();
                        let assignments: Vec<Value> = input["characters"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .enumerate()
                            .map(|(index, character)| {
                                let desc = character["description"].as_str().unwrap_or_default();
                                let matched = targets
                                    .iter()
                                    .find(|target| {
                                        if desc.contains("少女") {
                                            target["archetype"] == "youthFemale"
                                        } else if desc.contains("老人") {
                                            target["archetype"] == "elderMale"
                                        } else if desc.contains("少年") {
                                            target["archetype"] == "youthMale"
                                        } else {
                                            false
                                        }
                                    })
                                    .unwrap_or_else(|| &targets[index % targets.len()]);
                                json!({
                                    "id": character["id"],
                                    "targetId": matched["id"],
                                    "instructions": format!("语调鲜明·{}", character["name"].as_str().unwrap_or_default()),
                                })
                            })
                            .collect();
                        json!({"assignments": assignments})
                    } else if system.starts_with("You assign") {
                        let input: Value = serde_json::from_str(
                            messages.last().unwrap()["content"].as_str().unwrap(),
                        )
                        .unwrap();
                        if input["units"].to_string().contains("slow") {
                            received.notify_one();
                            release.notified().await;
                        }
                        json!({"segments":[{"from":"u0","through":format!("u{}", input["units"].as_array().unwrap().len() - 1),"characterId":"char-chen","delivery":"calm","parts":[]}]})
                    } else {
                        json!({"ok":true})
                    };
                    let limited = (system.starts_with("Extract")
                        && (request["model"] == "always-limited"
                            || (request["model"] == "retry-limit"
                                && request["max_output_tokens"] == 8192)))
                        || (system.starts_with("You assign")
                            && request["model"] == "split-on-large-batch"
                            && serde_json::from_str::<Value>(
                                messages.last().unwrap()["content"].as_str().unwrap(),
                            )
                            .ok()
                            .and_then(|input| input["units"].as_array().map(Vec::len))
                            .is_some_and(|len| len > 2));
                    if limited {
                        if request.get("input").is_some() {
                            json!({"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"output":[]})
                        } else {
                            json!({"choices":[{"finish_reason":"length","message":{"content":""}}]})
                        }
                    } else if request.get("input").is_some() {
                        json!({"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":result.to_string()}]}]})
                    } else {
                        json!({"choices":[{"finish_reason":"stop","message":{"content":result.to_string()}}]})
                    }
                };
                let body = response.to_string();
                let response = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len());
                let _ = stream.write_all(response.as_bytes()).await;
            });
        }
    });
    Fixture {
        endpoint,
        requests,
        task,
        slow_request,
        release_slow,
    }
}

fn profile(endpoint: String) -> LlmProviderProfile {
    LlmProviderProfile {
        id: "fixture".into(),
        name: "Fixture".into(),
        protocol: LlmProtocol::ChatCompletions,
        endpoint,
        model: "fixture".into(),
        credential_reference: None,
        context_window: 32768,
        max_output_tokens: None,
        revision: 0,
    }
}

async fn setup(root: &Path) -> BookNarrationSettings {
    let mut settings = BookNarrationSettings::new(42);
    settings.enabled = true;
    settings.characters.push(BookCharacter {
        id: "char-chen".into(),
        name: "陈默".into(),
        nicknames: vec!["老陈".into()],
        description: "A teacher".into(),
        archetype: None,
        voice: Some(TtsVoiceRef::Provider {
            profile_id: "voice-provider".into(),
            voice_id: "A".into(),
        }),
        instructions: "沉稳的男声".into(),
        source: None,
    });
    NarrationService::save_settings(root, settings)
        .await
        .unwrap()
}

fn add_tts_profile(config: &Path, id: &str) {
    use crate::models::{TtsAudioFormat, TtsProviderKind, TtsProviderOptions, TtsProviderProfile};
    crate::services::tts::TtsService::upsert_profile(
        config,
        TtsProviderProfile {
            voice_names: Default::default(),
            id: id.into(),
            name: id.into(),
            kind: TtsProviderKind::OpenAiCompatible,
            endpoint: "https://tts.example/v1".into(),
            model: Some("speech".into()),
            credential_reference: None,
            revision: 0,
            options: TtsProviderOptions {
                kind: TtsProviderKind::OpenAiCompatible,
                response_format: TtsAudioFormat::Mp3,
                instructions: None,
                voices: vec!["A".into()],
            },
        },
    )
    .unwrap();
}

#[tokio::test]
async fn credentials_cannot_follow_a_provider_switch_or_configuration_edit() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let server = fixture().await;
    setup(root.path()).await;
    LlmService::upsert_profile(&config, profile(server.endpoint.clone())).unwrap();
    let original = LlmService::selected_profile(&config).unwrap();
    let credential = crate::models::LlmCredential {
        profile_id: original.id.clone(),
        profile_revision: original.revision,
        value: Some("fixture-secret".into()),
    };
    for mut replacement in [original.clone(), original] {
        if LlmService::selected_profile(&config).unwrap().revision > 1 {
            replacement.id = "other-provider".into();
        }
        let id = replacement.id.clone();
        LlmService::upsert_profile(&config, replacement).unwrap();
        LlmService::select_profile(&config, Some(id)).unwrap();
        let error = NarrationService::plan(root.path(), &config, request(1), Some(&credential))
            .await
            .unwrap_err();
        assert!(error.to_string().contains("STALE_REQUEST"));
        let error = NarrationService::import_characters(
            root.path(),
            &config,
            CharacterImportRequest {
                book_id: 42,
                title: "Novel".into(),
                authors: vec![],
                language: "en".into(),
            },
            Some(&credential),
        )
        .await
        .unwrap_err();
        assert!(error.to_string().contains("STALE_REQUEST"));
    }
    assert!(server.requests.lock().unwrap().is_empty());
    let selected = LlmService::selected_profile(&config).unwrap();
    let credential = crate::models::LlmCredential {
        profile_id: selected.id,
        profile_revision: selected.revision,
        value: Some("fixture-secret".into()),
    };
    NarrationService::plan(root.path(), &config, request(1), Some(&credential))
        .await
        .unwrap();
    assert_eq!(server.requests.lock().unwrap().len(), 1);
    assert!(!std::fs::read_to_string(config)
        .unwrap()
        .contains("fixture-secret"));
}

#[tokio::test]
async fn replay_after_a_backtrack_keeps_uncompacted_later_positions_and_excludes_future_text() {
    let root = tempfile::tempdir().unwrap();
    let settings = setup(root.path()).await;
    let context = LibraryContext::open(root.path()).await.unwrap();
    let repository = NarrationRepository::new(context.database());
    let session = repository.session(42, "sha256:fixture").await.unwrap();
    for (position, checkpoint) in [
        (20, None),
        (10, Some((2, 0.1, "Earlier scene".into()))),
        (80, None),
    ] {
        let request = request(position);
        repository
            .commit(
                &session,
                &settings,
                &format!("key-{position}"),
                &request,
                &NarrationPlan {
                    fallback: false,
                    ..NarrationPlan::narrator(&request.text)
                },
                checkpoint,
            )
            .await
            .unwrap();
    }
    let checkpoint = repository
        .checkpoint(&session, 0.4, &settings.scope_id)
        .await
        .unwrap();
    let history = repository
        .history(
            &session,
            0.4,
            checkpoint.through_seq,
            checkpoint.position,
            &settings.scope_id,
        )
        .await
        .unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].position, 0.2);
    assert_eq!(history[0].seq, 1);
    let earlier = repository
        .checkpoint(&session, 0.05, &settings.scope_id)
        .await
        .unwrap();
    assert!(earlier.summary.is_empty());
}

#[tokio::test]
async fn speech_preparation_keeps_identity_separate_from_voice_and_delivery() {
    let fixture = fixture().await;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    add_tts_profile(&config, "voice-provider");
    add_tts_profile(&config, "other-provider");
    LlmService::upsert_profile(&config, profile(fixture.endpoint.clone())).unwrap();
    let settings = setup(root.path()).await;
    let fallback = TtsVoiceRef::System {
        voice_id: "default".into(),
    };
    let speech =
        NarrationService::prepare(root.path(), &config, request(1), fallback.clone(), None)
            .await
            .unwrap();
    assert_eq!(speech[0].text, request(1).text);
    assert_eq!(
        speech[0].voice,
        settings.characters[1].voice.clone().unwrap()
    );
    assert_eq!(speech[0].instructions, "沉稳的男声\ncalm");
    assert_eq!(
        speech[0].end_utf16 as usize,
        request(1).text.encode_utf16().count()
    );
    let mut edited = settings.clone();
    edited.characters[1].voice = Some(TtsVoiceRef::Provider {
        profile_id: "other-provider".into(),
        voice_id: "A".into(),
    });
    edited.characters[1].instructions = "温柔的女声".into();
    let edited = NarrationService::save_settings(root.path(), edited)
        .await
        .unwrap();
    let replay = NarrationService::prepare(root.path(), &config, request(1), fallback, None)
        .await
        .unwrap();
    assert_eq!(fixture.requests.lock().unwrap().len(), 1);
    assert_eq!(replay[0].voice, edited.characters[1].voice.clone().unwrap());
    assert_eq!(replay[0].instructions, "温柔的女声\ncalm");
    assert_eq!(edited.identity_revision, settings.identity_revision);
    assert!(NarrationService::save_settings(root.path(), settings)
        .await
        .is_err());
}

#[tokio::test]
async fn default_character_model_follows_reader_settings_without_inheriting_narrator_voice() {
    let fixture = fixture().await;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    LlmService::upsert_profile(&config, profile(fixture.endpoint.clone())).unwrap();
    let mut settings = setup(root.path()).await;
    settings.characters[0].voice = Some(TtsVoiceRef::Provider {
        profile_id: "narrator-model".into(),
        voice_id: "narrator-voice".into(),
    });
    settings.characters[1].voice = None;
    NarrationService::save_settings(root.path(), settings)
        .await
        .unwrap();
    for reading_voice in [
        TtsVoiceRef::Provider {
            profile_id: "reader-model".into(),
            voice_id: "reader-voice".into(),
        },
        TtsVoiceRef::System {
            voice_id: "system-voice".into(),
        },
    ] {
        let speech = NarrationService::prepare(
            root.path(),
            &config,
            request(1),
            reading_voice.clone(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(speech[0].voice, reading_voice);
        assert_eq!(speech[0].instructions, "沉稳的男声\ncalm");
    }
    assert_eq!(fixture.requests.lock().unwrap().len(), 1);
    assert!(NarrationService::get_settings(root.path(), 42)
        .await
        .unwrap()
        .characters[1]
        .voice
        .is_none());
}

fn request(position: usize) -> NarrationRequest {
    NarrationRequest {
        book_id: 42,
        content_version: "sha256:fixture".into(),
        source_key: format!("chapter1:{position}"),
        position: position as f64 / 100.,
        text: format!("老陈说：你好🙂。{position}"),
        before: "A classroom".into(),
        after: String::new(),
    }
}

#[tokio::test]
async fn persistent_conversation_compacts_without_changing_character_identity_or_voice() {
    let fixture = fixture().await;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    LlmService::upsert_profile(&config, profile(fixture.endpoint.clone())).unwrap();
    let settings = setup(root.path()).await;
    for position in 1..=34 {
        let plan = NarrationService::plan(root.path(), &config, request(position), None)
            .await
            .unwrap();
        assert!(!plan.fallback);
        assert_eq!(plan.segments[0].character_id, "char-chen");
    }
    let context = LibraryContext::open(root.path()).await.unwrap();
    let repository = NarrationRepository::new(context.database());
    let session = repository.session(42, "sha256:fixture").await.unwrap();
    let checkpoint = repository
        .checkpoint(&session, 0.35, &settings.scope_id)
        .await
        .unwrap();
    assert!(checkpoint.through_seq > 0);
    assert!(checkpoint.summary.contains("char-chen"));
    let history = repository
        .history(
            &session,
            0.35,
            checkpoint.through_seq,
            checkpoint.position,
            &settings.scope_id,
        )
        .await
        .unwrap();
    assert!(history.len() < 10);
    let db_path = context.path().to_owned();
    drop(context);
    let removal = crate::database::close_database_file(Path::new(&db_path))
        .await
        .unwrap();
    drop(removal);
    assert_eq!(
        NarrationService::get_settings(root.path(), 42)
            .await
            .unwrap(),
        settings
    );
    let count = fixture.requests.lock().unwrap().len();
    let plan = NarrationService::plan(root.path(), &config, request(34), None)
        .await
        .unwrap();
    assert!(!plan.fallback);
    assert_eq!(fixture.requests.lock().unwrap().len(), count);
    NarrationService::plan(root.path(), &config, request(35), None)
        .await
        .unwrap();
    let requests = fixture.requests.lock().unwrap();
    let last = requests.last().unwrap()["messages"].as_array().unwrap();
    assert!(last[0]["content"]
        .as_str()
        .unwrap()
        .contains("classroom scene continues"));
    assert!(last.len() > 2);
    assert!(last.len() < 20);
}

#[tokio::test]
async fn encyclopedia_import_searches_reads_and_keeps_verified_provenance() {
    let fixture = fixture().await;
    let candidates = import::fixture_import(
        &fixture.endpoint,
        &CharacterImportRequest {
            book_id: 42,
            title: "Fixture book".into(),
            authors: vec!["Writer".into()],
            language: "zh".into(),
        },
        &profile(fixture.endpoint.clone()),
    )
    .await
    .unwrap();
    assert_eq!(candidates.len(), 31);
    assert!(candidates
        .iter()
        .any(|character| character.name == "Person 30"));
    assert_eq!(candidates[0].nicknames, vec!["老陈"]);
    assert_eq!(
        candidates[0].source.url,
        format!("{}/w/index.php?curid=1", fixture.endpoint)
    );
    let requests = fixture.requests.lock().unwrap();
    assert!(requests.iter().any(|request| request["url"]
        .as_str()
        .is_some_and(|url| url.contains("list=search"))));
    assert!(requests.iter().any(|request| request["url"]
        .as_str()
        .is_some_and(|url| url.contains("prop=revisions"))));
}

#[tokio::test]
async fn encyclopedia_import_retries_output_limits_once_within_the_context_budget() {
    for (model, context_window, succeeds, expected_limits) in [
        ("retry-limit", 32768, true, vec![8192, 16384]),
        ("retry-limit", 16384, false, vec![8192]),
        ("always-limited", 32768, false, vec![8192, 16384]),
    ] {
        let server = fixture().await;
        let mut provider = profile(server.endpoint.clone());
        provider.protocol = LlmProtocol::Responses;
        provider.model = model.into();
        provider.context_window = context_window;
        let result = import::fixture_import(
            &server.endpoint,
            &CharacterImportRequest {
                book_id: 42,
                title: "Fixture book".into(),
                authors: vec!["Writer".into()],
                language: "zh".into(),
            },
            &provider,
        )
        .await;
        if succeeds {
            assert_eq!(result.unwrap().len(), 31);
        } else {
            assert!(result.unwrap_err().to_string().contains("LLM_OUTPUT_LIMIT"));
        }
        let requests = server.requests.lock().unwrap();
        let limits: Vec<_> = requests
            .iter()
            .filter_map(|request| request["max_output_tokens"].as_u64())
            .collect();
        if succeeds {
            assert!(limits.chunks(2).all(|pair| pair == expected_limits));
        } else {
            assert_eq!(limits, expected_limits);
        }
    }
}

#[tokio::test]
async fn voice_and_roster_edits_preserve_historical_plans_while_new_units_use_updated_roster() {
    let fixture = fixture().await;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let mut llm_profile = profile(fixture.endpoint.clone());
    LlmService::upsert_profile(&config, llm_profile.clone()).unwrap();
    let mut settings = setup(root.path()).await;
    NarrationService::plan(root.path(), &config, request(1), None)
        .await
        .unwrap();
    settings.characters[1].instructions = "温柔的女声".into();
    settings = NarrationService::save_settings(root.path(), settings)
        .await
        .unwrap();
    NarrationService::plan(root.path(), &config, request(1), None)
        .await
        .unwrap();
    assert_eq!(fixture.requests.lock().unwrap().len(), 1);
    settings.characters[1].description = "Corrected identity".into();
    settings.characters.push(BookCharacter {
        id: "char-lin".into(),
        name: "林岚".into(),
        nicknames: vec![],
        description: "New supporting role".into(),
        archetype: None,
        voice: None,
        instructions: String::new(),
        source: None,
    });
    settings = NarrationService::save_settings(root.path(), settings)
        .await
        .unwrap();
    // Historical chapter plans stay visible and cached after adding/editing characters.
    let kept = NarrationService::reading_plan(
        root.path(),
        &config,
        42,
        "sha256:fixture",
        TtsVoiceRef::System {
            voice_id: "sys".into(),
        },
    )
    .await
    .unwrap();
    assert_eq!(kept.len(), 1);
    NarrationService::plan(root.path(), &config, request(1), None)
        .await
        .unwrap();
    assert_eq!(fixture.requests.lock().unwrap().len(), 1);
    // Provider rename / credential rotation keeps cached plans when model identity is unchanged.
    llm_profile.name = "Renamed Fixture".into();
    LlmService::upsert_profile(&config, llm_profile).unwrap();
    NarrationService::plan(root.path(), &config, request(1), None)
        .await
        .unwrap();
    assert_eq!(fixture.requests.lock().unwrap().len(), 1);
    // Newly analyzed units immediately receive the updated roster and still see prior history.
    NarrationService::plan(root.path(), &config, request(2), None)
        .await
        .unwrap();
    assert_eq!(fixture.requests.lock().unwrap().len(), 2);
    let last_system = fixture.requests.lock().unwrap().last().unwrap()["messages"][0]["content"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(last_system.contains("char-lin"));
    assert!(last_system.contains("Corrected identity"));
    // Clearing explicitly forces re-analysis for that entry.
    NarrationService::clear_reading_plan(
        root.path(),
        42,
        "sha256:fixture",
        vec![kept[0].id.clone()],
    )
    .await
    .unwrap();
    NarrationService::plan(root.path(), &config, request(1), None)
        .await
        .unwrap();
    assert_eq!(fixture.requests.lock().unwrap().len(), 3);
    assert!(settings.identity_revision > 0);
}

#[tokio::test]
async fn disabled_mode_makes_no_model_requests_and_rejects_inflight_commit() {
    let fixture = fixture().await;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    LlmService::upsert_profile(&config, profile(fixture.endpoint.clone())).unwrap();
    assert!(
        NarrationService::plan(root.path(), &config, request(1), None)
            .await
            .unwrap()
            .fallback
    );
    assert!(fixture.requests.lock().unwrap().is_empty());
    let mut settings = setup(root.path()).await;
    let mut slow = request(1);
    slow.text = "slow".into();
    let pending = NarrationService::plan(root.path(), &config, slow, None);
    let disable = async {
        fixture.slow_request.notified().await;
        settings.enabled = false;
        NarrationService::save_settings(root.path(), settings)
            .await
            .unwrap();
        fixture.release_slow.notify_one();
    };
    let (result, _) = tokio::join!(pending, disable);
    assert!(result.unwrap_err().to_string().contains("STALE_REQUEST"));
}

#[tokio::test]
async fn backtracking_excludes_future_scene_context_and_responses_protocol_works() {
    let fixture = fixture().await;
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("config.json");
    let mut provider = profile(fixture.endpoint.clone());
    provider.protocol = LlmProtocol::Responses;
    LlmService::upsert_profile(&config, provider).unwrap();
    setup(root.path()).await;
    let mut future = request(90);
    future.text = "FUTURE_SECRET".into();
    NarrationService::plan(root.path(), &config, future, None)
        .await
        .unwrap();
    assert!(
        !NarrationService::plan(root.path(), &config, request(10), None)
            .await
            .unwrap()
            .fallback
    );
    let requests = fixture.requests.lock().unwrap();
    assert!(!requests
        .last()
        .unwrap()
        .to_string()
        .contains("FUTURE_SECRET"));
    assert_eq!(requests.last().unwrap()["store"], false);
}
