use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

use super::adapter::AdapterEvent;
use super::item::{truncate_detail, PermissionOption, PlanEntry, ToolStatus};

#[derive(Default)]
pub(super) struct CodexParseState {
    file_change_paths: HashMap<String, String>,
    streamed_reasoning: HashSet<String>,
}

pub(super) enum CodexNotificationAction {
    Ignore,
    Event(AdapterEvent),
    TurnCompleted {
        status: String,
        error_message: Option<String>,
    },
}

pub(super) enum CodexRequestAction {
    RespondOk {
        id: Value,
        result: Value,
    },
    RespondErr {
        id: Value,
        code: i64,
        message: &'static str,
    },
    Permission {
        rpc_id: Value,
        title: String,
        options: Vec<PermissionOption>,
    },
}

pub(super) fn map_notification(
    state: &mut CodexParseState,
    method: &str,
    params: &Value,
) -> CodexNotificationAction {
    match method {
        "item/agentMessage/delta" => map_agent_delta(params),
        "item/reasoning/summaryTextDelta" | "item/reasoning/textDelta" => {
            map_reasoning_delta(state, params)
        }
        "item/started" => map_item_started(state, params),
        "item/completed" => map_item_completed(state, params),
        "turn/plan/updated" => map_plan_updated(params),
        "turn/completed" => map_turn_completed(params),
        "error" => map_error_notification(params),
        _ => CodexNotificationAction::Ignore,
    }
}

pub(super) fn map_server_request(
    state: &CodexParseState,
    id: Value,
    method: &str,
    params: &Value,
) -> CodexRequestAction {
    match method {
        "item/commandExecution/requestApproval" => CodexRequestAction::Permission {
            rpc_id: id,
            title: command_approval_title(params),
            options: approval_options(),
        },
        "item/fileChange/requestApproval" => CodexRequestAction::Permission {
            rpc_id: id,
            title: file_approval_title(state, params),
            options: approval_options(),
        },
        "item/permissions/requestApproval" => CodexRequestAction::RespondOk {
            id,
            result: json!({ "permissions": {}, "scope": "turn" }),
        },
        "mcpServer/elicitation/request" => CodexRequestAction::RespondOk {
            id,
            result: json!({ "action": "decline", "content": null, "_meta": null }),
        },
        "execCommandApproval" | "applyPatchApproval" => CodexRequestAction::RespondOk {
            id,
            result: json!({ "decision": "abort" }),
        },
        _ => CodexRequestAction::RespondErr {
            id,
            code: -32601,
            message: "method not supported",
        },
    }
}

fn approval_options() -> Vec<PermissionOption> {
    let opt = |id: &str, name: &str, kind: &str| PermissionOption {
        id: id.into(),
        name: name.into(),
        kind: kind.into(),
    };
    vec![
        opt("accept", "Allow", "allow_once"),
        opt("acceptForSession", "Allow for session", "allow_always"),
        opt("decline", "Deny", "reject_once"),
    ]
}

fn command_approval_title(params: &Value) -> String {
    if let Some(cmd) = non_empty_str(params.get("command")) {
        return format!("Run: {cmd}");
    }
    non_empty_str(params.get("reason"))
        .unwrap_or("Run command")
        .to_owned()
}

fn file_approval_title(state: &CodexParseState, params: &Value) -> String {
    if let Some(id) = params.get("itemId").and_then(Value::as_str) {
        if let Some(paths) = state.file_change_paths.get(id).filter(|s| !s.is_empty()) {
            return format!("Edit: {paths}");
        }
    }
    non_empty_str(params.get("reason"))
        .unwrap_or("Edit files")
        .to_owned()
}

fn map_agent_delta(params: &Value) -> CodexNotificationAction {
    let (Some(key), Some(delta)) = (
        params.get("itemId").and_then(Value::as_str),
        params.get("delta").and_then(Value::as_str),
    ) else {
        return CodexNotificationAction::Ignore;
    };
    CodexNotificationAction::Event(AdapterEvent::KeyedAgentChunk {
        key: key.to_owned(),
        text: delta.to_owned(),
    })
}

fn map_reasoning_delta(state: &mut CodexParseState, params: &Value) -> CodexNotificationAction {
    if let Some(id) = params.get("itemId").and_then(Value::as_str) {
        state.streamed_reasoning.insert(id.to_owned());
    }
    let Some(delta) = non_empty_str(params.get("delta")) else {
        return CodexNotificationAction::Ignore;
    };
    CodexNotificationAction::Event(AdapterEvent::ThoughtChunk {
        text: delta.to_owned(),
    })
}

fn item_and_id(params: &Value) -> Option<(&Value, &str)> {
    let item = params.get("item")?;
    Some((item, non_empty_str(item.get("id"))?))
}

fn map_item_started(state: &mut CodexParseState, params: &Value) -> CodexNotificationAction {
    let Some((item, id)) = item_and_id(params) else {
        return CodexNotificationAction::Ignore;
    };
    let status = item_status(item);
    let ev = match field_or(item, "type", "") {
        "commandExecution" => {
            let cmd = field_or(item, "command", "");
            tool_call(id, format!("Run: {cmd}"), "execute", status, None)
        }
        "fileChange" => {
            let paths = collect_change_field(item, "path", ", ").unwrap_or_default();
            state.file_change_paths.insert(id.to_owned(), paths.clone());
            let title = prefixed("Edit", &paths, "Edit files");
            tool_call(id, title, "edit", status, collect_change_diffs(item))
        }
        "mcpToolCall" => {
            let srv = field_or(item, "server", "mcp");
            let tool = field_or(item, "tool", "tool");
            tool_call(id, format!("{srv}.{tool}"), "mcp", status, None)
        }
        "webSearch" => {
            let title = prefixed("Search", field_or(item, "query", ""), "Web search");
            tool_call(id, title, "search", ToolStatus::InProgress, None)
        }
        _ => return CodexNotificationAction::Ignore,
    };
    CodexNotificationAction::Event(ev)
}

