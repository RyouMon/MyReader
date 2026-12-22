use std::time::Duration;

use reqwest::{Client, RequestBuilder, Response};
use serde_json::{json, Value};
use tokio::time::{timeout_at, Instant};

use crate::{
    models::{LlmMessage, LlmProgress, LlmProtocol, LlmProviderProfile, LlmStreamEvent},
    CoreError,
};

const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const IDLE_TIMEOUT: Duration = Duration::from_secs(30);

mod streaming;

fn client_builder() -> reqwest::ClientBuilder {
    super::http::client_builder()
        .connect_timeout(IDLE_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
}

pub(crate) fn client() -> Result<Client, CoreError> {
    client_builder()
        .timeout(IDLE_TIMEOUT)
        .build()
        .map_err(|_| error("CLIENT"))
}

fn authorize(request: RequestBuilder, credential: Option<&str>) -> RequestBuilder {
    match credential.filter(|value| !value.trim().is_empty()) {
        Some(credential) => request.bearer_auth(credential),
        None => request,
    }
}

pub(crate) async fn complete(
    profile: &LlmProviderProfile,
    credential: Option<&str>,
    messages: &[LlmMessage],
    schema: Value,
) -> Result<Value, CoreError> {
    complete_with_output_limit(profile, credential, messages, schema, 4096, None).await
}

pub(crate) async fn complete_with_output_limit(
    profile: &LlmProviderProfile,
    credential: Option<&str>,
    messages: &[LlmMessage],
    schema: Value,
    output_tokens: u32,
    progress: Option<LlmProgress<'_>>,
) -> Result<Value, CoreError> {
    if let Some(progress) = progress {
        progress(LlmStreamEvent::Started);
    }
    let format = json!({"name":"myreader_result", "strict":true, "schema":schema});
    let schema_messages = messages_with_schema(messages, &format["schema"]);
    let output_tokens = output_tokens.min(profile.max_output_tokens.unwrap_or(u32::MAX));
    let (suffix, mut body) = match profile.protocol {
        LlmProtocol::ChatCompletions => (
            "chat/completions",
            json!({
                "model":profile.model, "messages":schema_messages, "stream":true,
                "max_completion_tokens":output_tokens, "response_format":{"type":"json_schema", "json_schema":format}
            }),
        ),
        LlmProtocol::Responses => (
            "responses",
            json!({
                "model":profile.model, "input":schema_messages, "store":false, "stream":true,
                "max_output_tokens":output_tokens, "text":{"format":{
                    "type":"json_schema", "name":"myreader_result", "strict":true, "schema":format["schema"]
                }}
            }),
        ),
    };
    let client = client_builder().build().map_err(|_| error("CLIENT"))?;
    let url = endpoint(profile, suffix);
    let (response, deadline) =
        send_with_schema_fallback(&client, &url, profile.protocol, credential, &mut body).await?;
    if !response.status().is_success() {
        return Err(error(&format!("HTTP_{}", response.status().as_u16())));
    }
    let is_stream = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("text/event-stream"));
    let text = if is_stream {
        streaming::read_text(response, profile.protocol, deadline, progress).await?
    } else {
        // Some compatible services ignore stream=true. They still need to
        // return a complete response within the first-content deadline.
        let value = timeout_at(deadline, read_json(response))
            .await
            .map_err(|_| error("TIMEOUT"))??;
        response_text(profile.protocol, &value)?
    };
    if text.len() > MAX_RESPONSE_BYTES {
        return Err(error("RESPONSE_TOO_LARGE"));
    }
    if !is_stream {
        if let Some(progress) = progress {
            progress(LlmStreamEvent::Text(text.clone()));
        }
    }
    parse_json_response(&text)
}

fn messages_with_schema(messages: &[LlmMessage], schema: &Value) -> Vec<LlmMessage> {
    let instruction = format!("Return only a JSON object matching this JSON schema: {schema}");
    if let Some((first, rest)) = messages.split_first() {
        if first.role == "system" {
            let mut updated = Vec::with_capacity(messages.len());
            updated.push(LlmMessage {
                role: first.role.clone(),
                content: format!("{}\n\n{instruction}", first.content),
            });
            updated.extend(rest.iter().cloned());
            return updated;
        }
    }
    let mut updated = Vec::with_capacity(messages.len() + 1);
    updated.push(LlmMessage {
        role: "system".into(),
        content: instruction,
    });
    updated.extend(messages.iter().cloned());
    updated
}

