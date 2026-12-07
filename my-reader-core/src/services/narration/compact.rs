use super::*;

pub(super) fn input(requests: &[NarrationRequest]) -> Value {
    json!({"units":requests.iter().enumerate().map(|(index, request)|
        json!({"id":format!("u{index}"),"text":request.text})).collect::<Vec<_>>()})
}

pub(super) fn input_with_context(requests: &[NarrationRequest], include_before: bool) -> Value {
    let mut payload = input(requests);
    let Some(map) = payload.as_object_mut() else {
        return payload;
    };
    if include_before {
        if let Some(before) = requests
            .first()
            .map(|r| r.before.trim())
            .filter(|text| !text.is_empty())
        {
            map.insert("contextBefore".into(), json!(before));
        }
    }
    if let Some(after) = requests
        .last()
        .map(|r| r.after.trim())
        .filter(|text| !text.is_empty())
    {
        map.insert("contextAfter".into(), json!(after));
    }
    payload
}

pub(super) fn schema() -> Value {
    let part = json!({"type":"object","properties":{
        "start":{"type":"string"},"characterId":{"type":"string"},"delivery":{"type":"string"}
    },"required":["start","characterId","delivery"],"additionalProperties":false});
    json!({"type":"object","properties":{"segments":{"type":"array","items":{
        "type":"object","properties":{"from":{"type":"string"},"through":{"type":"string"},
        "characterId":{"type":"string"},"delivery":{"type":"string"},"parts":{"type":"array","items":part}},
        "required":["from","through","characterId","delivery","parts"],"additionalProperties":false
    }}},"required":["segments"],"additionalProperties":false})
}

pub(super) fn decode(
    requests: &[NarrationRequest],
    value: &Value,
    settings: &BookNarrationSettings,
) -> Result<Vec<NarrationPlan>, CoreError> {
    let ranges = value["segments"]
        .as_array()
        .ok_or_else(|| error("PLAN_INVALID"))?;
    let mut plans = Vec::new();
    for range in ranges {
        let from = unit_index(&range["from"])?;
        let through = unit_index(&range["through"])?;
        if from != plans.len() || through < from || through >= requests.len() {
            return Err(error("PLAN_INVALID"));
        }
        let parts = range["parts"]
            .as_array()
            .ok_or_else(|| error("PLAN_INVALID"))?;
        if !parts.is_empty() && (from != through || parts.len() > 128) {
            return Err(error("PLAN_INVALID"));
        }
        for request in &requests[from..=through] {
            let text = &request.text;
            let mut segments = Vec::new();
            if parts.is_empty() {
                push_normalized_segments(&mut segments, text, 0, text.len(), range, settings)?;
            } else {
                let mut boundaries = vec![0];
                for (index, part) in parts.iter().enumerate() {
                    let anchor = part["start"]
                        .as_str()
                        .ok_or_else(|| error("PLAN_INVALID"))?;
                    if index == 0 {
                        if !anchor.is_empty() {
                            return Err(error("PLAN_INVALID"));
                        }
                        continue;
                    }
                    if anchor.is_empty() || anchor.len() > 512 {
                        return Err(error("PLAN_INVALID"));
                    }
                    let offset = find_next_boundary(text, *boundaries.last().unwrap(), anchor)?;
                    boundaries.push(offset);
                }
                boundaries.push(text.len());
                for (index, part) in parts.iter().enumerate() {
                    push_normalized_segments(
                        &mut segments,
                        text,
                        boundaries[index],
                        boundaries[index + 1],
                        part,
                        settings,
                    )?;
                }
            }
            plans.push(NarrationPlan {
                segments,
                fallback: false,
            });
        }
    }
    if plans.len() != requests.len() {
        return Err(error("PLAN_INVALID"));
    }
    Ok(plans)
}

