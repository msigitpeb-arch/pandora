use std::collections::BTreeMap;

use pandora_proto::{ErrorCode, Response};
use serde::Serialize;
use tokio::task::JoinHandle;

use crate::agents::detect::{unverified_reason, Detection};
use crate::agents::{detect, AgentSpec, Registry};
use crate::rpc_agent::{err_resp, read_structured_ack};
use crate::session::adapter::ModelOption;
use crate::session::models_cache::{
    build_agent_chat_info, read_models_cache, AgentChatInfo, ModelsCache,
};
use crate::store::Store;

#[derive(Serialize)]
pub(crate) struct AgentListItem {
    id: String,
    name: String,
    verified: bool,
    unverified_reason: Option<String>,
    docs_url: String,
    installed: bool,
    version: Option<String>,
    matches: bool,
    structured: bool,
    models_flag: bool,
    effort_values: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    models: Vec<ModelOption>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    model_efforts: BTreeMap<String, Vec<ModelOption>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    cached_effort_values: Vec<ModelOption>,
    chat: Option<AgentChatInfo>,
}

pub(crate) async fn handle_list(registry: &Registry, store: &Store, req_id: u64) -> Response {
    let handles: Vec<_> = registry
        .list()
        .into_iter()
        .cloned()
        .map(|spec| {
            let ack = read_structured_ack(store, &spec.id);
            let cache = read_models_cache(store, &spec.id);
            spawn_detect(spec, ack, cache)
        })
        .collect();
    let mut items = Vec::with_capacity(handles.len());
    for handle in handles {
        match handle.await {
            Ok(item) => items.push(item),
            Err(err) => return err_resp(req_id, ErrorCode::Internal, err.to_string()),
        }
    }
    match serde_json::to_value(items) {
        Ok(val) => Response::ok(req_id, val),
        Err(err) => err_resp(req_id, ErrorCode::Internal, err.to_string()),
    }
}

fn spawn_detect(
    spec: AgentSpec,
    ack: bool,
    cache: Option<ModelsCache>,
) -> JoinHandle<AgentListItem> {
    tokio::task::spawn_blocking(move || {
        let det = detect(&spec);
        build_agent_list_item(spec, det, ack, cache.as_ref())
    })
}

pub(crate) fn build_agent_list_item(
    spec: AgentSpec,
    det: Detection,
    ack: bool,
    cache: Option<&ModelsCache>,
) -> AgentListItem {
    let verified = spec.verified && (!det.installed || det.matches);
    let reason = unverified_reason(&spec, &det);
    let structured = spec.structured.is_some();
    let models_flag = spec.model.is_some();
    let effort_values = spec
        .effort
        .as_ref()
        .map(|e| e.values.clone())
        .unwrap_or_default();
    let chat = build_agent_chat_info(&spec, ack, cache);
    let cached = cache.filter(|c| !c.models.is_empty());
    let models = cached.map(|c| c.models.clone()).unwrap_or_default();
    let model_efforts = cached.map(|c| c.model_efforts.clone()).unwrap_or_default();
    let cached_effort_values = cached.map(|c| c.effort_values.clone()).unwrap_or_default();
    AgentListItem {
        id: spec.id,
        name: spec.name,
        verified,
        unverified_reason: reason,
        docs_url: spec.docs_url,
        installed: det.installed,
        version: det.version,
        matches: det.matches,
        structured,
        models_flag,
        effort_values,
        models,
        model_efforts,
        cached_effort_values,
        chat,
    }
}

#[cfg(test)]
#[path = "rpc_agent_list_tests.rs"]
mod tests;
