use std::collections::BTreeMap;

use super::*;
use crate::models::{
    NarrationPlanEntry, NarrationSpeech, TtsProviderProfile, TtsVoiceRef, VoiceArchetype,
};

impl NarrationService {
    /// Analyze source units together, independent of voice selection and synthesis.
    pub async fn analyze_batch(
        root: &Path,
        config_path: &Path,
        requests: Vec<NarrationRequest>,
        credential: Option<&crate::models::LlmCredential>,
    ) -> Result<(), CoreError> {
        Self::analyze_batch_with_progress(root, config_path, requests, credential, None).await
    }

    pub async fn analyze_batch_with_progress(
        root: &Path,
        config_path: &Path,
        requests: Vec<NarrationRequest>,
        credential: Option<&crate::models::LlmCredential>,
        progress: Option<crate::models::LlmProgress<'_>>,
    ) -> Result<(), CoreError> {
        let first = requests.first().ok_or_else(|| error("REQUEST_INVALID"))?;
        if requests.len() > 10000
            || requests.iter().map(|r| r.text.len()).sum::<usize>() > 8_000_000
        {
            return Err(error("REQUEST_INVALID"));
        }
        let mut sources = HashSet::new();
        for request in &requests {
            validate_request(request)?;
            if request.book_id != first.book_id
                || request.content_version != first.content_version
                || !sources.insert(&request.source_key)
            {
                return Err(error("REQUEST_INVALID"));
            }
        }
        if requests
            .windows(2)
            .any(|pair| pair[0].position > pair[1].position)
        {
            return Err(error("REQUEST_INVALID"));
        }
        let context = LibraryContext::open(root).await?;
        let repository = NarrationRepository::new(context.database());
        let session = repository
            .session(first.book_id, &first.content_version)
            .await?;
        let lock = book_lock(&format!("{}:{}", context.path(), first.book_id));
        let _guard = lock.lock().await;
        let settings = repository.settings(first.book_id).await?;
        if !settings.enabled {
            return Ok(());
        }
        if !settings.merge_sources.is_empty() {
            return Err(error("MERGE_REQUIRED"));
        }
        let profile = LlmService::selected_profile(config_path)?;
        let credential = credential_for(&profile, credential)?;
        let output = output_limit(&profile);
        let memory_reserve = (profile.context_window / 4).min(7168);
        let base_prompt_len = if settings.characters.len() > ROSTER_PRUNE_THRESHOLD {
            let sample: Vec<&BookCharacter> = settings
                .characters
                .iter()
                .take(ROSTER_PRUNE_THRESHOLD)
                .collect();
            prompt_for_roster(&sample, "").content.len()
        } else {
            prompt(&settings, "").content.len()
        };
        let input_budget = (profile
            .context_window
            .saturating_sub(output + memory_reserve + 1024) as usize)
            .saturating_sub(base_prompt_len);
        let unit_limit = (output as usize / 96).max(1);
        let mut index = 0;
        while index < requests.len() {
            let active = repository
                .session(first.book_id, &first.content_version)
                .await?;
            if active.epoch != session.epoch
                || LlmService::selected_profile(config_path)? != profile
            {
                return Err(error("STALE_REQUEST"));
            }
            let request = &requests[index];
            let key = cache_key(request, &profile, &settings.scope_id)?;
            if repository.cached(&session, &key).await?.is_some() {
                index += 1;
                continue;
            }
            let mut keys = select_batch(
                &repository,
                &session,
                &profile,
                &settings.scope_id,
                &requests[index..],
                key,
                unit_limit,
                input_budget,
            )
            .await?;
            if keys.is_empty() {
                return Err(error("CONTEXT_LIMIT"));
            }
            let checkpoint = repository
                .checkpoint(&session, request.position, &settings.scope_id)
                .await?;
            let history = repository
                .history(
                    &session,
                    request.position,
                    checkpoint.through_seq,
                    checkpoint.position,
                    &settings.scope_id,
                )
                .await?;
            let (count, plans, checkpoint) = analyze_with_split(
                &profile,
                credential,
                &settings,
                &requests[index..index + keys.len()],
                &checkpoint.summary,
                &history,
                progress,
            )
            .await?;
            keys.truncate(count);
            let end = index + count;
            if LlmService::selected_profile(config_path)? != profile {
                return Err(error("STALE_REQUEST"));
            }
            let batch: Vec<_> = keys
                .iter()
                .zip(requests[index..end].iter())
                .zip(plans.iter())
                .map(|((k, req), plan)| (k.as_str(), req, plan))
                .collect();
            repository
                .commit_batch(&session, &settings, &batch, checkpoint)
                .await?;
            index = end;
        }
        Ok(())
    }

