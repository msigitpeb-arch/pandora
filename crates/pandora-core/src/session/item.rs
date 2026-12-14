use serde::{Deserialize, Serialize};

pub const MAX_TOOL_DETAIL_CHARS: usize = 4000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionState {
    Idle,
    Starting,
    Working,
    Blocked,
    Exited,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolStatus {
    Pending,
    InProgress,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionStatus {
    Pending,
    Allowed,
    Denied,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PermissionOption {
    pub id: String,
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlanEntry {
    pub content: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionItem {
    pub item_id: String,
    pub seq: i64,
    #[serde(flatten)]
    pub kind: ItemKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ItemKind {
    User {
        text: String,
    },
    Agent {
        text: String,
    },
    Thought {
        text: String,
    },
    Tool {
        tool_id: String,
        title: String,
        tool_kind: String,
        status: ToolStatus,
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
    Permission {
        request_id: String,
        title: String,
        options: Vec<PermissionOption>,
        status: PermissionStatus,
        #[serde(skip_serializing_if = "Option::is_none")]
        chosen: Option<String>,
    },
    Plan {
        entries: Vec<PlanEntry>,
    },
    TurnEnd {
        stop_reason: String,
        duration_ms: u64,
    },
    Error {
        message: String,
    },
    Exited {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<i32>,
    },
}

impl ItemKind {
    pub fn kind_name(&self) -> &'static str {
        match self {
            Self::User { .. } => "user",
            Self::Agent { .. } => "agent",
            Self::Thought { .. } => "thought",
            Self::Tool { .. } => "tool",
            Self::Permission { .. } => "permission",
            Self::Plan { .. } => "plan",
            Self::TurnEnd { .. } => "turn_end",
            Self::Error { .. } => "error",
            Self::Exited { .. } => "exited",
        }
    }

    pub fn is_final_for_persist(&self) -> bool {
        match self {
            Self::User { .. } | Self::TurnEnd { .. } | Self::Error { .. } | Self::Exited { .. } => {
                true
            }
            Self::Tool { status, .. } => {
                matches!(status, ToolStatus::Completed | ToolStatus::Failed)
            }
            Self::Permission { status, .. } => *status != PermissionStatus::Pending,
            Self::Agent { .. } | Self::Thought { .. } | Self::Plan { .. } => false,
        }
    }
}

pub fn truncate_detail(s: &str) -> String {
    let mut chars = s.chars();
    let truncated: String = chars.by_ref().take(MAX_TOOL_DETAIL_CHARS).collect();
    if chars.next().is_some() {
        truncated
    } else {
        s.to_owned()
    }
}
