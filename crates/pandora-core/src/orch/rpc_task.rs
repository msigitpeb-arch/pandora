use pandora_proto::{Request, Response};
use serde::Deserialize;
use serde_json::{json, Value};

use super::rpc::{map_core_error, parse_params, to_json_resp};
use super::{chat_dispatch, inbox, tasks};
use crate::server::CoreState;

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
    open_in: Option<String>,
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

pub(super) async fn dispatch(state: &CoreState, req: &Request) -> Option<Response> {
    let resp = match req.method.as_str() {
        "task.create" => handle_task_create(state, req),
        "task.list" => handle_task_list(state, req),
        "task.set_status" => handle_task_set_status(state, req),
        "task.dispatch" => handle_task_dispatch(state, req).await,
        "worker.list" => handle_worker_list(state, req),
        "inbox.post" => handle_inbox_post(state, req),
        "inbox.list" => handle_inbox_list(state, req),
        "inbox.mark_read" => handle_inbox_mark_read(state, req),
        _ => return None,
    };
    Some(resp)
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

fn handle_worker_list(state: &CoreState, req: &Request) -> Response {
    let p: ListTasksParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    to_json_resp(req.id, tasks::list_workers(&state.store, p.orchestrator_id))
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
    let res = match p.open_in.as_deref().unwrap_or("terminal") {
        "terminal" => tasks::dispatch_task(state, p.task_id, p.agent.as_deref()).await,
        "chat" => chat_dispatch::dispatch_chat_task(state, p.task_id, p.agent.as_deref()).await,
        other => Err(crate::CoreError::Invalid(format!(
            "invalid open_in '{other}': expected 'terminal' or 'chat'"
        ))),
    };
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
