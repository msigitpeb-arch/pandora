use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::SystemTime;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::agents::{build_args, detect, AgentSpec, ChatMode, LaunchOptions, Registry};
use crate::chat::ChatService;
use crate::pty::{PtyManager, SpawnSpec};
use crate::rpc_pane::resolve_spawn_cwd;
use crate::status::{StatusRules, StatusTracker};
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct StartParams {
    agent: String,
    orchestrator_id: Option<i64>,
    cwd: Option<PathBuf>,
    model: Option<String>,
    effort: Option<String>,
    bypass: Option<bool>,
    cols: Option<u16>,
    rows: Option<u16>,
}

struct ParsedStartParams {
    agent: String,
    orchestrator_id: Option<i64>,
    cwd: Option<PathBuf>,
    opts: LaunchOptions,
    cols: u16,
    rows: u16,
}

#[derive(Deserialize)]
struct StatusParams {
    pane_id: u64,
}

#[derive(Serialize)]
struct AgentListItem {
    id: String,
    name: String,
    verified: bool,
    installed: bool,
    version: Option<String>,
    matches: bool,
    structured: bool,
    models_flag: bool,
    effort_values: Vec<String>,
}

pub async fn dispatch(
    registry: &Registry,
    pty: &PtyManager,
    status: &StatusTracker,
    chat: &ChatService,
    store: &Store,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "agent.list" => handle_list(registry, req.id).await,
        "agent.start" => handle_start(registry, pty, status, chat, store, req).await,
        "agent.status" => handle_status(status, req),
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_list(registry: &Registry, req_id: u64) -> Response {
    let handles: Vec<_> = registry
        .list()
        .into_iter()
        .cloned()
        .map(spawn_detect)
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

fn spawn_detect(spec: AgentSpec) -> JoinHandle<AgentListItem> {
    tokio::task::spawn_blocking(move || {
        let det = detect(&spec);
        let structured = spec.structured.is_some();
        let models_flag = spec.model.is_some();
        let effort_values = spec
            .effort
            .as_ref()
            .map(|e| e.values.clone())
            .unwrap_or_default();
        AgentListItem {
            id: spec.id,
            name: spec.name,
            verified: spec.verified,
            installed: det.installed,
            version: det.version,
            matches: det.matches,
            structured,
            models_flag,
            effort_values,
        }
    })
}

pub(crate) struct AgentStartConfig {
    pub agent: String,
    pub cwd: PathBuf,
    pub opts: LaunchOptions,
    pub cols: u16,
    pub rows: u16,
    pub env_overrides: BTreeMap<String, String>,
}

struct PreparedSpawn {
    agent: String,
    cwd: PathBuf,
    spec: SpawnSpec,
    rules: Option<StatusRules>,
    chat_mode: ChatMode,
}

async fn prepare_spawn(
    registry: &Registry,
    cfg: AgentStartConfig,
) -> Result<PreparedSpawn, CoreError> {
    let spec = registry
        .get(&cfg.agent)
        .ok_or_else(|| CoreError::Invalid(format!("unknown agent: {}", cfg.agent)))?;
    let args = build_args(spec, &cfg.opts)?;
    let bin_path = find_binary_core(&spec.id, &spec.binary).await?;
    let rules = registry.status_rules(&cfg.agent).cloned();
    let chat_mode = spec.chat;
    let cwd = cfg.cwd.clone();
    let spawn_spec = SpawnSpec {
        command: bin_path.to_string_lossy().into_owned(),
        args,
        cwd: cfg.cwd,
        cols: cfg.cols,
        rows: cfg.rows,
        env_overrides: cfg.env_overrides,
    };
    Ok(PreparedSpawn {
        agent: cfg.agent,
        cwd,
        spec: spawn_spec,
        rules,
        chat_mode,
    })
}

pub(crate) async fn start_agent_pane(
    registry: &Registry,
    pty: &PtyManager,
    status: &StatusTracker,
    chat: &ChatService,
    cfg: AgentStartConfig,
) -> Result<u64, CoreError> {
    let prepared = prepare_spawn(registry, cfg).await?;
    let started_after = SystemTime::now();
    let pane_id = spawn_agent_pane(pty, prepared.spec)?;
    if let Some(rules) = prepared.rules {
        status.track_pane(pane_id, prepared.agent, rules);
    }
    if prepared.chat_mode == ChatMode::Transcript {
        chat.track_pane(pane_id, prepared.cwd, started_after);
    }
    Ok(pane_id)
}

async fn handle_start(
    registry: &Registry,
    pty: &PtyManager,
    status: &StatusTracker,
    chat: &ChatService,
    store: &Store,
    req: &Request,
) -> Response {
    let params = match parse_start_params(store, req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let cwd = match resolve_agent_cwd(store, params.orchestrator_id, params.cwd, req.id) {
        Ok(c) => c,
        Err(resp) => return resp,
    };
    let cfg = AgentStartConfig {
        agent: params.agent,
        cwd,
        opts: params.opts,
        cols: params.cols,
        rows: params.rows,
        env_overrides: BTreeMap::new(),
    };
    match start_agent_pane(registry, pty, status, chat, cfg).await {
        Ok(pane_id) => Response::ok(req.id, json!({ "pane_id": pane_id })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn spawn_agent_pane(pty: &PtyManager, mut spawn_spec: SpawnSpec) -> Result<u64, CoreError> {
    let pane_id = pty.allocate_id()?;
    spawn_spec
        .env_overrides
        .insert("PANDORA_PANE_ID".into(), pane_id.to_string());
    pty.spawn_with_id(pane_id, spawn_spec)
}

fn handle_status(status: &StatusTracker, req: &Request) -> Response {
    let params: StatusParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    Response::ok(req.id, json!({ "state": status.status(params.pane_id) }))
}

fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone()).map_err(|err| {
        err_resp(
            req.id,
            ErrorCode::InvalidMessage,
            format!("invalid params: {err}"),
        )
    })
}

pub(crate) fn resolve_agent_bypass(store: &Store, agent_id: &str) -> bool {
    matches!(
        store.get_setting(&format!("agent.bypass.{agent_id}")),
        Ok(Some(serde_json::Value::Bool(true)))
    )
}

fn parse_start_params(store: &Store, req: &Request) -> Result<ParsedStartParams, Response> {
    let params: StartParams = parse_params(req)?;
    let cols = params.cols.unwrap_or(80);
    let rows = params.rows.unwrap_or(24);
    if cols == 0 || rows == 0 {
        return Err(err_resp(
            req.id,
            ErrorCode::InvalidMessage,
            "cols and rows must be > 0",
        ));
    }
    let bypass = params
        .bypass
        .unwrap_or_else(|| resolve_agent_bypass(store, &params.agent));
    Ok(ParsedStartParams {
        agent: params.agent,
        orchestrator_id: params.orchestrator_id,
        cwd: params.cwd,
        opts: LaunchOptions {
            model: params.model,
            effort: params.effort,
            bypass,
            resume: None,
        },
        cols,
        rows,
    })
}

fn resolve_agent_cwd(
    store: &Store,
    orchestrator_id: Option<i64>,
    cwd: Option<PathBuf>,
    req_id: u64,
) -> Result<PathBuf, Response> {
    resolve_spawn_cwd(store, orchestrator_id, cwd)
        .map_err(|m| err_resp(req_id, ErrorCode::InvalidMessage, m))
}

pub(crate) async fn find_binary_core(agent_id: &str, binary: &str) -> Result<PathBuf, CoreError> {
    let bin = binary.to_owned();
    match tokio::task::spawn_blocking(move || which::which(&bin)).await {
        Ok(Ok(path)) => Ok(path),
        Ok(Err(_)) => Err(CoreError::Invalid(format!(
            "agent '{agent_id}' is not installed"
        ))),
        Err(err) => Err(CoreError::Pty(err.to_string())),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_params_reads_agent_bypass_only_when_true() {
        let store = Store::open_in_memory().unwrap();
        let req = Request::new(1, "agent.start", json!({ "agent": "claude" }));

        let p = parse_start_params(&store, &req).unwrap();
        assert!(!p.opts.bypass);

        store
            .set_setting("agent.bypass.claude", &json!("true"))
            .unwrap();
        assert!(!parse_start_params(&store, &req).unwrap().opts.bypass);

        store
            .set_setting("agent.bypass.claude", &json!(false))
            .unwrap();
        assert!(!parse_start_params(&store, &req).unwrap().opts.bypass);

        store
            .set_setting("agent.bypass.claude", &json!(true))
            .unwrap();
        assert!(parse_start_params(&store, &req).unwrap().opts.bypass);

        let override_req = Request::new(
            2,
            "agent.start",
            json!({ "agent": "claude", "bypass": false }),
        );
        assert!(
            !parse_start_params(&store, &override_req)
                .unwrap()
                .opts
                .bypass
        );
    }
}
