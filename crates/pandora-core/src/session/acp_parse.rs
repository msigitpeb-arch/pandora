use serde_json::Value;

use super::adapter::{AdapterEvent, ModelOption, SessionCapabilities};
use super::item::{truncate_detail, PermissionOption, PlanEntry, ToolStatus};

#[derive(Debug, Clone, Default)]
pub(crate) struct AcpConfigIds {
    pub uses_set_model: bool,
    pub model_config_id: Option<String>,
    pub effort_config_id: Option<String>,
}

pub(crate) fn parse_capabilities(val: &Value) -> (SessionCapabilities, AcpConfigIds) {
    let mut caps = SessionCapabilities::default();
    let mut ids = AcpConfigIds::default();
    if let Some(models) = val.get("models") {
        if let Some(arr) = models.get("availableModels").and_then(|v| v.as_array()) {
            caps.models = arr.iter().filter_map(parse_model_option).collect();
            caps.supports_dynamic_model = !caps.models.is_empty();
            ids.uses_set_model = caps.supports_dynamic_model;
        }
        caps.current_model = models
            .get("currentModelId")
            .and_then(|v| v.as_str())
            .map(str::to_owned);
    }
    if let Some(opts) = val.get("configOptions").and_then(|v| v.as_array()) {
        for opt in opts {
            apply_config_option(opt, &mut caps, &mut ids);
        }
    }
    (caps, ids)
}

fn parse_model_option(v: &Value) -> Option<ModelOption> {
    let id = v
        .get("modelId")
        .or_else(|| v.get("id"))
        .and_then(|s| s.as_str())?;
    let name = v.get("name").and_then(|s| s.as_str()).unwrap_or(id);
    Some(ModelOption {
        id: id.to_owned(),
        name: name.to_owned(),
    })
}

fn apply_config_option(opt: &Value, caps: &mut SessionCapabilities, ids: &mut AcpConfigIds) {
    let Some(cat) = opt.get("category").and_then(|v| v.as_str()) else {
        return;
    };
    let Some(cfg_id) = opt.get("id").and_then(|v| v.as_str()) else {
        return;
    };
    let current = opt
        .get("currentValue")
        .and_then(|v| v.as_str())
        .map(str::to_owned);
    let values = opt.get("options").and_then(|v| v.as_array());
    if cat == "model" {
        ids.model_config_id = Some(cfg_id.to_owned());
        caps.supports_dynamic_model = true;
        if caps.current_model.is_none() {
            caps.current_model = current;
        }
        if caps.models.is_empty() {
            if let Some(arr) = values {
                caps.models = arr.iter().filter_map(parse_config_model).collect();
            }
        }
    } else if cat == "thought_level" || cat == "effort" {
        ids.effort_config_id = Some(cfg_id.to_owned());
        caps.supports_dynamic_effort = true;
        caps.current_effort = current;
        if let Some(arr) = values {
            caps.effort_values = arr
                .iter()
                .filter_map(|v| v.get("value").and_then(|s| s.as_str()).map(str::to_owned))
                .collect();
        }
    }
}

fn parse_config_model(v: &Value) -> Option<ModelOption> {
    let id = v.get("value").and_then(|s| s.as_str())?;
    let name = v.get("name").and_then(|s| s.as_str()).unwrap_or(id);
    Some(ModelOption {
        id: id.to_owned(),
        name: name.to_owned(),
    })
}

pub(crate) fn parse_session_update(params: &Value, is_loading: bool) -> Option<AdapterEvent> {
    let update = params.get("update").unwrap_or(params);
    let kind = update.get("sessionUpdate").and_then(|v| v.as_str())?;
    match kind {
        "agent_message_chunk" => {
            extract_chunk_text(update).map(|text| AdapterEvent::AgentChunk { text })
        }
        "agent_thought_chunk" => {
            extract_chunk_text(update).map(|text| AdapterEvent::ThoughtChunk { text })
        }
        "user_message_chunk" if is_loading => {
            extract_chunk_text(update).map(|text| AdapterEvent::UserChunk { text })
        }
        "user_message_chunk" => None,
        "tool_call" => parse_tool_call(update),
        "tool_call_update" => parse_tool_update(update),
        "plan" => parse_plan(update),
        other => {
            tracing::debug!(kind = other, "ignoring unsupported acp session/update");
            None
        }
    }
}

