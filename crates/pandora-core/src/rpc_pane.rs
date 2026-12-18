use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use pandora_proto::{ErrorBody, ErrorCode, Event, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::{broadcast, mpsc};
use tokio::task::JoinHandle;

use crate::events::topics;
use crate::pty::{PtyManager, SpawnSpec};
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct SpawnParams {
    command: Option<String>,
    #[serde(default)]
    args: Vec<String>,
    cwd: Option<PathBuf>,
    orchestrator_id: Option<i64>,
    cols: Option<u16>,
    rows: Option<u16>,
}

#[derive(Deserialize)]
struct IdParams {
    id: u64,
}

#[derive(Deserialize)]
struct WriteParams {
    id: u64,
    data: String,
}

#[derive(Deserialize)]
struct ResizeParams {
    id: u64,
    cols: u16,
    rows: u16,
}

pub async fn dispatch(
    pty: &PtyManager,
    store: &Store,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
    attached: &mut HashMap<u64, JoinHandle<()>>,
) -> Option<bool> {
    match req.method.as_str() {
        "pane.spawn" => Some(send_resp(out_tx, handle_spawn(pty, store, req)).await),
        "pane.write" => Some(send_resp(out_tx, handle_write(pty, req)).await),
        "pane.resize" => Some(send_resp(out_tx, handle_resize(pty, req)).await),
        "pane.kill" => Some(send_resp(out_tx, handle_kill(pty, req)).await),
        "pane.remove" => Some(send_resp(out_tx, handle_remove(pty, req)).await),
        "pane.list" => Some(send_resp(out_tx, handle_list(pty, store, req)).await),
        "pane.screen" => Some(send_resp(out_tx, handle_screen(pty, req)).await),
        "pane.attach" => Some(handle_attach(pty, req, out_tx, attached).await),
        "pane.detach" => Some(send_resp(out_tx, handle_detach(req, attached)).await),
        _ => None,
    }
}

fn handle_spawn(pty: &PtyManager, store: &Store, req: &Request) -> Response {
    let params: SpawnParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let mut args = params.args;
    // Why: a default shell runs as a login shell so the user's profile (nvm, brew, ...) loads.
    if cfg!(not(windows)) && params.command.is_none() && args.is_empty() {
        args.push("-l".to_owned());
    }
    let command = match resolve_spawn_command(params.command) {
        Ok(cmd) => cmd,
        Err(msg) => return invalid_resp(req.id, msg),
    };
    let cols = params.cols.unwrap_or(80);
    let rows = params.rows.unwrap_or(24);
    if cols == 0 || rows == 0 {
        return invalid_resp(req.id, "cols and rows must be > 0");
    }
    let cwd = match resolve_spawn_cwd(store, params.orchestrator_id, params.cwd) {
        Ok(cwd) => cwd,
        Err(msg) => return invalid_resp(req.id, msg),
    };
    let spec = SpawnSpec {
        command,
        args,
        cwd,
        cols,
        rows,
        env_overrides: BTreeMap::new(),
    };
    match pty.spawn(spec) {
        Ok(id) => Response::ok(req.id, json!({ "id": id })),
        Err(err) => map_core_error(req.id, err),
    }
}

pub(crate) fn default_shell() -> String {
    #[cfg(windows)]
    {
        std::env::var("COMSPEC")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "cmd.exe".to_owned())
    }
    #[cfg(not(windows))]
    {
        crate::env::login_shell()
    }
}

fn resolve_spawn_command(command: Option<String>) -> Result<String, String> {
    match command {
        Some(cmd) if cmd.trim().is_empty() => Err("command must not be empty".to_owned()),
        Some(cmd) => Ok(cmd),
        None => Ok(default_shell()),
    }
}

pub(crate) fn resolve_spawn_cwd(
    store: &Store,
    orchestrator_id: Option<i64>,
    cwd: Option<PathBuf>,
) -> Result<PathBuf, String> {
    if let Some(orch_id) = orchestrator_id {
        let orch = store
            .get_orchestrator(orch_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("no such orchestrator: {orch_id}"))?;
        let wt = orch
            .worktree_path
            .ok_or_else(|| format!("orchestrator {orch_id} has no worktree"))?;
        return Ok(PathBuf::from(wt));
    }
    if let Some(dir) = cwd {
        if !dir.is_dir() {
            return Err(format!(
                "working directory does not exist: {}",
                dir.display()
            ));
        }
        return Ok(dir);
    }
    dirs::home_dir().ok_or_else(|| "cannot determine default cwd".to_owned())
}

