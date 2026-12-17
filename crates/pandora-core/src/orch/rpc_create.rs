use std::sync::Arc;

use pandora_proto::{Request, Response};
use serde::Deserialize;
use serde_json::json;

use super::rpc::{
    map_core_error, parse_params, start_orchestrator_from_state, to_json_resp, StartOrchOptions,
};
use crate::events::topics;
use crate::project::{CreateOrchOptions, ProjectService};
use crate::server::CoreState;
use crate::store::orchestrator::{Orchestrator, NO_AGENT};
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct CreateOrchParams {
    project_id: i64,
    #[serde(default)]
    parent_id: Option<i64>,
    #[serde(default)]
    agent: Option<String>,
    #[serde(default)]
    title: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    branch: Option<String>,
    #[serde(default)]
    title_auto: bool,
    base: Option<String>,
    #[serde(default)]
    start: bool,
    open_in: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    #[serde(default)]
    is_orchestrator: bool,
}

pub(super) async fn handle_orch_create(state: &CoreState, req: &Request) -> Response {
    let p: CreateOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let agent = resolve_agent_param(p.agent.as_deref());
    let open_in = match resolve_open_in(state, agent, p.open_in.as_deref()) {
        Ok(mode) => mode,
        Err(err) => return map_core_error(req.id, err),
    };
    let mut orch = match create_orch_record(state, &p).await {
        Ok(o) => o,
        Err(err) => return map_core_error(req.id, err),
    };
    if let Err(err) = apply_create_metadata(state, &mut orch, &p, open_in) {
        return map_core_error(req.id, err);
    }
    if orch.agent != NO_AGENT && p.start && orch.open_in == "terminal" {
        match start_orchestrator_from_state(state, orch.id, StartOrchOptions::default()).await {
            Ok(pane_id) => orch.pane_id = Some(pane_id as i64),
            Err(err) => return map_core_error(req.id, err),
        }
    }
    let _ = state.events.send(pandora_proto::Event::new(
        topics::ORCH_CHANGED,
        json!({ "orchestrator": &orch }),
    ));
    to_json_resp(req.id, Ok(orch))
}

fn apply_create_metadata(
    state: &CoreState,
    orch: &mut Orchestrator,
    p: &CreateOrchParams,
    open_in: String,
) -> Result<(), CoreError> {
    if open_in != "terminal" {
        state.store.set_orchestrator_open_in(orch.id, &open_in)?;
        orch.open_in = open_in;
    }
    if let Some(title) = resolve_effective_title(&p.title, p.name.as_deref()) {
        state.store.set_orchestrator_title(orch.id, title)?;
        orch.title = Some(title.to_owned());
    }
    if p.title_auto {
        state
            .store
            .set_setting(&format!("orch.{}.title_auto", orch.id), &json!("1"))?;
    }
    if p.parent_id.is_none() && p.is_orchestrator {
        state
            .store
            .set_orchestrator_is_orchestrator(orch.id, true)?;
        orch.is_orchestrator = true;
    }
    save_orch_prefs(
        &state.store,
        orch.id,
        p.model.as_deref(),
        p.effort.as_deref(),
    )
}

fn resolve_agent_param(agent: Option<&str>) -> &str {
    match agent.map(str::trim).filter(|s| !s.is_empty()) {
        Some(a) => a,
        None => NO_AGENT,
    }
}

fn resolve_effective_title<'a>(title: &'a str, name: Option<&'a str>) -> Option<&'a str> {
    let t = title.trim();
    if !t.is_empty() {
        return Some(t);
    }
    name.map(str::trim).filter(|s| !s.is_empty())
}

fn resolve_open_in(
    state: &CoreState,
    agent: &str,
    requested: Option<&str>,
) -> Result<String, CoreError> {
    let mode = match requested {
        Some(v) => v.to_owned(),
        None if agent == NO_AGENT => "terminal".to_owned(),
        None => match state.store.get_setting(&format!("agent.open_in.{agent}"))? {
            Some(serde_json::Value::String(s)) => s,
            _ => "terminal".to_owned(),
        },
    };
    match mode.as_str() {
        "terminal" => Ok(mode),
        "chat" => {
            validate_chat_mode(state, agent)?;
            Ok(mode)
        }
        other => Err(CoreError::Invalid(format!(
            "invalid open_in '{other}': expected 'chat' or 'terminal'"
        ))),
    }
}

pub(crate) fn validate_chat_mode(state: &CoreState, agent: &str) -> Result<(), CoreError> {
    if agent == NO_AGENT {
        return Err(CoreError::Invalid(
            "orchestrator without an agent cannot open in chat mode".into(),
        ));
    }
    let spec = state
        .registry
        .get(agent)
        .ok_or_else(|| CoreError::Invalid(format!("agent '{agent}' does not support chat mode")))?;
    let structured = spec
        .structured
        .as_ref()
        .ok_or_else(|| CoreError::Invalid(format!("agent '{agent}' does not support chat mode")))?;
    if structured.protocol == crate::agents::spec::Protocol::ClaudeStream {
        let ack = state
            .store
            .get_setting(&format!("agent.structured_ack.{agent}"))?;
        if ack != Some(serde_json::Value::Bool(true)) {
            return Err(CoreError::Invalid(
                "Chat terstruktur Claude belum diaktifkan di halaman Agent".into(),
            ));
        }
    }
    Ok(())
}

async fn create_orch_record(
    state: &CoreState,
    p: &CreateOrchParams,
) -> Result<Orchestrator, CoreError> {
    let store = Arc::clone(&state.store);
    let data_dir = state.data_dir.clone();
    let (project_id, parent_id, agent, title, name, branch, base) = (
        p.project_id,
        p.parent_id,
        p.agent.clone(),
        p.title.clone(),
        p.name.clone(),
        p.branch.clone(),
        p.base.clone(),
    );
    tokio::task::spawn_blocking(move || {
        ProjectService::new(&store, &data_dir).create_orchestrator_with(CreateOrchOptions {
            project_id,
            parent_id,
            agent: agent.as_deref(),
            title: &title,
            name: name.as_deref(),
            branch: branch.as_deref(),
            base: base.as_deref(),
        })
    })
    .await
    .map_err(|e| CoreError::Invalid(e.to_string()))?
}

pub(super) fn save_orch_prefs(
    store: &Store,
    orch_id: i64,
    model: Option<&str>,
    effort: Option<&str>,
) -> Result<(), CoreError> {
    if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty()) {
        store.set_setting(&format!("orch.{orch_id}.model"), &json!(m))?;
    }
    if let Some(e) = effort.map(str::trim).filter(|s| !s.is_empty()) {
        store.set_setting(&format!("orch.{orch_id}.effort"), &json!(e))?;
    }
    Ok(())
}
