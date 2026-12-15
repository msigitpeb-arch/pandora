use std::collections::HashMap;
use std::time::SystemTime;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde_json::json;
use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;

use crate::events::EventFilter;
use crate::server::{CoreState, Exit};
use crate::{
    orch, rpc_agent, rpc_attach, rpc_chat, rpc_events, rpc_hook, rpc_kv, rpc_pane, rpc_preflight,
    rpc_project, rpc_skills, session,
};

pub async fn dispatch(
    state: &CoreState,
    out_tx: &mpsc::Sender<Message>,
    req: &Request,
    attached: &mut HashMap<u64, JoinHandle<()>>,
) -> bool {
    dispatch_inner(state, out_tx, req, attached, None).await
}

pub async fn dispatch_conn(
    state: &CoreState,
    out_tx: &mpsc::Sender<Message>,
    req: &Request,
    attached: &mut HashMap<u64, JoinHandle<()>>,
    filter_tx: &watch::Sender<Option<EventFilter>>,
) -> bool {
    dispatch_inner(state, out_tx, req, attached, Some(filter_tx)).await
}

async fn dispatch_inner(
    state: &CoreState,
    out_tx: &mpsc::Sender<Message>,
    req: &Request,
    attached: &mut HashMap<u64, JoinHandle<()>>,
    filter_tx: Option<&watch::Sender<Option<EventFilter>>>,
) -> bool {
    if let Some(keep_going) = dispatch_prefixed(state, out_tx, req, attached).await {
        return keep_going;
    }
    let (resp, exit) = handle_with_filter(state, req, filter_tx);
    if out_tx.send(Message::Response(resp)).await.is_err() {
        return false;
    }
    if let Some(exit) = exit {
        let _ = state.shutdown.send(Some(exit));
        return false;
    }
    true
}

#[derive(Clone, Copy)]
enum Route {
    Agent,
    Chat,
    Hook,
    Pane,
    Project,
    Orch,
    Attachment,
    Skill,
    Kv,
    Notification,
    Session,
    Preflight,
}

const ROUTES: &[(&str, Route)] = &[
    ("agent", Route::Agent),
    ("chat", Route::Chat),
    ("hook", Route::Hook),
    ("pane", Route::Pane),
    ("project", Route::Project),
    ("worktree", Route::Project),
    ("orch", Route::Orch),
    ("task", Route::Orch),
    ("worker", Route::Orch),
    ("inbox", Route::Orch),
    ("attachment", Route::Attachment),
    ("skill", Route::Skill),
    ("layout", Route::Kv),
    ("setting", Route::Kv),
    ("notification", Route::Notification),
    ("session", Route::Session),
    ("preflight", Route::Preflight),
];

async fn dispatch_orch(
    state: &CoreState,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
    prefix: &str,
) -> Option<bool> {
    if let Some(keep) = orch::rpc::dispatch(state, req, out_tx).await {
        return Some(keep);
    }
    if prefix == "orch" {
        if req.method == "orch.remove" {
            if let Some(id) = req.params.get("id").and_then(|v| v.as_i64()) {
                state.sessions.stop_orchestrator(id).await;
                stop_worktree_panes(state, id).await;
            }
        }
        return rpc_project::dispatch(&state.store, &state.data_dir, &state.events, req, out_tx)
            .await;
    }
    None
}

async fn stop_worktree_panes(state: &CoreState, orch_id: i64) {
    let Ok(Some(orch)) = state.store.get_orchestrator(orch_id) else {
        return;
    };
    let Some(wt_str) = orch.worktree_path else {
        return;
    };
    if let Ok(killed) = state.pty.remove_in_dir(std::path::Path::new(&wt_str)) {
        if killed > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        }
    }
}

async fn dispatch_agent(
    state: &CoreState,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    rpc_agent::dispatch(
        &state.registry,
        &state.pty,
        &state.status,
        &state.chat,
        &state.store,
        req,
        out_tx,
    )
    .await
}