    pub async fn reading_plan(
        root: &Path,
        config_path: &Path,
        book_id: i64,
        content_version: &str,
        default_voice: TtsVoiceRef,
    ) -> Result<Vec<NarrationPlanEntry>, CoreError> {
        let context = LibraryContext::open(root).await?;
        let repository = NarrationRepository::new(context.database());
        let settings = repository.settings(book_id).await?;
        let session = repository.session(book_id, content_version).await?;
        let profile = LlmService::selected_profile(config_path)?;
        let mut result = Vec::new();
        let tts_config = super::super::tts::TtsService::get_config(config_path)?;
        let profiles = tts_config.profiles();
        for entry in repository.entries(&session, &settings).await? {
            if entry.cache_key != cache_key(&entry.request, &profile, &settings.scope_id)? {
                continue;
            }
            result.extend(resolve(
                &profiles,
                &tts_config.archetype_voices,
                &entry.request,
                &entry.plan,
                &settings,
                &default_voice,
                &entry.cache_key,
            )?);
        }
        Ok(result)
    }

    pub async fn clear_reading_plan(
        sidecar_root: &Path,
        book_id: i64,
        content_version: &str,
        ids: Vec<String>,
    ) -> Result<(), CoreError> {
        let context = LibraryContext::open(sidecar_root).await?;
        let repository = NarrationRepository::new(context.database());
        let session = repository.session(book_id, content_version).await?;
        let ranges = ids
            .iter()
            .map(|id| parse_entry_id(id))
            .collect::<Result<Vec<_>, CoreError>>()?;
        repository.clear(&session, &ranges).await
    }

    pub async fn reassign_reading_plan_entry(
        root: &Path,
        book_id: i64,
        content_version: &str,
        entry_id: &str,
        character_id: &str,
    ) -> Result<(), CoreError> {
        let (key, start, end) = parse_entry_id(entry_id)?;
        let context = LibraryContext::open(root).await?;
        let repository = NarrationRepository::new(context.database());
        let settings = repository.settings(book_id).await?;
        if !settings
            .characters
            .iter()
            .any(|character| character.id == character_id)
        {
            return Err(error("REQUEST_INVALID"));
        }
        let session = repository.session(book_id, content_version).await?;
        repository
            .reassign(&session, &key, start, end, character_id)
            .await
    }
}

fn parse_entry_id(id: &str) -> Result<(String, u32, u32), CoreError> {
    let parts = id.split(':').collect::<Vec<_>>();
    if parts.len() != 3 {
        return Err(error("REQUEST_INVALID"));
    }
    let start = parts[1]
        .parse::<u32>()
        .map_err(|_| error("REQUEST_INVALID"))?;
    let end = parts[2]
        .parse::<u32>()
        .map_err(|_| error("REQUEST_INVALID"))?;
    if start >= end {
        return Err(error("REQUEST_INVALID"));
    }
    Ok((parts[0].to_owned(), start, end))
}

#[allow(clippy::too_many_arguments)]
async fn select_batch(
    repository: &NarrationRepository<'_>,
    session: &crate::repositories::narration::Session,
    profile: &crate::models::LlmProviderProfile,
    scope_id: &str,
    remaining: &[NarrationRequest],
    first_key: String,
    unit_limit: usize,
    input_budget: usize,
) -> Result<Vec<String>, CoreError> {
    let mut keys = Vec::new();
    let mut bytes = 0;
    for (offset, candidate) in remaining.iter().take(unit_limit).enumerate() {
        let candidate_key = if offset == 0 {
            first_key.clone()
        } else {
            let next_key = cache_key(candidate, profile, scope_id)?;
            if repository.cached(session, &next_key).await?.is_some() {
                break;
            }
            next_key
        };
        let size = serde_json::to_string(&candidate.text)?.len() + 48;
        let neighbor_overhead = if offset == 0 {
            remaining[0].before.len() + 32
        } else {
            0
        } + candidate.after.len()
            + 32;
        if bytes + size + neighbor_overhead > input_budget {
            break;
        }
        bytes += size;
        keys.push(candidate_key);
    }
    Ok(keys)
}

fn is_splittable_error(err: &CoreError) -> bool {
    matches!(
        err,
        CoreError::Config(code)
            if matches!(
                code.as_str(),
                "LLM_OUTPUT_LIMIT"
                    | "LLM_INVALID_RESPONSE"
                    | "NARRATION_PLAN_INVALID"
                    | "NARRATION_CONTEXT_LIMIT"
            )
    )
}

type SplitAnalysis = (usize, Vec<NarrationPlan>, Option<(i64, f64, String)>);

async fn analyze_with_split(
    profile: &crate::models::LlmProviderProfile,
    credential: Option<&str>,
    settings: &BookNarrationSettings,
    requests: &[NarrationRequest],
    checkpoint: &str,
    history: &[crate::repositories::narration::HistoryEntry],
    progress: Option<crate::models::LlmProgress<'_>>,
) -> Result<SplitAnalysis, CoreError> {
    let mut count = requests.len();
    loop {
        match analyze(
            profile,
            credential,
            settings,
            &requests[..count],
            checkpoint.to_owned(),
            history,
            progress,
        )
        .await
        {
            Ok((plans, next_checkpoint)) => return Ok((count, plans, next_checkpoint)),
            Err(err) if count > 1 && is_splittable_error(&err) => {
                count /= 2;
            }
            Err(err) => return Err(err),
        }
    }
}

