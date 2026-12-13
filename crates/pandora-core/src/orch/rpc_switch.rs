use pandora_proto::{Request, Response};
use serde::Deserialize;
use serde_json::json;

use super::rpc::{map_core_error, parse_params, to_json_resp};
use super::switch;
use crate::server::CoreState;
use crate::CoreError;

#[derive(Deserialize)]
struct SwitchAgentParams {
    orchestrator_id: i64,
    agent: String,
    timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
struct OrchIdParams {
    orchestrator_id: i64,
}

pub(super) async fn dispatch(state: &CoreState, req: &Request) -> Option<Response> {
    let resp = match req.method.as_str() {
        "orch.switch_agent" => handle_orch_switch_agent(state, req).await,
        "orch.switch_cancel" => handle_orch_switch_cancel(state, req),
        "orch.handoff_ready" => handle_orch_handoff_ready(state, req),
        "orch.history" => handle_orch_history(state, req),
        _ => return None,
    };
    Some(resp)
}

async fn handle_orch_switch_agent(state: &CoreState, req: &Request) -> Response {
    let p: SwitchAgentParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let timeout_secs = p.timeout_secs.unwrap_or(300);
    match switch::switch_agent(state, p.orchestrator_id, &p.agent, timeout_secs).await {
        Ok(st) => Response::ok(req.id, json!({ "state": st })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_orch_switch_cancel(state: &CoreState, req: &Request) -> Response {
    let p: OrchIdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match state.handoffs.cancel(p.orchestrator_id) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_orch_handoff_ready(state: &CoreState, req: &Request) -> Response {
    let p: OrchIdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match state.handoffs.mark_ready(p.orchestrator_id) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_orch_history(state: &CoreState, req: &Request) -> Response {
    let p: OrchIdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let res = state
        .store
        .get_orchestrator(p.orchestrator_id)
        .and_then(|opt| {
            opt.ok_or_else(|| {
                CoreError::Invalid(format!("no such orchestrator: {}", p.orchestrator_id))
            })?;
            state.store.list_chat_archives(p.orchestrator_id)
        });
    to_json_resp(req.id, res)
}
