use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::SystemTime;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::agents::detect::{unverified_reason, Detection};
use crate::agents::{build_args, detect, AgentSpec, ChatMode, LaunchOptions, Registry, Resume};
use crate::chat::ChatService;
use crate::pty::{PtyManager, SpawnSpec};
use crate::rpc_pane::resolve_spawn_cwd;
use crate::session::models_cache::{
    build_agent_chat_info, read_models_cache, AgentChatInfo, ModelsCache,
};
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
    resume: Option<String>,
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
    unverified_reason: Option<String>,
    docs_url: String,
    installed: bool,
    version: Option<String>,
    matches: bool,
    structured: bool,
    models_flag: bool,
    effort_values: Vec<String>,
    chat: Option<AgentChatInfo>,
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
        "agent.list" => handle_list(registry, store, req.id).await,
        "agent.start" => handle_start(registry, pty, status, chat, store, req).await,
        "agent.status" => handle_status(status, req),
        "agent.status_list" => handle_status_list(status, req.id),
        "agent.refresh_models" => {
            crate::models_sync::rpc::handle_refresh(registry, store, req).await
        }
        "agent.install_info" => crate::agents::install_info::handle_rpc(registry, store, req).await,
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_list(registry: &Registry, store: &Store, req_id: u64) -> Response {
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

pub(crate) fn read_structured_ack(store: &Store, agent_id: &str) -> bool {
    matches!(
        store.get_setting(&format!("agent.structured_ack.{agent_id}")),
        Ok(Some(serde_json::Value::Bool(true)))
    )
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

fn build_agent_list_item(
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
        chat,
    }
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
    let bin_path = find_binary_core(spec).await?;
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
    let resumed = params.opts.resume.is_some();
    let cfg = build_start_config(
        store,
        cwd,
        params.agent,
        params.opts,
        params.cols,
        params.rows,
    );
    match start_agent_pane(registry, pty, status, chat, cfg).await {
        Ok(pane_id) => Response::ok(req.id, json!({ "pane_id": pane_id, "resumed": resumed })),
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

fn handle_status_list(status: &StatusTracker, req_id: u64) -> Response {
    match serde_json::to_value(status.list()) {
        Ok(val) => Response::ok(req_id, val),
        Err(err) => err_resp(req_id, ErrorCode::Internal, err.to_string()),
    }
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

pub(crate) fn build_start_config(
    store: &Store,
    cwd: PathBuf,
    agent: String,
    mut opts: LaunchOptions,
    cols: u16,
    rows: u16,
) -> AgentStartConfig {
    opts.extra_args = resolve_agent_args(store, &agent);
    let env_overrides = resolve_agent_env(store, &agent);
    AgentStartConfig {
        agent,
        cwd,
        opts,
        cols,
        rows,
        env_overrides,
    }
}

pub(crate) use crate::rpc_agent_settings::{
    resolve_agent_args, resolve_agent_bypass, resolve_agent_env,
};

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
    let resume = parse_resume_param(params.resume.as_deref(), req.id)?;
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
            resume,
            extra_args: Vec::new(),
        },
        cols,
        rows,
    })
}

fn parse_resume_param(raw: Option<&str>, req_id: u64) -> Result<Option<Resume>, Response> {
    match raw {
        None => Ok(None),
        Some("last") => Ok(Some(Resume::Last)),
        Some(other) => Err(err_resp(
            req_id,
            ErrorCode::InvalidMessage,
            format!("invalid params: unsupported resume '{other}'; expected 'last'"),
        )),
    }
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

pub(crate) async fn find_binary_core(spec: &AgentSpec) -> Result<PathBuf, CoreError> {
    let agent_id = spec.id.clone();
    let spec_owned = spec.clone();
    match tokio::task::spawn_blocking(move || crate::agents::resolve_binary(&spec_owned)).await {
        Ok(Some(resolved)) => Ok(resolved.path),
        Ok(None) => Err(CoreError::Invalid(format!(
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
#[path = "rpc_agent_tests.rs"]
mod tests;