fn map_item_completed(state: &mut CodexParseState, params: &Value) -> CodexNotificationAction {
    let Some((item, id)) = item_and_id(params) else {
        return CodexNotificationAction::Ignore;
    };
    let status = item_status(item);
    let ev = match field_or(item, "type", "") {
        "agentMessage" => AdapterEvent::KeyedAgentFinal {
            key: id.to_owned(),
            text: field_or(item, "text", "").to_owned(),
        },
        "reasoning" if !state.streamed_reasoning.remove(id) => {
            let text = extract_reasoning_text(item);
            if text.is_empty() {
                return CodexNotificationAction::Ignore;
            }
            AdapterEvent::ThoughtChunk { text }
        }
        "commandExecution" => tool_update(
            id,
            status,
            non_empty_str(item.get("aggregatedOutput")).map(truncate_detail),
        ),
        "fileChange" => tool_update(id, status, collect_change_diffs(item)),
        "mcpToolCall" => tool_update(id, status, None),
        "webSearch" => tool_update(id, ToolStatus::Completed, None),
        _ => return CodexNotificationAction::Ignore,
    };
    CodexNotificationAction::Event(ev)
}

fn map_plan_updated(params: &Value) -> CodexNotificationAction {
    let Some(arr) = params.get("plan").and_then(Value::as_array) else {
        return CodexNotificationAction::Ignore;
    };
    let entries = arr
        .iter()
        .filter_map(|e| {
            let step = e.get("step").and_then(Value::as_str)?;
            let status = match field_or(e, "status", "pending") {
                "inProgress" => "in_progress",
                s => s,
            };
            Some(PlanEntry {
                content: step.to_owned(),
                status: status.to_owned(),
            })
        })
        .collect();
    CodexNotificationAction::Event(AdapterEvent::Plan { entries })
}

fn map_turn_completed(params: &Value) -> CodexNotificationAction {
    let turn = params.get("turn");
    let status = turn.map_or("completed", |t| field_or(t, "status", "completed"));
    let error_message = turn
        .and_then(|t| t.pointer("/error/message"))
        .and_then(Value::as_str)
        .map(str::to_owned);
    CodexNotificationAction::TurnCompleted {
        status: status.to_owned(),
        error_message,
    }
}

fn map_error_notification(params: &Value) -> CodexNotificationAction {
    if params.get("willRetry").and_then(Value::as_bool) == Some(true) {
        return CodexNotificationAction::Ignore;
    }
    params
        .pointer("/error/message")
        .and_then(Value::as_str)
        .map_or(CodexNotificationAction::Ignore, |m| {
            CodexNotificationAction::Event(AdapterEvent::Error { message: m.into() })
        })
}

fn tool_call(
    id: &str,
    title: String,
    tool_kind: &str,
    status: ToolStatus,
    detail: Option<String>,
) -> AdapterEvent {
    AdapterEvent::ToolCall {
        tool_id: id.to_owned(),
        title,
        tool_kind: tool_kind.to_owned(),
        status,
        detail,
    }
}

fn tool_update(id: &str, status: ToolStatus, detail: Option<String>) -> AdapterEvent {
    AdapterEvent::ToolUpdate {
        tool_id: id.to_owned(),
        status: Some(status),
        detail,
        title: None,
    }
}

fn collect_change_diffs(item: &Value) -> Option<String> {
    collect_change_field(item, "diff", "\n").map(|s| truncate_detail(&s))
}

fn collect_change_field(item: &Value, key: &str, sep: &str) -> Option<String> {
    let arr = item.get("changes")?.as_array()?;
    let vals: Vec<_> = arr
        .iter()
        .filter_map(|c| non_empty_str(c.get(key)))
        .collect();
    (!vals.is_empty()).then(|| vals.join(sep))
}

fn extract_reasoning_text(item: &Value) -> String {
    for key in ["summary", "content"] {
        if let Some(arr) = item.get(key).and_then(Value::as_array) {
            let s: Vec<_> = arr.iter().filter_map(Value::as_str).collect();
            if !s.is_empty() {
                return s.join("\n");
            }
        }
    }
    String::new()
}

fn prefixed(verb: &str, val: &str, fallback: &str) -> String {
    if val.is_empty() {
        fallback.into()
    } else {
        format!("{verb}: {val}")
    }
}

fn item_status(item: &Value) -> ToolStatus {
    match field_or(item, "status", "") {
        "completed" => ToolStatus::Completed,
        "failed" | "declined" => ToolStatus::Failed,
        "inProgress" => ToolStatus::InProgress,
        _ => ToolStatus::Pending,
    }
}

fn field_or<'a>(val: &'a Value, key: &str, default: &'a str) -> &'a str {
    val.get(key).and_then(Value::as_str).unwrap_or(default)
}

fn non_empty_str(val: Option<&Value>) -> Option<&str> {
    val.and_then(Value::as_str).filter(|s| !s.is_empty())
}
