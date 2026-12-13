use std::collections::BTreeMap;
use std::path::PathBuf;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::mpsc;

use crate::agents::{build_args, detect, LaunchOptions, Registry};
use crate::pty::{PtyManager, SpawnSpec};
use crate::rpc_pane::resolve_spawn_cwd;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct StartParams {
    agent: String,
    orchestrator_id: Option<i64>,
    cwd: Option<PathBuf>,
    model: Option<String>,
    effort: Option<String>,
    #[serde(default)]
    bypass: bool,
    cols: Option<u16>,
    rows: Option<u16>,
}

#[derive(Serialize)]
struct AgentListItem {
    id: String,
    name: String,
    verified: bool,
    installed: bool,
    version: Option<String>,
    matches: bool,
}

pub async fn dispatch(
    registry: &Registry,
    pty: &PtyManager,
    store: &Store,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "agent.list" => handle_list(registry, req.id).await,
        "agent.start" => handle_start(registry, pty, store, req).await,
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_list(registry: &Registry, req_id: u64) -> Response {
    let handles: Vec<_> = registry
        .list()
        .into_iter()
        .cloned()
        .map(|spec| {
            tokio::task::spawn_blocking(move || {
                let det = detect(&spec);
                AgentListItem {
                    id: spec.id,
                    name: spec.name,
                    verified: spec.verified,
                    installed: det.installed,
                    version: det.version,
                    matches: det.matches,
                }
            })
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

async fn handle_start(
    registry: &Registry,
    pty: &PtyManager,
    store: &Store,
    req: &Request,
) -> Response {
    let params: StartParams = match serde_json::from_value(req.params.clone()) {
        Ok(p) => p,
        Err(err) => {
            return err_resp(
                req.id,
                ErrorCode::InvalidMessage,
                format!("invalid params: {err}"),
            )
        }
    };
    let spawn_spec = match build_spawn_spec(registry, store, params, req.id).await {
        Ok(s) => s,
        Err(resp) => return resp,
    };
    match pty.spawn(spawn_spec) {
        Ok(pane_id) => Response::ok(req.id, json!({ "pane_id": pane_id })),
        Err(err) => map_core_error(req.id, err),
    }
}

async fn build_spawn_spec(
    registry: &Registry,
    store: &Store,
    params: StartParams,
    req_id: u64,
) -> Result<SpawnSpec, Response> {
    let spec = registry.get(&params.agent).ok_or_else(|| {
        err_resp(
            req_id,
            ErrorCode::InvalidMessage,
            format!("unknown agent: {}", params.agent),
        )
    })?;
    let cols = params.cols.unwrap_or(80);
    let rows = params.rows.unwrap_or(24);
    if cols == 0 || rows == 0 {
        return Err(err_resp(
            req_id,
            ErrorCode::InvalidMessage,
            "cols and rows must be > 0",
        ));
    }
    let opts = LaunchOptions {
        model: params.model,
        effort: params.effort,
        bypass: params.bypass,
        resume: None,
    };
    let args = build_args(spec, &opts)
        .map_err(|e| err_resp(req_id, ErrorCode::InvalidMessage, e.to_string()))?;
    let cwd = resolve_spawn_cwd(store, params.orchestrator_id, params.cwd)
        .map_err(|m| err_resp(req_id, ErrorCode::InvalidMessage, m))?;
    let bin_path = find_binary(&spec.id, &spec.binary, req_id).await?;
    Ok(SpawnSpec {
        command: bin_path.to_string_lossy().into_owned(),
        args,
        cwd,
        cols,
        rows,
        env_overrides: BTreeMap::new(),
    })
}

async fn find_binary(agent_id: &str, binary: &str, req_id: u64) -> Result<PathBuf, Response> {
    let bin = binary.to_owned();
    match tokio::task::spawn_blocking(move || which::which(&bin)).await {
        Ok(Ok(path)) => Ok(path),
        Ok(Err(_)) => Err(err_resp(
            req_id,
            ErrorCode::InvalidMessage,
            format!("agent '{agent_id}' is not installed"),
        )),
        Err(err) => Err(err_resp(req_id, ErrorCode::Internal, err.to_string())),
    }
}

fn err_resp(id: u64, code: ErrorCode, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(code, msg))
}

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) | CoreError::NoSuchPane(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    err_resp(id, code, err.to_string())
}
