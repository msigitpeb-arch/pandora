use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const MAX_SUMMARY_CHARS: usize = 200;
pub const MAX_RESULT_CHARS: usize = 2000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatMessage {
    pub id: String,
    pub ts: Option<String>,
    #[serde(flatten)]
    pub kind: ChatKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ChatKind {
    User {
        text: String,
    },
    Agent {
        text: String,
    },
    ToolCall {
        tool_id: String,
        name: String,
        summary: String,
    },
    ToolResult {
        tool_id: String,
        text: String,
        is_error: bool,
    },
    Permission {
        tool_id: String,
        denied: bool,
    },
}

pub fn truncate_chars(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_owned();
    }
    text.chars().take(max_chars).collect()
}

pub fn summarize_tool_input(name: &str, input: Option<&Value>) -> String {
    let Some(val) = input else {
        return String::new();
    };
    let extracted = match name {
        "Bash" => val.get("command").and_then(|v| v.as_str()),
        "Read" | "Edit" | "Write" => val.get("file_path").and_then(|v| v.as_str()),
        _ => None,
    };
    let raw = match extracted {
        Some(s) => s.to_owned(),
        None => serde_json::to_string(val).unwrap_or_default(),
    };
    truncate_chars(&raw, MAX_SUMMARY_CHARS)
}

pub fn is_permission_denial(text: &str) -> bool {
    text.contains("doesn't want to proceed") || text.contains("was rejected")
}