fn find_next_boundary(text: &str, prev: usize, anchor: &str) -> Result<usize, CoreError> {
    let search_start = text
        .get(prev..)
        .and_then(|tail| tail.chars().next().map(|ch| prev + ch.len_utf8()))
        .ok_or_else(|| error("PLAN_INVALID"))?;
    let suffix = text
        .get(search_start..)
        .ok_or_else(|| error("PLAN_INVALID"))?;
    // Search only the remaining suffix so an identical phrase in an already-consumed span
    // does not trigger false ambiguity, while still rejecting ambiguous matches ahead.
    let mut matches = suffix.match_indices(anchor);
    let offset = matches
        .next()
        .map(|(relative, _)| search_start + relative)
        .ok_or_else(|| error("PLAN_INVALID"))?;
    if matches.next().is_some() {
        return Err(error("PLAN_INVALID"));
    }
    Ok(offset)
}

fn unit_index(value: &Value) -> Result<usize, CoreError> {
    value
        .as_str()
        .and_then(|id| id.strip_prefix('u'))
        .and_then(|id| id.parse().ok())
        .ok_or_else(|| error("PLAN_INVALID"))
}

fn segment(
    start_utf16: u32,
    end_utf16: u32,
    value: &Value,
    settings: &BookNarrationSettings,
) -> Result<NarrationSegment, CoreError> {
    let id = value["characterId"]
        .as_str()
        .ok_or_else(|| error("PLAN_INVALID"))?;
    let delivery = value["delivery"]
        .as_str()
        .filter(|v| v.len() <= 1000)
        .ok_or_else(|| error("PLAN_INVALID"))?;
    let known = settings.characters.iter().any(|c| c.id == id);
    Ok(NarrationSegment {
        start_utf16,
        end_utf16,
        character_id: if known { id.into() } else { NARRATOR_ID.into() },
        delivery: if known {
            delivery.into()
        } else {
            String::new()
        },
    })
}

fn push_normalized_segments(
    out: &mut Vec<NarrationSegment>,
    text: &str,
    span_start: usize,
    span_end: usize,
    value: &Value,
    settings: &BookNarrationSettings,
) -> Result<(), CoreError> {
    let start_utf16 = text[..span_start].encode_utf16().count() as u32;
    let end_utf16 = text[..span_end].encode_utf16().count() as u32;
    let base = segment(start_utf16, end_utf16, value, settings)?;
    if base.character_id == NARRATOR_ID {
        out.push(base);
        return Ok(());
    }
    let span = &text[span_start..span_end];
    let Some(pieces) = split_mixed_dialogue_span(span) else {
        out.push(base);
        return Ok(());
    };
    for (piece_start, piece_end, is_dialogue) in pieces {
        let abs_start = span_start + piece_start;
        let abs_end = span_start + piece_end;
        out.push(NarrationSegment {
            start_utf16: text[..abs_start].encode_utf16().count() as u32,
            end_utf16: text[..abs_end].encode_utf16().count() as u32,
            character_id: if is_dialogue {
                base.character_id.clone()
            } else {
                NARRATOR_ID.into()
            },
            delivery: if is_dialogue {
                base.delivery.clone()
            } else {
                String::new()
            },
        });
    }
    Ok(())
}

fn closing_quote_for(ch: char) -> Option<char> {
    match ch {
        '“' => Some('”'),
        '「' => Some('」'),
        '『' => Some('』'),
        '«' => Some('»'),
        '"' => Some('"'),
        _ => None,
    }
}

fn is_dialogue_intro_punct(ch: char) -> bool {
    matches!(
        ch,
        '：' | ':'
            | '，'
            | ','
            | '。'
            | '.'
            | '！'
            | '!'
            | '？'
            | '?'
            | '—'
            | '…'
            | '；'
            | ';'
            | '”'
            | '」'
            | '』'
            | '»'
            | '"'
    )
}

fn is_inner_dialogue_punct(ch: char) -> bool {
    matches!(
        ch,
        '。' | '！'
            | '？'
            | '，'
            | '、'
            | '；'
            | '：'
            | '…'
            | '—'
            | '.'
            | '!'
            | '?'
            | ','
            | ';'
            | ':'
    )
}