fn extract_chunk_text(update: &Value) -> Option<String> {
    let content = update.get("content")?;
    if let Some(s) = content.as_str() {
        return Some(s.to_owned());
    }
    content
        .get("text")
        .and_then(|v| v.as_str())
        .map(str::to_owned)
}

fn parse_tool_call(update: &Value) -> Option<AdapterEvent> {
    let tool_id = update
        .get("toolCallId")
        .and_then(|v| v.as_str())?
        .to_owned();
    let title = update
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Tool")
        .to_owned();
    let tool_kind = update
        .get("kind")
        .and_then(|v| v.as_str())
        .unwrap_or("other")
        .to_owned();
    let status = update
        .get("status")
        .and_then(|v| v.as_str())
        .map(parse_tool_status)
        .unwrap_or(ToolStatus::Pending);
    let detail = extract_tool_detail(update);
    Some(AdapterEvent::ToolCall {
        tool_id,
        title,
        tool_kind,
        status,
        detail,
    })
}

fn parse_tool_update(update: &Value) -> Option<AdapterEvent> {
    let tool_id = update
        .get("toolCallId")
        .and_then(|v| v.as_str())?
        .to_owned();
    let status = update
        .get("status")
        .and_then(|v| v.as_str())
        .map(parse_tool_status);
    let title = update
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::to_owned);
    let detail = extract_tool_detail(update);
    Some(AdapterEvent::ToolUpdate {
        tool_id,
        status,
        detail,
        title,
    })
}

fn parse_tool_status(s: &str) -> ToolStatus {
    match s {
        "in_progress" => ToolStatus::InProgress,
        "completed" => ToolStatus::Completed,
        "failed" | "error" => ToolStatus::Failed,
        _ => ToolStatus::Pending,
    }
}

fn extract_tool_detail(update: &Value) -> Option<String> {
    let content = update.get("content")?;
    let mut parts = Vec::new();
    if let Some(arr) = content.as_array() {
        for item in arr {
            if let Some(text) = item
                .get("content")
                .and_then(|c| c.get("text"))
                .or_else(|| item.get("text"))
                .and_then(|t| t.as_str())
            {
                parts.push(text);
            }
        }
    } else if let Some(text) = content.as_str() {
        parts.push(text);
    }
    if parts.is_empty() {
        None
    } else {
        Some(truncate_detail(&parts.join("\n")))
    }
}

fn parse_plan(update: &Value) -> Option<AdapterEvent> {
    let arr = update.get("entries").and_then(|v| v.as_array())?;
    let entries = arr
        .iter()
        .filter_map(|e| {
            let content = e.get("content").and_then(|v| v.as_str())?.to_owned();
            let status = e
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("pending")
                .to_owned();
            Some(PlanEntry { content, status })
        })
        .collect();
    Some(AdapterEvent::Plan { entries })
}

pub(crate) fn parse_permission_request(params: &Value) -> (String, Vec<PermissionOption>) {
    let title = params
        .get("toolCall")
        .and_then(|t| t.get("title"))
        .or_else(|| params.get("title"))
        .and_then(|v| v.as_str())
        .unwrap_or("Permission requested")
        .to_owned();
    let options = params
        .get("options")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|o| {
                    let id = o
                        .get("optionId")
                        .or_else(|| o.get("id"))
                        .and_then(|v| v.as_str())?
                        .to_owned();
                    let name = o
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&id)
                        .to_owned();
                    let kind = o
                        .get("kind")
                        .and_then(|v| v.as_str())
                        .unwrap_or("allow_once")
                        .to_owned();
                    Some(PermissionOption { id, name, kind })
                })
                .collect()
        })
        .unwrap_or_default();
    (title, options)
}
