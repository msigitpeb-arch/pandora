use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::adapter::{ModelOption, SessionCapabilities};
use crate::agents::spec::Protocol;
use crate::agents::AgentSpec;
use crate::store::Store;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub(crate) struct ModelsCache {
    pub models: Vec<ModelOption>,
    pub effort_values: Vec<ModelOption>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub model_efforts: BTreeMap<String, Vec<ModelOption>>,
}

#[derive(Serialize)]
pub(crate) struct AgentChatInfo {
    pub protocol: Protocol,
    pub models: Vec<ModelOption>,
    pub effort_values: Vec<ModelOption>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub model_efforts: BTreeMap<String, Vec<ModelOption>>,
    pub ack_required: bool,
    pub ack: bool,
}

pub(crate) fn save_models_cache(store: &Store, agent_id: &str, caps: &SessionCapabilities) {
    if caps.models.is_empty() && caps.effort_values.is_empty() {
        return;
    }
    let cache = ModelsCache {
        models: caps.models.clone(),
        effort_values: caps.effort_values.clone(),
        model_efforts: BTreeMap::new(),
    };
    if let Ok(val) = serde_json::to_value(cache) {
        let _ = store.set_setting(&format!("agent.{agent_id}.models_cache"), &val);
    }
}

/// The CLI's own model list (from models_sync) beats the agent spec's static aliases,
/// except when a live ACP session already reported its own non-empty model list.
pub(crate) fn apply_probed_models(
    store: &Store,
    agent_id: &str,
    protocol: Option<Protocol>,
    caps: &mut SessionCapabilities,
) {
    let skip_overwrite = protocol == Some(Protocol::Acp) && !caps.models.is_empty();
    let probed = store
        .get_setting(&format!("agent.{agent_id}.models_meta"))
        .ok()
        .flatten()
        .is_some();
    match read_models_cache(store, agent_id).filter(|c| probed && !c.models.is_empty()) {
        Some(cache) if !skip_overwrite => caps.models = cache.models,
        Some(_) => {}
        None => save_models_cache(store, agent_id, caps),
    }
}

pub(crate) fn read_update_hint(store: &Store, agent_id: &str) -> Option<String> {
    store
        .get_setting(&format!("agent.{agent_id}.update_hint"))
        .ok()??
        .as_str()
        .map(str::to_owned)
}

pub(crate) fn read_models_cache(store: &Store, agent_id: &str) -> Option<ModelsCache> {
    let val = store
        .get_setting(&format!("agent.{agent_id}.models_cache"))
        .ok()??;
    serde_json::from_value(val).ok()
}

pub(crate) fn available_model_count(models: &[ModelOption]) -> usize {
    models.iter().filter(|m| m.unavailable.is_none()).count()
}

pub(crate) fn build_agent_chat_info(
    spec: &AgentSpec,
    ack: bool,
    cache: Option<&ModelsCache>,
) -> Option<AgentChatInfo> {
    let s = spec.structured.as_ref()?;
    let models = if let Some(cached) = cache.filter(|c| !c.models.is_empty()) {
        cached.models.clone()
    } else {
        s.models
            .iter()
            .map(|m| ModelOption::new(m.id.clone(), m.name.clone()))
            .collect()
    };
    let effort_values = resolve_effort_values(spec, cache);
    let model_efforts = cache.map(|c| c.model_efforts.clone()).unwrap_or_default();
    Some(AgentChatInfo {
        protocol: s.protocol,
        models,
        effort_values,
        model_efforts,
        ack_required: matches!(
            s.protocol,
            Protocol::ClaudeStream | Protocol::CodexAppServer
        ),
        ack,
    })
}

fn resolve_effort_values(spec: &AgentSpec, cache: Option<&ModelsCache>) -> Vec<ModelOption> {
    if let Some(cached) = cache.filter(|c| !c.effort_values.is_empty()) {
        return cached.effort_values.clone();
    }
    spec.effort
        .as_ref()
        .map(|e| {
            e.values
                .iter()
                .map(|v| ModelOption::new(v.clone(), capitalize_first(v)))
                .collect()
        })
        .unwrap_or_default()
}

fn capitalize_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::spec::{ChatMode, StatusSpec, StructuredModelSpec, StructuredSpec};

    fn sample_spec(static_models: Vec<StructuredModelSpec>) -> AgentSpec {
        AgentSpec {
            id: "agy".into(),
            name: "Antigravity".into(),
            binary: "agy".into(),
            version_args: vec![],
            version_pattern: String::new(),
            default_args: vec![],
            verified: true,
            docs_url: String::new(),
            notes: String::new(),
            model: None,
            effort: None,
            bypass: None,
            resume: None,
            skills: None,
            structured: Some(StructuredSpec {
                protocol: Protocol::Acp,
                args: vec!["acp".into()],
                models: static_models,
            }),
            chat: ChatMode::Terminal,
            status: StatusSpec::default(),
            desktop_apps: vec![],
        }
    }

    #[test]
    fn build_agent_chat_info_prefers_cache_then_static() {
        let spec = sample_spec(vec![StructuredModelSpec {
            id: "gemini-4-hydrogen".into(),
            name: "Gemini 4 Hydrogen".into(),
        }]);

        let without_cache = build_agent_chat_info(&spec, true, None).expect("chat info");
        assert_eq!(without_cache.models.len(), 1);
        assert_eq!(without_cache.models[0].id, "gemini-4-hydrogen");

        let empty_cache = ModelsCache::default();
        let with_empty = build_agent_chat_info(&spec, true, Some(&empty_cache)).expect("chat info");
        assert_eq!(with_empty.models.len(), 1);
        assert_eq!(with_empty.models[0].id, "gemini-4-hydrogen");

        let populated_cache = ModelsCache {
            models: vec![ModelOption::new("cached-model", "Cached Model")],
            effort_values: vec![],
            model_efforts: BTreeMap::new(),
        };
        let with_cache =
            build_agent_chat_info(&spec, true, Some(&populated_cache)).expect("chat info");
        assert_eq!(with_cache.models.len(), 1);
        assert_eq!(with_cache.models[0].id, "cached-model");
    }

    #[test]
    fn old_cache_json_without_unavailable_deserializes() {
        let raw = r#"{
            "models": [{"id": "sonnet", "name": "Sonnet 5"}],
            "effort_values": [{"id": "high", "name": "High"}]
        }"#;
        let cache: ModelsCache = serde_json::from_str(raw).unwrap();
        assert_eq!(cache.models.len(), 1);
        assert_eq!(cache.models[0].id, "sonnet");
        assert_eq!(cache.models[0].unavailable, None);
        assert_eq!(available_model_count(&cache.models), 1);
    }
}
