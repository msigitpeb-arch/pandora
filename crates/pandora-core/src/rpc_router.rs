use std::collections::HashMap;
use std::time::SystemTime;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde_json::json;
use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;

use crate::events::EventFilter;
use crate::server::{CoreState, Exit};
use crate::{
    orch, rpc_agent, rpc_attach, rpc_chat, rpc_events, rpc_fs, rpc_git, rpc_hook, rpc_kv, rpc_pane,
    rpc_preflight, rpc_project, rpc_skills, session,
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
    Fs,
    Git,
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
    ("fs", Route::Fs),
    ("git", Route::Git),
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
            return handle_orch_remove(state, req, out_tx).await;
        }
        return rpc_project::dispatch(&state.store, &state.data_dir, &state.events, req, out_tx)
            .await;
    }
    None
}

async fn handle_orch_remove(
    state: &CoreState,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let id = req.params.get("id").and_then(|v| v.as_i64());
    let orch = id.and_then(|orch_id| state.store.get_orchestrator(orch_id).ok().flatten());
    let wt_shared = orch
        .as_ref()
        .is_some_and(|o| has_sibling_root_with_path(state, o));
    if let Some(orch_id) = id {
        if let Ok(children) = state.store.list_child_orchestrators(orch_id) {
            for child in children {
                state.sessions.stop_orchestrator(child.id).await;
            }
        }
        state.sessions.stop_orchestrator(orch_id).await;
        if orch.as_ref().is_some_and(|o| o.parent_id.is_none()) && !wt_shared {
            stop_worktree_panes(state, orch_id).await;
        }
    }
    let keep =
        rpc_project::dispatch(&state.store, &state.data_dir, &state.events, req, out_tx).await;
    if let (Some(orch_id), Some(o)) = (id, orch) {
        if o.parent_id.is_none() && !wt_shared {
            if let Some(wt) = o.worktree_path {
                if matches!(state.store.get_orchestrator(orch_id), Ok(None)) {
                    state.fs_watch.remove_path(std::path::Path::new(&wt));
                }
            }
        }
    }
    keep
}

fn has_sibling_root_with_path(
    state: &CoreState,
    target: &crate::store::orchestrator::Orchestrator,
) -> bool {
    let Some(wt) = target.worktree_path.as_deref() else {
        return false;
    };
    let Ok(orches) = state.store.list_orchestrators(target.project_id) else {
        return false;
    };
    orches.iter().any(|o| {
        o.id != target.id && o.parent_id.is_none() && o.worktree_path.as_deref() == Some(wt)
    })
}

async fn stop_project_orchestrators(state: &CoreState, req: &Request) {
    let Some(project_id) = req.params.get("id").and_then(|v| v.as_i64()) else {
        return;
    };
    let Ok(orches) = state.store.list_orchestrators(project_id) else {
        return;
    };
    for orch in orches {
        state.sessions.stop_orchestrator(orch.id).await;
        stop_worktree_panes(state, orch.id).await;
        if let Some(wt) = orch.worktree_path {
            state.fs_watch.remove_path(std::path::Path::new(&wt));
        }
    }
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
            if req.method == "project.remove" {
                stop_project_orchestrators(state, req).await;
            }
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
        Route::Fs => rpc_fs::dispatch(&state.store, &state.fs_watch, req, out_tx).await,
        Route::Git => rpc_git::dispatch(&state.store, &state.events, req, out_tx).await,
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
#[path = "rpc_router_tests.rs"]
mod tests;