fn has_spoken_word(text: &str) -> bool {
    text.chars().any(char::is_alphanumeric)
}

fn find_dialogue_quotes(span: &str) -> Vec<(usize, usize)> {
    let mut quotes = Vec::new();
    let mut cursor = 0;
    while cursor < span.len() {
        let Some((rel, open_ch)) = span[cursor..]
            .char_indices()
            .find(|(_, ch)| closing_quote_for(*ch).is_some())
        else {
            break;
        };
        let q_start = cursor + rel;
        let close_ch = closing_quote_for(open_ch).unwrap();
        let after_open = q_start + open_ch.len_utf8();
        let before_trimmed = span[..q_start].trim_end();
        let has_dialogue_intro = before_trimmed.is_empty()
            || before_trimmed
                .chars()
                .last()
                .is_some_and(is_dialogue_intro_punct);

        let mut close_end = None;
        let mut inner_end = span.len();
        if open_ch == close_ch {
            if let Some((end_rel, _)) = span[after_open..]
                .char_indices()
                .find(|(_, ch)| *ch == close_ch)
            {
                inner_end = after_open + end_rel;
                close_end = Some(inner_end + close_ch.len_utf8());
            }
        } else {
            let mut depth = 1usize;
            for (end_rel, ch) in span[after_open..].char_indices() {
                if ch == open_ch {
                    depth += 1;
                } else if ch == close_ch {
                    depth -= 1;
                    if depth == 0 {
                        inner_end = after_open + end_rel;
                        close_end = Some(inner_end + close_ch.len_utf8());
                        break;
                    }
                }
            }
        }

        let q_end = match close_end {
            Some(end) => end,
            None if open_ch != close_ch && has_dialogue_intro => span.len(),
            None => {
                cursor = after_open;
                continue;
            }
        };

        let inner = &span[after_open..inner_end];
        let has_inner_punct = inner.chars().any(is_inner_dialogue_punct);
        if !inner.trim().is_empty() && (has_dialogue_intro || has_inner_punct) {
            quotes.push((q_start, q_end));
        }
        cursor = q_end;
    }
    quotes
}

/// If a character-assigned span mixes narration/attribution outside quotes with
/// direct dialogue inside quotes, isolate outside narration as `narrator`.
fn split_mixed_dialogue_span(span: &str) -> Option<Vec<(usize, usize, bool)>> {
    let quotes = find_dialogue_quotes(span);
    if quotes.is_empty() {
        return None;
    }

    let mut raw = Vec::new();
    let mut pos = 0;
    for (q_start, q_end) in quotes {
        if q_start > pos {
            raw.push((pos, q_start, false));
        }
        raw.push((q_start, q_end, true));
        pos = q_end;
    }
    if pos < span.len() {
        raw.push((pos, span.len(), false));
    }

    let has_outside_narration = raw
        .iter()
        .any(|&(start, end, is_dialogue)| !is_dialogue && has_spoken_word(&span[start..end]));
    if !has_outside_narration {
        return None;
    }

    // Never emit punctuation/whitespace-only narrator slivers (e.g. trailing "." in British English).
    let mut merged: Vec<(usize, usize, bool)> = Vec::new();
    let mut pending_start: Option<usize> = None;
    for (start, end, is_dialogue) in raw {
        if !is_dialogue && !has_spoken_word(&span[start..end]) {
            if let Some(last) = merged.last_mut() {
                last.1 = end;
            } else {
                pending_start.get_or_insert(start);
            }
            continue;
        }
        let actual_start = pending_start.take().unwrap_or(start);
        if let Some(last) = merged.last_mut() {
            if last.2 == is_dialogue && last.1 == actual_start {
                last.1 = end;
                continue;
            }
        }
        merged.push((actual_start, end, is_dialogue));
    }
    if let Some(start) = pending_start {
        merged.push((start, span.len(), false));
    }

    if merged.len() <= 1 {
        return None;
    }
    Some(merged)
}