pub(super) fn resolve(
    profiles: &[TtsProviderProfile],
    archetype_voices: &BTreeMap<VoiceArchetype, TtsVoiceRef>,
    request: &NarrationRequest,
    plan: &NarrationPlan,
    settings: &BookNarrationSettings,
    default_voice: &TtsVoiceRef,
    key: &str,
) -> Result<Vec<NarrationPlanEntry>, CoreError> {
    let narrator = settings
        .characters
        .iter()
        .find(|c| c.id == NARRATOR_ID)
        .ok_or_else(|| error("NARRATOR_REQUIRED"))?;
    let source: Vec<u16> = request.text.encode_utf16().collect();
    let mut runs: Vec<NarrationPlanEntry> = Vec::new();
    for segment in &plan.segments {
        let character = settings
            .characters
            .iter()
            .find(|c| c.id == segment.character_id)
            .unwrap_or(narrator);
        // Role settings sync across devices; an unavailable local model inherits the reader voice.
        let voice = resolve_character_voice(profiles, archetype_voices, character, default_voice);
        let instructions = [character.instructions.as_str(), segment.delivery.as_str()]
            .into_iter()
            .filter(|v| !v.trim().is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        let text = source
            .get(segment.start_utf16 as usize..segment.end_utf16 as usize)
            .and_then(|s| String::from_utf16(s).ok())
            .ok_or_else(|| error("PLAN_INVALID"))?;
        if let Some(previous) = runs.last_mut() {
            if previous.speech.end_utf16 == segment.start_utf16
                && previous.character_id == character.id
                && previous.speech.voice == *voice
                && previous.speech.instructions == instructions
            {
                previous.speech.text.push_str(&text);
                previous.speech.end_utf16 = segment.end_utf16;
                continue;
            }
        }
        runs.push(NarrationPlanEntry {
            id: String::new(),
            source_key: request.source_key.clone(),
            position: request.position,
            character_id: character.id.clone(),
            character_name: character.name.clone(),
            speech: NarrationSpeech {
                text,
                start_utf16: segment.start_utf16,
                end_utf16: segment.end_utf16,
                voice: voice.clone(),
                instructions,
            },
        });
    }
    let mut result = Vec::new();
    for run in runs {
        let voice = &run.speech.voice;
        let limit = match voice {
            TtsVoiceRef::Provider { profile_id, .. } => profiles
                .iter()
                .find(|profile| profile.id == *profile_id)
                .map(crate::infrastructure::tts::capabilities)
                .and_then(|c| c.max_input_chars)
                .unwrap_or(4096) as usize,
            TtsVoiceRef::System { .. } => 4096,
        };
        let mut start = run.speech.start_utf16;
        for text in split_text(&run.speech.text, limit) {
            let end = start + text.encode_utf16().count() as u32;
            result.push(NarrationPlanEntry {
                id: format!("{key}:{start}:{end}"),
                speech: NarrationSpeech {
                    text: text.to_owned(),
                    start_utf16: start,
                    end_utf16: end,
                    ..run.speech.clone()
                },
                ..run.clone()
            });
            start = end;
        }
    }
    Ok(result)
}

fn is_voice_available(profiles: &[TtsProviderProfile], voice: &TtsVoiceRef) -> bool {
    match voice {
        TtsVoiceRef::Provider { profile_id, .. } => {
            profiles.iter().any(|profile| profile.id == *profile_id)
        }
        TtsVoiceRef::System { .. } => true,
    }
}

fn resolve_character_voice<'a>(
    profiles: &[TtsProviderProfile],
    archetype_voices: &'a BTreeMap<VoiceArchetype, TtsVoiceRef>,
    character: &'a BookCharacter,
    default_voice: &'a TtsVoiceRef,
) -> &'a TtsVoiceRef {
    if let Some(voice) = character.voice.as_ref() {
        return if is_voice_available(profiles, voice) {
            voice
        } else {
            default_voice
        };
    }
    if character.id != NARRATOR_ID {
        if let Some(voice) = character
            .archetype
            .and_then(|archetype| archetype_voices.get(&archetype))
            .filter(|voice| is_voice_available(profiles, voice))
        {
            return voice;
        }
    }
    default_voice
}

fn split_text(mut text: &str, limit: usize) -> Vec<&str> {
    let mut chunks = Vec::new();
    while !text.is_empty() {
        let end = text
            .char_indices()
            .nth(limit)
            .map(|(i, _)| i)
            .unwrap_or(text.len());
        let end = if end < text.len() {
            text[..end]
                .char_indices()
                .filter(|(_, c)| c.is_whitespace() || "。！？；.!?;".contains(*c))
                .map(|(i, c)| i + c.len_utf8())
                .next_back()
                .filter(|i| *i >= end / 2)
                .unwrap_or(end)
        } else {
            end
        };
        chunks.push(&text[..end]);
        text = &text[end..];
    }
    chunks
}