fn is_schema_fallback_status(status: reqwest::StatusCode) -> bool {
    matches!(
        status,
        reqwest::StatusCode::BAD_REQUEST
            | reqwest::StatusCode::UNPROCESSABLE_ENTITY
            | reqwest::StatusCode::INTERNAL_SERVER_ERROR
    )
}

async fn send_with_schema_fallback(
    client: &Client,
    url: &str,
    protocol: LlmProtocol,
    credential: Option<&str>,
    body: &mut Value,
) -> Result<(Response, Instant), CoreError> {
    let (response, deadline) = send_completion(client, url, credential, body).await?;
    if protocol != LlmProtocol::ChatCompletions || !is_schema_fallback_status(response.status()) {
        return Ok((response, deadline));
    }
    let status = response.status();
    let bytes = timeout_at(deadline, read_bytes(response))
        .await
        .map_err(|_| error("TIMEOUT"))??;
    let failure: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    if !unsupported_schema(&failure) {
        return Err(error(&format!("HTTP_{}", status.as_u16())));
    }
    body["response_format"] = json!({"type":"json_object"});
    let (response, deadline) = send_completion(client, url, credential, body).await?;
    if !is_schema_fallback_status(response.status()) {
        return Ok((response, deadline));
    }
    let status = response.status();
    let bytes = timeout_at(deadline, read_bytes(response))
        .await
        .map_err(|_| error("TIMEOUT"))??;
    let failure: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    if !unsupported_response_format(&failure) {
        return Err(error(&format!("HTTP_{}", status.as_u16())));
    }
    if let Some(obj) = body.as_object_mut() {
        obj.remove("response_format");
    }
    send_completion(client, url, credential, body).await
}

fn strip_json_fence(text: &str) -> &str {
    let mut trimmed = text.trim();
    if let Some(rest) = trimmed.strip_prefix("<think>") {
        if let Some((_, after)) = rest.split_once("</think>") {
            trimmed = after.trim();
        }
    }
    if let Some(rest) = trimmed.strip_prefix("```") {
        let body = rest
            .strip_prefix("json")
            .or_else(|| rest.strip_prefix("JSON"))
            .unwrap_or(rest);
        if let Some(stripped) = body.trim_start_matches(['\r', '\n']).strip_suffix("```") {
            return stripped.trim();
        }
    }
    trimmed
}

fn parse_json_response(text: &str) -> Result<Value, CoreError> {
    let stripped = strip_json_fence(text);
    if let Ok(value) = serde_json::from_str(stripped) {
        return Ok(value);
    }
    let candidate = extract_json_container(stripped).unwrap_or(stripped);
    if candidate != stripped {
        if let Ok(value) = serde_json::from_str(candidate) {
            return Ok(value);
        }
    }
    let repaired = repair_json_strings(candidate);
    serde_json::from_str(&repaired).map_err(|_| error("INVALID_RESPONSE"))
}

fn extract_json_container(text: &str) -> Option<&str> {
    let obj_start = text.find('{');
    let arr_start = text.find('[');
    let (start, close) = match (obj_start, arr_start) {
        (Some(o), Some(a)) if a < o => (a, ']'),
        (Some(o), _) => (o, '}'),
        (None, Some(a)) => (a, ']'),
        (None, None) => return None,
    };
    let end = text.rfind(close)?;
    (end >= start).then_some(&text[start..=end])
}

fn is_valid_json_value_start(rest: &str) -> bool {
    let trimmed = rest.trim_start();
    let Some(first) = trimmed.chars().next() else {
        return false;
    };
    if matches!(first, '"' | '{' | '[' | ']' | '}' | '-' | '0'..='9') {
        return true;
    }
    for keyword in ["true", "false", "null"] {
        if let Some(after) = trimmed.strip_prefix(keyword) {
            if after
                .chars()
                .next()
                .is_none_or(|ch| ch.is_ascii_whitespace() || matches!(ch, ',' | '}' | ']'))
            {
                return true;
            }
        }
    }
    false
}

fn is_string_closing_quote(after_quote: &str, is_key: bool, container: Option<char>) -> bool {
    let trimmed = after_quote.trim_start();
    let Some(next) = trimmed.chars().next() else {
        return !is_key;
    };
    if is_key {
        return next == ':';
    }
    match next {
        '}' => container == Some('{'),
        ']' => container == Some('['),
        ',' => match container {
            Some('{') => trimmed[1..]
                .trim_start()
                .chars()
                .next()
                .is_some_and(|ch| ch == '"' || ch == '}'),
            _ => is_valid_json_value_start(&trimmed[1..]),
        },
        _ => false,
    }
}

