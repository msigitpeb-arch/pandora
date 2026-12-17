use serde_json::{json, Value};

use super::adapter::AdapterEvent;
use super::item::{truncate_detail, PermissionOption, ToolStatus};

const MAX_TITLE_CHARS: usize = 120;

#[derive(Default)]
pub(super) struct StreamParseState {
    pub current_msg_id: Option<String>,
}

pub(super) enum ClaudeAction {
    Ignore,
    Events(Vec<AdapterEvent>),
    Init {
        model: Option<String>,
        slash_commands: Vec<String>,
    },
    PermissionRequest {
        request_id: String,
        title: String,
        input: Value,
        options: Vec<PermissionOption>,
    },
    UnsupportedControl {
        request_id: String,
    },
    ControlResponse {
        request_id: String,
        ok: bool,
        error: Option<String>,
    },
    TurnResult {
        stop_reason: String,
        error_message: Option<String>,
    },
}

pub(super) fn parse_stdout_line(state: &mut StreamParseState, line: &str) -> ClaudeAction {
    let Ok(val) = serde_json::from_str::<Value>(line) else {
        tracing::debug!("ignoring non-json claude stdout line");
        return ClaudeAction::Ignore;
    };
    let Some(kind) = val.get("type").and_then(Value::as_str) else {
        return ClaudeAction::Ignore;
    };
    match kind {
        "system" => parse_system(&val),
        "stream_event" => parse_stream_event(state, &val),
        "assistant" => parse_assistant(&val),
        "user" => parse_user(&val),
        "control_request" => parse_control_request(&val),
        "control_response" => parse_control_response(&val),
        "rate_limit_event" => ClaudeAction::Ignore,
        "result" => parse_result(&val),
        _ => ClaudeAction::Ignore,
    }
}

fn parse_system(val: &Value) -> ClaudeAction {
    let subtype = val.get("subtype").and_then(Value::as_str).unwrap_or("");
    if subtype != "init" {
        tracing::debug!(subtype, "ignoring claude system event");
        return ClaudeAction::Ignore;
    }
    let model = val
        .get("model")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let slash_commands = val
        .get("slash_commands")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    ClaudeAction::Init {
        model,
        slash_commands,
    }
}

fn parse_stream_event(state: &mut StreamParseState, val: &Value) -> ClaudeAction {
    let Some(event) = val.get("event") else {
        return ClaudeAction::Ignore;
    };
    let ev_type = event.get("type").and_then(Value::as_str).unwrap_or("");
    match ev_type {
        "message_start" => {
            state.current_msg_id = event
                .pointer("/message/id")
                .and_then(Value::as_str)
                .map(str::to_owned);
            ClaudeAction::Ignore
        }
        "message_stop" => {
            state.current_msg_id = None;
            ClaudeAction::Ignore
        }
        "content_block_delta" => parse_block_delta(state, event),
        _ => ClaudeAction::Ignore,
    }
}

fn parse_block_delta(state: &StreamParseState, event: &Value) -> ClaudeAction {
    let Some(delta) = event.get("delta") else {
        return ClaudeAction::Ignore;
    };
    let delta_type = delta.get("type").and_then(Value::as_str).unwrap_or("");
    let index = event.get("index").and_then(Value::as_u64).unwrap_or(0);
    match delta_type {
        "text_delta" => {
            let text = delta.get("text").and_then(Value::as_str).unwrap_or("");
            if text.is_empty() {
                return ClaudeAction::Ignore;
            }
            let ev = match &state.current_msg_id {
                Some(msg_id) => AdapterEvent::KeyedAgentChunk {
                    key: format!("{msg_id}:{index}"),
                    text: text.to_owned(),
                },
                None => AdapterEvent::AgentChunk {
                    text: text.to_owned(),
                },
            };
            ClaudeAction::Events(vec![ev])
        }
        "thinking_delta" => {
            let text = delta.get("thinking").and_then(Value::as_str).unwrap_or("");
            if text.is_empty() {
                return ClaudeAction::Ignore;
            }
            ClaudeAction::Events(vec![AdapterEvent::ThoughtChunk {
                text: text.to_owned(),
            }])
        }
        _ => ClaudeAction::Ignore,
    }
}

fn parse_assistant(val: &Value) -> ClaudeAction {
    // The turn's error result reports it once, as a sign-in note instead of a chat reply.
    if super::claude_auth::assistant_auth_failure(val) {
        return ClaudeAction::Ignore;
    }
    let Some(msg) = val.get("message") else {
        return ClaudeAction::Ignore;
    };
    let msg_id = msg.get("id").and_then(Value::as_str).unwrap_or("assistant");
    let Some(content) = msg.get("content").and_then(Value::as_array) else {
        return ClaudeAction::Ignore;
    };
    let mut events = Vec::new();
    for (idx, block) in content.iter().enumerate() {
        let btype = block.get("type").and_then(Value::as_str).unwrap_or("");
        match btype {
            "text" => {
                let text = block.get("text").and_then(Value::as_str).unwrap_or("");
                events.push(AdapterEvent::KeyedAgentFinal {
                    key: format!("{msg_id}:{idx}"),
                    text: text.to_owned(),
                });
            }
            "tool_use" => {
                let tool_id = block
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned();
                let name = block.get("name").and_then(Value::as_str).unwrap_or("tool");
                let title = summarize_tool_title(name, block.get("input"));
                events.push(AdapterEvent::ToolCall {
                    tool_id,
                    title,
                    tool_kind: name.to_owned(),
                    status: ToolStatus::InProgress,
                    detail: None,
                });
            }
            _ => {}
        }
    }
    if events.is_empty() {
        ClaudeAction::Ignore
    } else {
        ClaudeAction::Events(events)
    }
}

