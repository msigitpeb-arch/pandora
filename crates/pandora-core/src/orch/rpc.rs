use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;

use super::{rpc_switch, rpc_task, WakeCoordinator};
use crate::agents::{LaunchOptions, Registry};
use crate::chat::ChatService;
use crate::project::ProjectService;
use crate::pty::PtyManager;
use crate::rpc_agent::{resolve_agent_bypass, start_agent_pane, AgentStartConfig};
use crate::server::CoreState;
use crate::status::StatusTracker;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct CreateOrchParams {
    project_id: i64,
    agent: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    title_auto: bool,
    base: Option<String>,
    #[serde(default)]
    start: bool,
    open_in: Option<String>,
    model: Option<String>,
    effort: Option<String>,
}

#[derive(Deserialize)]
struct StartOrchParams {
    orchestrator_id: i64,
    model: Option<String>,
    effort: Option<String>,
    bypass: Option<bool>,
    cols: Option<u16>,
    rows: Option<u16>,
}

pub async fn dispatch(
    state: &CoreState,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "orch.create" => handle_orch_create(state, req).await,
        "orch.start" => handle_orch_start(state, req).await,
        _ => {
            if let Some(r) = rpc_switch::dispatch(state, req).await {
                r
            } else {
                rpc_task::dispatch(state, req).await?
            }
        }
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

#[derive(Default)]
pub(crate) struct StartOrchOptions {
    pub model: Option<String>,
    pub effort: Option<String>,
    pub bypass: Option<bool>,
    pub cols: u16,
    pub rows: u16,
}

impl StartOrchOptions {
    fn normalized(self, default_bypass: bool) -> (u16, u16, LaunchOptions) {
        let cols = if self.cols == 0 { 80 } else { self.cols };
        let rows = if self.rows == 0 { 24 } else { self.rows };
        let launch = LaunchOptions {
            model: self.model,
            effort: self.effort,
            bypass: self.bypass.unwrap_or(default_bypass),
            resume: None,
        };
        (cols, rows, launch)
    }
}

async fn handle_orch_create(state: &CoreState, req: &Request) -> Response {
    let p: CreateOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let open_in = match resolve_open_in(state, &p.agent, p.open_in.as_deref()) {
        Ok(mode) => mode,
        Err(err) => return map_core_error(req.id, err),
    };
    let mut orch = match create_orch_record(state, &p).await {
        Ok(o) => o,
        Err(err) => return map_core_error(req.id, err),
    };
    if open_in != "terminal" {
        if let Err(err) = state.store.set_orchestrator_open_in(orch.id, &open_in) {
            return map_core_error(req.id, err);
        }
        orch.open_in = open_in;
    }
    let trimmed_title = p.title.trim();
    if !trimmed_title.is_empty() {
        if let Err(err) = state.store.set_orchestrator_title(orch.id, trimmed_title) {
            return map_core_error(req.id, err);
        }
        orch.title = Some(trimmed_title.to_owned());
    }
    if p.title_auto {
        if let Err(err) = state
            .store
            .set_setting(&format!("orch.{}.title_auto", orch.id), &json!("1"))
        {
            return map_core_error(req.id, err);
        }
    }
    if let Err(err) = save_orch_prefs(
        &state.store,
        orch.id,
        p.model.as_deref(),
        p.effort.as_deref(),
    ) {
        return map_core_error(req.id, err);
    }
    if p.start && orch.open_in == "terminal" {
        match start_orchestrator_from_state(state, orch.id, StartOrchOptions::default()).await {
            Ok(pane_id) => orch.pane_id = Some(pane_id as i64),
            Err(err) => return map_core_error(req.id, err),
        }
    }
    to_json_resp(req.id, Ok(orch))
}

fn resolve_open_in(
    state: &CoreState,
    agent: &str,
    requested: Option<&str>,
) -> Result<String, CoreError> {
    let mode = match requested {
        Some(v) => v.to_owned(),
        None => match state.store.get_setting(&format!("agent.open_in.{agent}"))? {
            Some(serde_json::Value::String(s)) => s,
            _ => "terminal".to_owned(),
        },
    };
    match mode.as_str() {
        "terminal" => Ok(mode),
        "chat" => {
            let spec = state.registry.get(agent).ok_or_else(|| {
                CoreError::Invalid(format!("agent '{agent}' does not support chat mode"))
            })?;
            let structured = spec.structured.as_ref().ok_or_else(|| {
                CoreError::Invalid(format!("agent '{agent}' does not support chat mode"))
            })?;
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
            Ok(mode)
        }
        other => Err(CoreError::Invalid(format!(
            "invalid open_in '{other}': expected 'chat' or 'terminal'"
        ))),
    }
}

async fn create_orch_record(
    state: &CoreState,
    p: &CreateOrchParams,
) -> Result<crate::store::orchestrator::Orchestrator, CoreError> {
    let store = Arc::clone(&state.store);
    let data_dir = state.data_dir.clone();
    let (project_id, agent, title, base) = (
        p.project_id,
        p.agent.clone(),
        p.title.clone(),
        p.base.clone(),
    );
    tokio::task::spawn_blocking(move || {
        ProjectService::new(&store, &data_dir).create_orchestrator(
            project_id,
            &agent,
            &title,
            base.as_deref(),
        )
    })
    .await
    .map_err(|e| CoreError::Invalid(e.to_string()))?
}

async fn start_orchestrator_from_state(
    state: &CoreState,
    orchestrator_id: i64,
    opts: StartOrchOptions,
) -> Result<u64, CoreError> {
    start_orchestrator_with(
        &state.store,
        &state.registry,
        &state.pty,
        &state.status,
        &state.chat,
        &state.wake,
        orchestrator_id,
        opts,
    )
    .await
}

async fn handle_orch_start(state: &CoreState, req: &Request) -> Response {
    let params: StartOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if let Ok(Some(orch)) = state.store.get_orchestrator(params.orchestrator_id) {
        if orch.open_in == "chat" {
            return Response::ok(
                req.id,
                json!({ "pane_id": serde_json::Value::Null, "open_in": "chat" }),
            );
        }
    }
    let cols = params.cols.unwrap_or(80);
    let rows = params.rows.unwrap_or(24);
    if cols == 0 || rows == 0 {
        return invalid_resp(req.id, "cols and rows must be > 0");
    }
    let opts = StartOrchOptions {
        model: params.model,
        effort: params.effort,
        bypass: params.bypass,
        cols,
        rows,
    };
    match start_orchestrator_from_state(state, params.orchestrator_id, opts).await {
        Ok(pane_id) => Response::ok(req.id, json!({ "pane_id": pane_id })),
        Err(err) => map_core_error(req.id, err),
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn start_orchestrator_with(
    store: &Store,
    registry: &Registry,
    pty: &PtyManager,
    status: &StatusTracker,
    chat: &ChatService,
    wake: &WakeCoordinator,
    orchestrator_id: i64,
    opts: StartOrchOptions,
) -> Result<u64, CoreError> {
    let cfg = build_orch_start_config(store, registry, pty, orchestrator_id, opts)?;
    let pane_id = start_agent_pane(registry, pty, status, chat, cfg).await?;
    store.set_orchestrator_pane(orchestrator_id, Some(pane_id as i64))?;
    wake.register_pane(orchestrator_id, pane_id);
    Ok(pane_id)
}

fn save_orch_prefs(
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

fn read_str_setting(store: &Store, key: &str) -> Option<String> {
    match store.get_setting(key) {
        Ok(Some(serde_json::Value::String(s))) if !s.trim().is_empty() => Some(s),
        _ => None,
    }
}

fn build_orch_start_config(
    store: &Store,
    registry: &Registry,
    pty: &PtyManager,
    orchestrator_id: i64,
    mut opts: StartOrchOptions,
) -> Result<AgentStartConfig, CoreError> {
    let orch = store
        .get_orchestrator(orchestrator_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {orchestrator_id}")))?;
    let running = orch
        .pane_id
        .and_then(|id| u64::try_from(id).ok())
        .is_some_and(|pid| !pty.is_exited(pid).unwrap_or(true));
    if running {
        return Err(CoreError::Invalid("orchestrator already running".into()));
    }
    let cwd = orch
        .worktree_path
        .map(PathBuf::from)
        .ok_or_else(|| CoreError::Invalid("orchestrator has no worktree".into()))?;
    let spec = registry.get(&orch.agent);
    if opts.model.is_none() && spec.is_some_and(|s| s.model.is_some()) {
        opts.model = read_str_setting(store, &format!("orch.{}.model", orch.id));
    }
    if opts.effort.is_none() && spec.is_some_and(|s| s.effort.is_some()) {
        opts.effort = read_str_setting(store, &format!("orch.{}.effort", orch.id));
    }
    let default_bypass = resolve_agent_bypass(store, &orch.agent);
    let (cols, rows, launch_opts) = opts.normalized(default_bypass);
    Ok(AgentStartConfig {
        agent: orch.agent,
        cwd,
        opts: launch_opts,
        cols,
        rows,
        env_overrides: BTreeMap::from([
            ("PANDORA_ORCH_ID".into(), orch.id.to_string()),
            ("PANDORA_ROLE".into(), "orchestrator".into()),
        ]),
    })
}

pub(super) fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone())
        .map_err(|err| invalid_resp(req.id, format!("invalid params: {err}")))
}

pub(super) fn to_json_resp<T: serde::Serialize>(id: u64, res: Result<T, CoreError>) -> Response {
    match res.and_then(|v| serde_json::to_value(v).map_err(|e| CoreError::Invalid(e.to_string()))) {
        Ok(val) => Response::ok(id, val),
        Err(err) => map_core_error(id, err),
    }
}

pub(super) fn invalid_resp(id: u64, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(ErrorCode::InvalidMessage, msg))
}

pub(super) fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) | CoreError::NoSuchPane(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}

#[cfg(test)]
#[path = "rpc_tests.rs"]
mod tests;
