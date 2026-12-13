use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde_json::Value;

use super::message::{
    is_permission_denial, summarize_tool_input, truncate_chars, ChatKind, ChatMessage,
    MAX_RESULT_CHARS,
};

pub fn cwd_slug(cwd: &Path) -> String {
    cwd.to_string_lossy()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

pub fn transcript_dir(home: &Path, cwd: &Path) -> PathBuf {
    home.join(".claude").join("projects").join(cwd_slug(cwd))
}

pub fn find_transcript(
    home: &Path,
    cwd: &Path,
    session_id: Option<&str>,
    started_after: SystemTime,
) -> Option<PathBuf> {
    let dir = transcript_dir(home, cwd);
    if let Some(sid) = session_id.filter(|s| !s.is_empty()) {
        return find_by_session(&dir, sid);
    }
    find_latest_since(&dir, started_after)
}

fn find_by_session(dir: &Path, session_id: &str) -> Option<PathBuf> {
    if !is_safe_session_id(session_id) {
        return None;
    }
    let candidate = dir.join(format!("{session_id}.jsonl"));
    if is_safe_jsonl_in_dir(dir, &candidate) {
        Some(candidate)
    } else {
        None
    }
}

fn find_latest_since(dir: &Path, started_after: SystemTime) -> Option<PathBuf> {
    let entries = std::fs::read_dir(dir).ok()?;
    let mut best: Option<(SystemTime, PathBuf)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if !is_safe_jsonl_in_dir(dir, &path) {
            continue;
        }
        let Ok(mtime) = entry.metadata().and_then(|m| m.modified()) else {
            continue;
        };
        if mtime >= started_after && best.as_ref().is_none_or(|(t, _)| mtime > *t) {
            best = Some((mtime, path));
        }
    }
    best.map(|(_, p)| p)
}

fn is_safe_session_id(session_id: &str) -> bool {
    !session_id.is_empty()
        && !session_id.contains('/')
        && !session_id.contains('\\')
        && !session_id.contains("..")
        && !session_id.contains('\0')
}

pub(crate) fn is_safe_jsonl_in_dir(dir: &Path, path: &Path) -> bool {
    if path.parent() != Some(dir) {
        return false;
    }
    if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
        return false;
    }
    std::fs::symlink_metadata(path)
        .map(|m| m.file_type().is_file())
        .unwrap_or(false)
}

pub fn parse_line(line: &str) -> Vec<ChatMessage> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
        return Vec::new();
    };
    if val.get("isSidechain").and_then(|v| v.as_bool()) == Some(true) {
        return Vec::new();
    }
    let entry_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
    if entry_type != "user" && entry_type != "assistant" {
        return Vec::new();
    }
    let uuid = val.get("uuid").and_then(|v| v.as_str()).unwrap_or("");
    let ts = val
        .get("timestamp")
        .and_then(|v| v.as_str())
        .map(ToOwned::to_owned);
    let Some(content) = val.get("message").and_then(|m| m.get("content")) else {
        return Vec::new();
    };
    parse_content(entry_type, uuid, ts.as_deref(), content)
}

fn parse_content(
    entry_type: &str,
    uuid: &str,
    ts: Option<&str>,
    content: &Value,
) -> Vec<ChatMessage> {
    match content {
        Value::String(text) => {
            let kind = match entry_type {
                "user" => ChatKind::User { text: text.clone() },
                "assistant" => ChatKind::Agent { text: text.clone() },
                _ => return Vec::new(),
            };
            vec![ChatMessage {
                id: format!("{uuid}#0"),
                ts: ts.map(ToOwned::to_owned),
                kind,
            }]
        }
        Value::Array(blocks) => blocks
            .iter()
            .enumerate()
            .filter_map(|(idx, block)| parse_block(entry_type, uuid, idx, ts, block))
            .collect(),
        _ => Vec::new(),
    }
}

fn parse_block(
    entry_type: &str,
    uuid: &str,
    idx: usize,
    ts: Option<&str>,
    block: &Value,
) -> Option<ChatMessage> {
    let block_type = block.get("type").and_then(|v| v.as_str())?;
    let kind = match block_type {
        "text" => parse_text_block(entry_type, block)?,
        "tool_use" => parse_tool_use_block(block),
        "tool_result" => parse_tool_result_block(block),
        _ => return None,
    };
    Some(ChatMessage {
        id: format!("{uuid}#{idx}"),
        ts: ts.map(ToOwned::to_owned),
        kind,
    })
}

fn parse_text_block(entry_type: &str, block: &Value) -> Option<ChatKind> {
    let text = block.get("text").and_then(|v| v.as_str())?.to_owned();
    match entry_type {
        "user" => Some(ChatKind::User { text }),
        "assistant" => Some(ChatKind::Agent { text }),
        _ => None,
    }
}

fn parse_tool_use_block(block: &Value) -> ChatKind {
    let tool_id = block
        .get("id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_owned();
    let name = block
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_owned();
    let summary = summarize_tool_input(&name, block.get("input"));
    ChatKind::ToolCall {
        tool_id,
        name,
        summary,
    }
}

fn parse_tool_result_block(block: &Value) -> ChatKind {
    let tool_id = block
        .get("tool_use_id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_owned();
    let is_error = block
        .get("is_error")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let raw = extract_tool_result_text(block.get("content"));
    if is_error && is_permission_denial(&raw) {
        return ChatKind::Permission {
            tool_id,
            denied: true,
        };
    }
    ChatKind::ToolResult {
        tool_id,
        text: truncate_chars(&raw, MAX_RESULT_CHARS),
        is_error,
    }
}

fn extract_tool_result_text(content: Option<&Value>) -> String {
    let Some(val) = content else {
        return String::new();
    };
    match val {
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .filter(|item| item.get("type").and_then(|v| v.as_str()) == Some("text"))
            .filter_map(|item| item.get("text").and_then(|v| v.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}