fn parse_user(val: &Value) -> ClaudeAction {
    let Some(content) = val.pointer("/message/content").and_then(Value::as_array) else {
        return ClaudeAction::Ignore;
    };
    let mut events = Vec::new();
    for block in content {
        if block.get("type").and_then(Value::as_str) != Some("tool_result") {
            continue;
        }
        let tool_id = block
            .get("tool_use_id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let is_error = block
            .get("is_error")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let status = if is_error {
            ToolStatus::Failed
        } else {
            ToolStatus::Completed
        };
        let detail = extract_tool_result_text(block.get("content")).map(|s| truncate_detail(&s));
        events.push(AdapterEvent::ToolUpdate {
            tool_id,
            status: Some(status),
            detail,
            title: None,
        });
    }
    if events.is_empty() {
        ClaudeAction::Ignore
    } else {
        ClaudeAction::Events(events)
    }
}

fn parse_control_request(val: &Value) -> ClaudeAction {
    let request_id = val
        .get("request_id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let req = val.get("request");
    let subtype = req
        .and_then(|r| r.get("subtype"))
        .and_then(Value::as_str)
        .unwrap_or("");
    if subtype != "can_use_tool" {
        return ClaudeAction::UnsupportedControl { request_id };
    }
    let tool_name = req
        .and_then(|r| r.get("tool_name"))
        .and_then(Value::as_str)
        .unwrap_or("tool");
    let display = req
        .and_then(|r| r.get("display_name"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or(tool_name);
    let desc = req
        .and_then(|r| r.get("description"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let input = req
        .and_then(|r| r.get("input"))
        .cloned()
        .unwrap_or_else(|| json!({}));
    ClaudeAction::PermissionRequest {
        request_id,
        title: format_perm_title(display, desc),
        input,
        options: default_perm_options(),
    }
}

fn parse_control_response(val: &Value) -> ClaudeAction {
    let Some(resp) = val.get("response") else {
        return ClaudeAction::Ignore;
    };
    let request_id = resp
        .get("request_id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let ok = resp.get("subtype").and_then(Value::as_str) == Some("success");
    let error = resp.get("error").and_then(Value::as_str).map(str::to_owned);
    ClaudeAction::ControlResponse {
        request_id,
        ok,
        error,
    }
}

fn parse_result(val: &Value) -> ClaudeAction {
    let is_error = val
        .get("is_error")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let stop_reason = val
        .get("stop_reason")
        .and_then(Value::as_str)
        .unwrap_or("end_turn")
        .to_owned();
    let error_message = if is_error {
        let msg = val
            .get("result")
            .and_then(Value::as_str)
            .or_else(|| val.get("error").and_then(Value::as_str))
            .unwrap_or("Claude error")
            .to_owned();
        Some(if super::claude_auth::is_auth_failure(&msg) {
            super::claude_auth::CLAUDE_AUTH_NOTE.to_owned()
        } else {
            msg
        })
    } else {
        None
    };
    ClaudeAction::TurnResult {
        stop_reason,
        error_message,
    }
}

fn summarize_tool_title(name: &str, input: Option<&Value>) -> String {
    let main_arg = input.and_then(|obj| {
        ["command", "file_path", "pattern", "url"]
            .into_iter()
            .find_map(|key| {
                obj.get(key)
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
            })
    });
    let raw = match main_arg {
        Some(arg) => format!("{name}: {arg}"),
        None => name.to_owned(),
    };
    raw.chars().take(MAX_TITLE_CHARS).collect()
}

fn extract_tool_result_text(content: Option<&Value>) -> Option<String> {
    let val = content?;
    match val {
        Value::String(s) => Some(s.clone()),
        Value::Array(items) => {
            let parts: Vec<&str> = items
                .iter()
                .filter_map(|it| it.get("text").and_then(Value::as_str))
                .collect();
            if parts.is_empty() {
                None
            } else {
                Some(parts.join("\n"))
            }
        }
        _ => None,
    }
}

fn format_perm_title(display: &str, desc: &str) -> String {
    if desc.trim().is_empty() {
        display.to_owned()
    } else {
        format!("{display}: {desc}")
    }
}

fn default_perm_options() -> Vec<PermissionOption> {
    vec![
        PermissionOption {
            id: "allow".into(),
            name: "Allow".into(),
            kind: "allow_once".into(),
        },
        PermissionOption {
            id: "deny".into(),
            name: "Deny".into(),
            kind: "reject_once".into(),
        },
    ]
}