fn repair_json_strings(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    let mut stack: Vec<char> = Vec::new();
    let mut prev_structural = '\0';
    let mut in_string = false;
    let mut string_is_key = false;
    let mut escaped = false;
    for (idx, ch) in input.char_indices() {
        if !in_string {
            match ch {
                '"' => {
                    in_string = true;
                    string_is_key =
                        stack.last() == Some(&'{') && matches!(prev_structural, '{' | ',');
                }
                '{' | '[' => {
                    stack.push(ch);
                    prev_structural = ch;
                }
                '}' | ']' => {
                    stack.pop();
                    prev_structural = ch;
                }
                ',' | ':' => {
                    prev_structural = ch;
                }
                _ => {}
            }
            out.push(ch);
            continue;
        }
        if escaped {
            out.push(ch);
            escaped = false;
            continue;
        }
        match ch {
            '\\' => {
                out.push(ch);
                escaped = true;
            }
            '"' => {
                let after = &input[idx + 1..];
                if is_string_closing_quote(after, string_is_key, stack.last().copied()) {
                    in_string = false;
                    prev_structural = '"';
                    out.push('"');
                } else {
                    out.push_str("\\\"");
                }
            }
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            _ => out.push(ch),
        }
    }
    out
}

async fn send_completion(
    client: &Client,
    url: &str,
    credential: Option<&str>,
    body: &Value,
) -> Result<(Response, Instant), CoreError> {
    let deadline = Instant::now() + IDLE_TIMEOUT;
    let response = timeout_at(
        deadline,
        authorize(client.post(url), credential).json(body).send(),
    )
    .await
    .map_err(|_| error("TIMEOUT"))?
    .map_err(map_network_error)?;
    Ok((response, deadline))
}

fn unsupported_reason(message: &str) -> bool {
    [
        "unsupported",
        "not supported",
        "does not support",
        "unavailable",
        "not available",
        "invalid",
        "不支持",
    ]
    .iter()
    .any(|reason| message.contains(reason))
}

fn error_message_lower(response: &Value) -> String {
    response["error"]["message"]
        .as_str()
        .or_else(|| response["message"].as_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}

fn unsupported_schema(response: &Value) -> bool {
    let message = error_message_lower(response);
    (message.contains("response_format") || message.contains("json_schema"))
        && unsupported_reason(&message)
}

fn unsupported_response_format(response: &Value) -> bool {
    let message = error_message_lower(response);
    message.contains("response_format") && unsupported_reason(&message)
}

fn response_text(protocol: LlmProtocol, response: &Value) -> Result<String, CoreError> {
    match protocol {
        LlmProtocol::ChatCompletions => {
            let choice = &response["choices"][0];
            if choice["finish_reason"] == "length" {
                return Err(error("OUTPUT_LIMIT"));
            }
            if choice["finish_reason"] != "stop" {
                return Err(error("INCOMPLETE_RESPONSE"));
            }
            choice["message"]["content"]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| error("INVALID_RESPONSE"))
        }
        LlmProtocol::Responses => {
            if response["incomplete_details"]["reason"] == "max_output_tokens" {
                return Err(error("OUTPUT_LIMIT"));
            }
            if response["status"] != "completed" {
                return Err(error("INCOMPLETE_RESPONSE"));
            }
            let mut result = String::new();
            for item in response["output"]
                .as_array()
                .ok_or_else(|| error("INVALID_RESPONSE"))?
            {
                if item["type"] != "message" {
                    continue;
                }
                for part in item["content"]
                    .as_array()
                    .ok_or_else(|| error("INVALID_RESPONSE"))?
                {
                    if part["type"] == "refusal" {
                        return Err(error("REFUSED"));
                    }
                    if part["type"] == "output_text" {
                        result.push_str(
                            part["text"]
                                .as_str()
                                .ok_or_else(|| error("INVALID_RESPONSE"))?,
                        );
                    }
                }
            }
            if result.is_empty() {
                return Err(error("INVALID_RESPONSE"));
            }
            Ok(result)
        }
    }
}

pub(crate) async fn list_models(
    profile: &LlmProviderProfile,
    credential: Option<&str>,
) -> Result<Vec<String>, CoreError> {
    let response = authorize(client()?.get(endpoint(profile, "models")), credential)
        .send()
        .await
        .map_err(map_network_error)?;
    let response = read_json(response).await?;
    let mut models: Vec<_> = response["data"]
        .as_array()
        .ok_or_else(|| error("INVALID_RESPONSE"))?
        .iter()
        .filter_map(|model| model["id"].as_str().map(str::to_owned))
        .collect();
    models.sort();
    models.dedup();
    Ok(models)
}

