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
use crate::rpc_agent::{start_agent_pane, AgentStartConfig};
use crate::server::CoreState;
use crate::status::StatusTracker;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct CreateOrchParams {
    project_id: i64,
    agent: String,
    title: String,
    base: Option<String>,
    #[serde(default)]
    start: bool,
}

#[derive(Deserialize)]
struct StartOrchParams {
    orchestrator_id: i64,
    model: Option<String>,
    effort: Option<String>,
    #[serde(default)]
    bypass: bool,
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
    pub bypass: bool,
    pub cols: u16,
    pub rows: u16,
}

impl StartOrchOptions {
    fn normalized(self) -> (u16, u16, LaunchOptions) {
        let cols = if self.cols == 0 { 80 } else { self.cols };
        let rows = if self.rows == 0 { 24 } else { self.rows };
        let launch = LaunchOptions {
            model: self.model,
            effort: self.effort,
            bypass: self.bypass,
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
    let store = Arc::clone(&state.store);
    let data_dir = state.data_dir.clone();
    let created = tokio::task::spawn_blocking(move || {
        ProjectService::new(&store, &data_dir).create_orchestrator(
            p.project_id,
            &p.agent,
            &p.title,
            p.base.as_deref(),
        )
    })
    .await;
    let mut orch = match created {
        Ok(Ok(o)) => o,
        Ok(Err(err)) => return map_core_error(req.id, err),
        Err(err) => return invalid_resp(req.id, err.to_string()),
    };
    if p.start {
        match start_orchestrator_with(
            &state.store,
            &state.registry,
            &state.pty,
            &state.status,
            &state.chat,
            &state.wake,
            orch.id,
            StartOrchOptions::default(),
        )
        .await
        {
            Ok(pane_id) => orch.pane_id = Some(pane_id as i64),
            Err(err) => return map_core_error(req.id, err),
        }
    }
    to_json_resp(req.id, Ok(orch))
}

async fn handle_orch_start(state: &CoreState, req: &Request) -> Response {
    let params: StartOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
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
    match start_orchestrator_with(
        &state.store,
        &state.registry,
        &state.pty,
        &state.status,
        &state.chat,
        &state.wake,
        params.orchestrator_id,
        opts,
    )
    .await
    {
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
    let orch = store
        .get_orchestrator(orchestrator_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {orchestrator_id}")))?;
    if let Some(pid) = orch.pane_id.and_then(|id| u64::try_from(id).ok()) {
        if !pty.is_exited(pid).unwrap_or(true) {
            return Err(CoreError::Invalid("orchestrator already running".into()));
        }
    }
    let cwd = orch
        .worktree_path
        .map(PathBuf::from)
        .ok_or_else(|| CoreError::Invalid("orchestrator has no worktree".into()))?;
    let (cols, rows, launch_opts) = opts.normalized();
    let mut env_overrides = BTreeMap::new();
    env_overrides.insert("PANDORA_ORCH_ID".into(), orch.id.to_string());
    env_overrides.insert("PANDORA_ROLE".into(), "orchestrator".into());
    let cfg = AgentStartConfig {
        agent: orch.agent,
        cwd,
        opts: launch_opts,
        cols,
        rows,
        env_overrides,
    };
    let pane_id = start_agent_pane(registry, pty, status, chat, cfg).await?;
    store.set_orchestrator_pane(orch.id, Some(pane_id as i64))?;
    wake.register_pane(orch.id, pane_id);
    Ok(pane_id)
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
