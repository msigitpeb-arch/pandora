use std::path::Path;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;

use crate::hook::{install, report};
use crate::status::StatusTracker;
use crate::CoreError;

#[derive(Deserialize)]
struct AgentOnlyParams {
    agent: String,
}

#[derive(Deserialize)]
struct InstallParams {
    agent: String,
    token: String,
}

#[derive(Deserialize)]
struct ReportParams {
    pane_id: u64,
    agent: String,
    #[serde(default)]
    session_id: Option<String>,
    event: String,
}

pub async fn dispatch(
    status: &StatusTracker,
    data_dir: &Path,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "hook.preview" => handle_preview(req).await,
        "hook.install" => handle_install(data_dir, req).await,
        "hook.uninstall" => handle_uninstall(data_dir, req).await,
        "hook.status" => handle_status(data_dir, req).await,
        "hook.report" => handle_report(status, req),
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_preview(req: &Request) -> Response {
    let params: AgentOnlyParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if let Err(resp) = ensure_claude(&params.agent, req.id) {
        return resp;
    }
    run_blocking(req.id, || {
        let path = install::claude_settings_path()?;
        let cmd = install::default_relay_cmd()?;
        let prev = install::preview(&path, &cmd)?;
        serde_json::to_value(prev).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_install(data_dir: &Path, req: &Request) -> Response {
    let params: InstallParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if let Err(resp) = ensure_claude(&params.agent, req.id) {
        return resp;
    }
    let state_dir = data_dir.to_path_buf();
    run_blocking(req.id, move || {
        let path = install::claude_settings_path()?;
        let cmd = install::default_relay_cmd()?;
        install::install(&path, &cmd, &params.token, &state_dir)?;
        Ok(json!({ "ok": true }))
    })
    .await
}

async fn handle_uninstall(data_dir: &Path, req: &Request) -> Response {
    let params: AgentOnlyParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if let Err(resp) = ensure_claude(&params.agent, req.id) {
        return resp;
    }
    let state_dir = data_dir.to_path_buf();
    run_blocking(req.id, move || {
        let path = install::claude_settings_path()?;
        let res = install::uninstall(&path, &state_dir)?;
        serde_json::to_value(res).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_status(data_dir: &Path, req: &Request) -> Response {
    let params: AgentOnlyParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if let Err(resp) = ensure_claude(&params.agent, req.id) {
        return resp;
    }
    let state_dir = data_dir.to_path_buf();
    run_blocking(req.id, move || {
        let path = install::claude_settings_path()?;
        let st = install::status(&path, &state_dir)?;
        serde_json::to_value(st).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

fn handle_report(status: &StatusTracker, req: &Request) -> Response {
    let params: ReportParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let applied = report::apply_report(
        status,
        params.pane_id,
        &params.agent,
        params.session_id,
        &params.event,
    );
    Response::ok(req.id, json!({ "ok": true, "applied": applied }))
}

fn ensure_claude(agent: &str, req_id: u64) -> Result<(), Response> {
    if agent == "claude" {
        Ok(())
    } else {
        Err(err_resp(
            req_id,
            ErrorCode::InvalidMessage,
            format!("unsupported hook agent: {agent}"),
        ))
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

async fn run_blocking<F>(req_id: u64, f: F) -> Response
where
    F: FnOnce() -> Result<serde_json::Value, CoreError> + Send + 'static,
{
    match tokio::task::spawn_blocking(f).await {
        Ok(Ok(val)) => Response::ok(req_id, val),
        Ok(Err(err)) => map_core_error(req_id, err),
        Err(err) => err_resp(req_id, ErrorCode::Internal, err.to_string()),
    }
}

fn err_resp(id: u64, code: ErrorCode, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(code, msg))
}

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) | CoreError::Env(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    err_resp(id, code, err.to_string())
}