async fn dispatch_prefixed(
    state: &CoreState,
    out_tx: &mpsc::Sender<Message>,
    req: &Request,
    attached: &mut HashMap<u64, JoinHandle<()>>,
) -> Option<bool> {
    let prefix = req.method.split('.').next().unwrap_or("");
    let route = ROUTES.iter().find(|(p, _)| *p == prefix)?.1;
    match route {
        Route::Agent => dispatch_agent(state, req, out_tx).await,
        Route::Chat => rpc_chat::dispatch(&state.chat, req, out_tx).await,
        Route::Hook => rpc_hook::dispatch(&state.status, &state.data_dir, req, out_tx).await,
        Route::Pane => rpc_pane::dispatch(&state.pty, &state.store, req, out_tx, attached).await,
        Route::Project => {
            rpc_project::dispatch(&state.store, &state.data_dir, &state.events, req, out_tx).await
        }
        Route::Orch => dispatch_orch(state, req, out_tx, prefix).await,
        Route::Attachment => rpc_attach::dispatch(&state.store, &state.data_dir, req, out_tx).await,
        Route::Skill => {
            rpc_skills::dispatch(&state.registry, &state.store, &state.data_dir, req, out_tx).await
        }
        Route::Kv => rpc_kv::dispatch(&state.store, req, out_tx).await,
        Route::Notification => rpc_events::dispatch_notification(&state.store, req, out_tx).await,
        Route::Session => session::rpc::dispatch(&state.sessions, req, out_tx).await,
        Route::Preflight => rpc_preflight::dispatch(req, out_tx).await,
    }
}

pub fn handle(state: &CoreState, req: &Request) -> (Response, Option<Exit>) {
    handle_with_filter(state, req, None)
}

fn handle_with_filter(
    state: &CoreState,
    req: &Request,
    filter_tx: Option<&watch::Sender<Option<EventFilter>>>,
) -> (Response, Option<Exit>) {
    match req.method.as_str() {
        "ping" => (Response::ok(req.id, json!({ "pong": true })), None),
        "status" => (status_response(state, req.id), None),
        "subscribe" => (rpc_events::handle_subscribe(state, req, filter_tx), None),
        "unsubscribe" => (rpc_events::handle_unsubscribe(req, filter_tx), None),
        "shutdown" => (
            Response::ok(req.id, json!({ "ok": true })),
            Some(Exit::Shutdown),
        ),
        "restart" => (
            Response::ok(req.id, json!({ "ok": true })),
            Some(Exit::Restart),
        ),
        _ => (
            Response::err(
                req.id,
                ErrorBody::new(
                    ErrorCode::UnknownMethod,
                    format!("unknown method: {}", req.method),
                ),
            ),
            None,
        ),
    }
}

fn status_response(state: &CoreState, id: u64) -> Response {
    let started_at = state.started_unix();
    let uptime_secs = SystemTime::now()
        .duration_since(state.started_at)
        .unwrap_or_default()
        .as_secs();
    Response::ok(
        id,
        json!({
            "version": env!("CARGO_PKG_VERSION"),
            "pid": state.pid,
            "started_at": started_at,
            "uptime_secs": uptime_secs,
            "data_dir": state.data_dir,
        }),
    )
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tokio::sync::{broadcast, watch};

    use super::*;
    use crate::agents::Registry;
    use crate::pty::PtyManager;
    use crate::store::Store;

    fn test_state() -> CoreState {
        let (events, _) = broadcast::channel(8);
        let (shutdown, _) = watch::channel(None);
        let pty = PtyManager::new(events.clone());
        let store = Arc::new(Store::open_in_memory().unwrap());
        let registry = Arc::new(Registry::builtin().unwrap());
        CoreState::new(events, shutdown, pty, store, registry, std::env::temp_dir())
    }

    #[test]
    fn handle_ping_and_status() {
        let state = test_state();
        let (resp, exit) = handle(&state, &Request::new(1, "ping", json!({})));
        assert!(exit.is_none());
        assert_eq!(resp.id, 1);
        assert_eq!(resp.result, Some(json!({ "pong": true })));

        let (resp, exit) = handle(&state, &Request::new(2, "status", json!({})));
        assert!(exit.is_none());
        let val = resp.result.unwrap();
        assert!(val.get("version").is_some());
        assert!(val.get("pid").is_some());
        assert!(val.get("started_at").is_some());
        assert!(val.get("uptime_secs").is_some());
    }

    #[test]
    fn handle_shutdown_restart_and_unknown() {
        let state = test_state();
        let (resp, exit) = handle(&state, &Request::new(3, "shutdown", json!({})));
        assert_eq!(exit, Some(Exit::Shutdown));
        assert_eq!(resp.result, Some(json!({ "ok": true })));

        let (resp, exit) = handle(&state, &Request::new(4, "restart", json!({})));
        assert_eq!(exit, Some(Exit::Restart));
        assert_eq!(resp.result, Some(json!({ "ok": true })));

        let (resp, exit) = handle(&state, &Request::new(5, "bogus", json!({})));
        assert!(exit.is_none());
        assert_eq!(resp.error.unwrap().code, ErrorCode::UnknownMethod);
    }
}
