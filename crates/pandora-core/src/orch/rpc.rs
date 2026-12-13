use std::collections::BTreeMap;
use std::path::PathBuf;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use super::{inbox, tasks};
use crate::agents::LaunchOptions;
use crate::rpc_agent::{start_agent_pane, AgentStartConfig};
use crate::server::CoreState;
use crate::CoreError;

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

#[derive(Deserialize)]
struct CreateTaskParams {
    orchestrator_id: i64,
    title: String,
    #[serde(default)]
    spec: String,
    agent: Option<String>,
}

#[derive(Deserialize)]
struct ListTasksParams {
    orchestrator_id: i64,
}

#[derive(Deserialize)]
struct SetTaskStatusParams {
    task_id: i64,
    status: String,
}

#[derive(Deserialize)]
struct DispatchTaskParams {
    task_id: i64,
    agent: Option<String>,
}

#[derive(Deserialize)]
struct PostInboxParams {
    worker_id: i64,
    kind: String,
    body: Value,
}

#[derive(Deserialize)]
struct ListInboxParams {
    orchestrator_id: i64,
    #[serde(default)]
    unread_only: bool,
}

#[derive(Deserialize)]
struct MarkReadParams {
    ids: Vec<i64>,
}

pub async fn dispatch(
    state: &CoreState,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "orch.start" => handle_orch_start(state, req).await,
        "task.create" => handle_task_create(state, req),
        "task.list" => handle_task_list(state, req),
        "task.set_status" => handle_task_set_status(state, req),
        "task.dispatch" => handle_task_dispatch(state, req).await,
        "inbox.post" => handle_inbox_post(state, req),
        "inbox.list" => handle_inbox_list(state, req),
        "inbox.mark_read" => handle_inbox_mark_read(state, req),
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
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
    match start_orchestrator(state, params, cols, rows).await {
        Ok(pane_id) => Response::ok(req.id, json!({ "pane_id": pane_id })),
        Err(err) => map_core_error(req.id, err),
    }
}

async fn start_orchestrator(
    state: &CoreState,
    params: StartOrchParams,
    cols: u16,
    rows: u16,
) -> Result<u64, CoreError> {
    let orch = state
        .store
        .get_orchestrator(params.orchestrator_id)?
        .ok_or_else(|| {
            CoreError::Invalid(format!("no such orchestrator: {}", params.orchestrator_id))
        })?;
    if let Some(pid) = orch.pane_id.and_then(|id| u64::try_from(id).ok()) {
        if !state.pty.is_exited(pid).unwrap_or(true) {
            return Err(CoreError::Invalid("orchestrator already running".into()));
        }
    }
    let cwd = orch
        .worktree_path
        .map(PathBuf::from)
        .ok_or_else(|| CoreError::Invalid("orchestrator has no worktree".into()))?;
    let mut env_overrides = BTreeMap::new();
    env_overrides.insert("PANDORA_ORCH_ID".into(), orch.id.to_string());
    env_overrides.insert("PANDORA_ROLE".into(), "orchestrator".into());
    let cfg = AgentStartConfig {
        agent: orch.agent,
        cwd,
        opts: LaunchOptions {
            model: params.model,
            effort: params.effort,
            bypass: params.bypass,
            resume: None,
        },
        cols,
        rows,
        env_overrides,
    };
    let pane_id =
        start_agent_pane(&state.registry, &state.pty, &state.status, &state.chat, cfg).await?;
    state
        .store
        .set_orchestrator_pane(orch.id, Some(pane_id as i64))?;
    state.wake.register_pane(orch.id, pane_id);
    Ok(pane_id)
}

fn handle_task_create(state: &CoreState, req: &Request) -> Response {
    let p: CreateTaskParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    to_json_resp(
        req.id,
        tasks::create_task(
            &state.store,
            &state.events,
            p.orchestrator_id,
            &p.title,
            &p.spec,
            p.agent.as_deref(),
        ),
    )
}

fn handle_task_list(state: &CoreState, req: &Request) -> Response {
    let p: ListTasksParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    to_json_resp(req.id, tasks::list_tasks(&state.store, p.orchestrator_id))
}

fn handle_task_set_status(state: &CoreState, req: &Request) -> Response {
    let p: SetTaskStatusParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    to_json_resp(
        req.id,
        tasks::set_task_status(&state.store, &state.events, p.task_id, &p.status),
    )
}

async fn handle_task_dispatch(state: &CoreState, req: &Request) -> Response {
    let p: DispatchTaskParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let res = tasks::dispatch_task(state, p.task_id, p.agent.as_deref()).await;
    to_json_resp(req.id, res)
}

fn handle_inbox_post(state: &CoreState, req: &Request) -> Response {
    let p: PostInboxParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    to_json_resp(
        req.id,
        inbox::post_message(
            &state.store,
            &state.events,
            &state.wake,
            p.worker_id,
            &p.kind,
            p.body,
        ),
    )
}

fn handle_inbox_list(state: &CoreState, req: &Request) -> Response {
    let p: ListInboxParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    to_json_resp(
        req.id,
        inbox::list_messages(&state.store, p.orchestrator_id, p.unread_only),
    )
}

fn handle_inbox_mark_read(state: &CoreState, req: &Request) -> Response {
    let p: MarkReadParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match inbox::mark_read(&state.store, &p.ids) {
        Ok(updated) => Response::ok(req.id, json!({ "updated": updated })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone())
        .map_err(|err| invalid_resp(req.id, format!("invalid params: {err}")))
}

fn to_json_resp<T: serde::Serialize>(id: u64, res: Result<T, CoreError>) -> Response {
    match res.and_then(|v| serde_json::to_value(v).map_err(|e| CoreError::Invalid(e.to_string()))) {
        Ok(val) => Response::ok(id, val),
        Err(err) => map_core_error(id, err),
    }
}

fn invalid_resp(id: u64, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(ErrorCode::InvalidMessage, msg))
}

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) | CoreError::NoSuchPane(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}
