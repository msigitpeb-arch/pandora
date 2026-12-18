use serde::{Deserialize, Serialize};

use super::acp::AcpAdapter;
use super::attachments::SendAttachment;
use super::claude::ClaudeStreamAdapter;
use super::codex::CodexAdapter;
use super::item::{PermissionOption, PlanEntry, ToolStatus};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModelOption {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unavailable: Option<String>,
}

impl ModelOption {
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            unavailable: None,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionCapabilities {
    pub models: Vec<ModelOption>,
    pub current_model: Option<String>,
    pub effort_values: Vec<ModelOption>,
    pub current_effort: Option<String>,
    pub supports_dynamic_model: bool,
    pub supports_dynamic_effort: bool,
}

#[derive(Debug, Clone)]
pub struct StartInfo {
    pub agent_session_id: Option<String>,
    pub capabilities: SessionCapabilities,
}

#[derive(Debug, Clone)]
pub enum AdapterEvent {
    AgentChunk {
        text: String,
    },
    KeyedAgentChunk {
        key: String,
        text: String,
    },
    KeyedAgentFinal {
        key: String,
        text: String,
    },
    ThoughtChunk {
        text: String,
    },
    UserChunk {
        text: String,
    },
    ToolCall {
        tool_id: String,
        title: String,
        tool_kind: String,
        status: ToolStatus,
        detail: Option<String>,
    },
    ToolUpdate {
        tool_id: String,
        status: Option<ToolStatus>,
        detail: Option<String>,
        title: Option<String>,
    },
    Plan {
        entries: Vec<PlanEntry>,
    },
    PermissionRequest {
        request_id: String,
        title: String,
        options: Vec<PermissionOption>,
    },
    TurnEnd {
        stop_reason: String,
        duration_ms: u64,
    },
    Error {
        message: String,
    },
    Exited {
        code: Option<i32>,
    },
    InitModel {
        model: String,
    },
}

#[derive(Clone)]
pub enum ProtocolAdapter {
    Acp(AcpAdapter),
    ClaudeStream(ClaudeStreamAdapter),
    CodexAppServer(CodexAdapter),
}

impl ProtocolAdapter {
    pub async fn prompt(&self, text: &str) -> Result<String, CoreError> {
        self.prompt_with_attachments(text, &[]).await
    }

    pub async fn prompt_with_attachments(
        &self,
        text: &str,
        attachments: &[SendAttachment],
    ) -> Result<String, CoreError> {
        match self {
            Self::Acp(acp) => acp.prompt_with_attachments(text, attachments).await,
            Self::ClaudeStream(claude) => claude.prompt_with_attachments(text, attachments).await,
            Self::CodexAppServer(codex) => codex.prompt_with_attachments(text, attachments).await,
        }
    }

    pub async fn cancel(&self) -> Result<(), CoreError> {
        match self {
            Self::Acp(acp) => acp.cancel().await,
            Self::ClaudeStream(claude) => claude.cancel().await,
            Self::CodexAppServer(codex) => codex.cancel().await,
        }
    }

    pub async fn reply_permission(
        &self,
        request_id: &str,
        option_id: Option<&str>,
    ) -> Result<(), CoreError> {
        match self {
            Self::Acp(acp) => acp.reply_permission(request_id, option_id).await,
            Self::ClaudeStream(claude) => claude.reply_permission(request_id, option_id).await,
            Self::CodexAppServer(codex) => codex.reply_permission(request_id, option_id).await,
        }
    }

    pub async fn set_model(
        &self,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<SessionCapabilities, CoreError> {
        match self {
            Self::Acp(acp) => acp.set_model(model, effort).await,
            Self::ClaudeStream(claude) => claude.set_model(model, effort).await,
            Self::CodexAppServer(codex) => codex.set_model(model, effort).await,
        }
    }
}