pub(crate) async fn probe(
    profile: &LlmProviderProfile,
    credential: Option<&str>,
) -> Result<(), CoreError> {
    let result = complete(profile, credential, &[LlmMessage {role:"user".into(), content:"Return ok=true.".into()}],
        json!({"type":"object","properties":{"ok":{"type":"boolean"}},"required":["ok"],"additionalProperties":false})).await?;
    if result["ok"] != true {
        return Err(error("INVALID_RESPONSE"));
    }
    Ok(())
}

fn endpoint(profile: &LlmProviderProfile, suffix: &str) -> String {
    let base = profile.endpoint.trim_end_matches('/');
    let base = base
        .strip_suffix("/chat/completions")
        .or_else(|| base.strip_suffix("/responses"))
        .unwrap_or(base);
    format!("{base}/{suffix}")
}

pub(crate) async fn read_json(response: Response) -> Result<Value, CoreError> {
    if !response.status().is_success() {
        return Err(error(&format!("HTTP_{}", response.status().as_u16())));
    }
    let bytes = read_bytes(response).await?;
    serde_json::from_slice(&bytes).map_err(|_| error("INVALID_RESPONSE"))
}

async fn read_bytes(mut response: Response) -> Result<Vec<u8>, CoreError> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_RESPONSE_BYTES as u64)
    {
        return Err(error("RESPONSE_TOO_LARGE"));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(map_network_error)? {
        if bytes.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
            return Err(error("RESPONSE_TOO_LARGE"));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn map_network_error(error_value: reqwest::Error) -> CoreError {
    error(if error_value.is_timeout() {
        "TIMEOUT"
    } else {
        "NETWORK"
    })
}

fn error(code: &str) -> CoreError {
    CoreError::Config(format!("LLM_{code}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_complete_text_responses() {
        assert_eq!(
            response_text(
                LlmProtocol::ChatCompletions,
                &json!({"choices":[{"finish_reason":"stop","message":{"content":"{\"ok\":true}"}}]})
            )
            .unwrap(),
            "{\"ok\":true}"
        );
        assert!(response_text(
            LlmProtocol::ChatCompletions,
            &json!({"choices":[{"finish_reason":"length","message":{"content":"{}"}}]})
        )
        .unwrap_err()
        .to_string()
        .contains("LLM_OUTPUT_LIMIT"));
        assert_eq!(response_text(LlmProtocol::Responses, &json!({"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"{}"}]}]})).unwrap(), "{}");
        assert!(response_text(LlmProtocol::Responses, &json!({"status":"completed","output":[{"type":"message","content":[{"type":"refusal","refusal":"no"}]}]})).is_err());
        assert!(response_text(
            LlmProtocol::Responses,
            &json!({"status":"incomplete","output":[]})
        )
        .unwrap_err()
        .to_string()
        .contains("LLM_INCOMPLETE_RESPONSE"));
        assert!(response_text(
            LlmProtocol::Responses,
            &json!({"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"output":[]})
        )
        .unwrap_err().to_string().contains("LLM_OUTPUT_LIMIT"));
    }

    #[test]
    fn repairs_unescaped_quotes_and_prose_wrappers_while_rejecting_truncated_json() {
        let with_interior_quotes = "```json\n{\"characters\":[{\"name\":\"杨威利\",\"nicknames\":[\"杨提督\"],\"description\":\"被称为\"宇宙第一的魔术师\"，曾说\"关键点\": 18岁参军。\",\"sourceUrl\":\"book:0\"}]}\n```";
        let parsed = parse_json_response(with_interior_quotes).unwrap();
        assert_eq!(parsed["characters"][0]["name"], "杨威利");
        assert_eq!(
            parsed["characters"][0]["description"],
            "被称为\"宇宙第一的魔术师\"，曾说\"关键点\": 18岁参军。"
        );

        let wrapped = "Here is the JSON:\n{\"characters\":[{\"name\":\"林岚\",\"description\":\"line1\nline2\"}]}\nDone.";
        let parsed_wrapped = parse_json_response(wrapped).unwrap();
        assert_eq!(parsed_wrapped["characters"][0]["name"], "林岚");
        assert_eq!(
            parsed_wrapped["characters"][0]["description"],
            "line1\nline2"
        );

        let truncated = "{\"characters\":[{\"name\":\"杨威利\"";
        assert!(parse_json_response(truncated)
            .unwrap_err()
            .to_string()
            .contains("LLM_INVALID_RESPONSE"));
    }
}