fn handle_write(pty: &PtyManager, req: &Request) -> Response {
    let params: WriteParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match pty.write(params.id, params.data.as_bytes()) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_resize(pty: &PtyManager, req: &Request) -> Response {
    let params: ResizeParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if params.cols == 0 || params.rows == 0 {
        return invalid_resp(req.id, "cols and rows must be > 0");
    }
    match pty.resize(params.id, params.cols, params.rows) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_kill(pty: &PtyManager, req: &Request) -> Response {
    let params: IdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match pty.kill(params.id) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_remove(pty: &PtyManager, req: &Request) -> Response {
    let params: IdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match pty.remove(params.id) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_list(pty: &PtyManager, store: &Store, req: &Request) -> Response {
    let result = (|| -> Result<serde_json::Value, CoreError> {
        let mut panes = pty.list()?;
        let live_ids: HashSet<u64> = panes.iter().map(|p| p.id).collect();
        for record in store.list_panes()? {
            if !live_ids.contains(&record.id) {
                panes.push(record.to_pane_info());
            }
        }
        panes.sort_by_key(|p| p.id);
        serde_json::to_value(panes).map_err(|e| CoreError::Pty(e.to_string()))
    })();
    match result {
        Ok(val) => Response::ok(req.id, val),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_screen(pty: &PtyManager, req: &Request) -> Response {
    let params: IdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match pty.screen(params.id) {
        Ok((lines, cols, rows)) => Response::ok(
            req.id,
            json!({ "lines": lines, "cols": cols, "rows": rows }),
        ),
        Err(err) => map_core_error(req.id, err),
    }
}

async fn handle_attach(
    pty: &PtyManager,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
    attached: &mut HashMap<u64, JoinHandle<()>>,
) -> bool {
    let params: IdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return send_resp(out_tx, resp).await,
    };
    let (scrollback, rx) = match pty.attach(params.id) {
        Ok(pair) => pair,
        Err(err) => return send_resp(out_tx, map_core_error(req.id, err)).await,
    };
    let encoded = STANDARD.encode(&scrollback);
    if !send_resp(
        out_tx,
        Response::ok(req.id, json!({ "scrollback": encoded })),
    )
    .await
    {
        return false;
    }
    if let Some(prev) = attached.remove(&params.id) {
        prev.abort();
    }
    let task = tokio::spawn(forward_pane_output(params.id, rx, out_tx.clone()));
    attached.insert(params.id, task);
    true
}

fn handle_detach(req: &Request, attached: &mut HashMap<u64, JoinHandle<()>>) -> Response {
    let params: IdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if let Some(handle) = attached.remove(&params.id) {
        handle.abort();
    }
    Response::ok(req.id, json!({ "ok": true }))
}

async fn forward_pane_output(
    id: u64,
    mut rx: broadcast::Receiver<Vec<u8>>,
    out_tx: mpsc::Sender<Message>,
) {
    loop {
        match rx.recv().await {
            Ok(chunk) => {
                let data = STANDARD.encode(&chunk);
                let ev = Event::new(topics::PANE_OUTPUT, json!({ "id": id, "data": data }));
                if out_tx.send(Message::Event(ev)).await.is_err() {
                    break;
                }
            }
            Err(broadcast::error::RecvError::Lagged(_)) => continue,
            Err(broadcast::error::RecvError::Closed) => break,
        }
    }
}

async fn send_resp(out_tx: &mpsc::Sender<Message>, resp: Response) -> bool {
    out_tx.send(Message::Response(resp)).await.is_ok()
}

fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone())
        .map_err(|err| invalid_resp(req.id, format!("invalid params: {err}")))
}

fn invalid_resp(id: u64, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(ErrorCode::InvalidMessage, msg))
}

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::NoSuchPane(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_spawn_command_handles_explicit_empty_and_default() {
        assert_eq!(
            resolve_spawn_command(Some("pwsh".to_owned())).unwrap(),
            "pwsh"
        );
        assert!(resolve_spawn_command(Some("   ".to_owned())).is_err());
        let shell = resolve_spawn_command(None).unwrap();
        assert!(!shell.trim().is_empty());
    }

    #[test]
    fn resolve_spawn_cwd_uses_orchestrator_worktree() {
        use crate::store::orchestrator::NewOrchestrator;

        let store = Store::open_in_memory().unwrap();
        let proj = store.insert_project("/tmp/repo", "repo").unwrap();
        let orch = store
            .insert_orchestrator(NewOrchestrator {
                project_id: proj.id,
                number: 1,
                slug: Some("demo"),
                agent: "agy",
                worktree_path: Some("/tmp/wt-demo"),
                branch: None,
            })
            .unwrap();
        let cwd = resolve_spawn_cwd(&store, Some(orch.id), None).unwrap();
        assert_eq!(cwd, PathBuf::from("/tmp/wt-demo"));
    }

    #[test]
    fn resolve_spawn_cwd_rejects_nonexistent_directory() {
        let store = Store::open_in_memory().unwrap();
        let missing = std::env::temp_dir().join("pandora-nonexistent-cwd-test-xyz");
        let err = resolve_spawn_cwd(&store, None, Some(missing)).unwrap_err();
        assert!(
            err.contains("working directory does not exist:"),
            "unexpected error: {err}"
        );
    }
}
