use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;

use super::{SendAttachment, SessionManager};
use crate::CoreError;

#[derive(Deserialize)]
struct SendParams {
    orchestrator_id: i64,
    text: String,
    #[serde(default)]
    client_message_id: Option<String>,
    #[serde(default)]
    attachments: Vec<SendAttachment>,
}

#[derive(Deserialize)]
struct OrchIdParams {
    orchestrator_id: i64,
}

#[derive(Deserialize)]
struct PermissionParams {
    orchestrator_id: i64,
    request_id: String,
    option_id: Option<String>,
}

#[derive(Deserialize)]
struct SetModelParams {
    orchestrator_id: i64,
    model: Option<String>,
    effort: Option<String>,
}

#[derive(Deserialize)]
struct SwitchAgentParams {
    orchestrator_id: i64,
    agent: String,
    model: Option<String>,
    effort: Option<String>,
}

pub async fn dispatch(
    sessions: &SessionManager,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "session.send" => handle_send(sessions, req).await,
        "session.cancel" => handle_cancel(sessions, req).await,
        "session.permission" => handle_permission(sessions, req).await,
        "session.set_model" => handle_set_model(sessions, req).await,
        "session.switch_agent" => handle_switch_agent(sessions, req).await,
        "session.history" => handle_history(sessions, req).await,
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_send(sessions: &SessionManager, req: &Request) -> Response {
    let p: SendParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match sessions
        .send_with_attachments(
            p.orchestrator_id,
            p.text,
            p.client_message_id,
            p.attachments,
        )
        .await
    {
        Ok(item_id) => Response::ok(req.id, json!({ "item_id": item_id })),
        Err(err) => map_err(req.id, err),
    }
}

async fn handle_cancel(sessions: &SessionManager, req: &Request) -> Response {
    let p: OrchIdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match sessions.cancel(p.orchestrator_id).await {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_err(req.id, err),
    }
}

async fn handle_permission(sessions: &SessionManager, req: &Request) -> Response {
    let p: PermissionParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match sessions
        .permission(p.orchestrator_id, &p.request_id, p.option_id.as_deref())
        .await
    {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_err(req.id, err),
    }
}

async fn handle_set_model(sessions: &SessionManager, req: &Request) -> Response {
    let p: SetModelParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match sessions
        .set_model(p.orchestrator_id, p.model.as_deref(), p.effort.as_deref())
        .await
    {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_err(req.id, err),
    }
}

async fn handle_switch_agent(sessions: &SessionManager, req: &Request) -> Response {
    let p: SwitchAgentParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match sessions
        .switch_agent(
            p.orchestrator_id,
            &p.agent,
            p.model.as_deref(),
            p.effort.as_deref(),
        )
        .await
    {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_err(req.id, err),
    }
}

async fn handle_history(sessions: &SessionManager, req: &Request) -> Response {
    let p: OrchIdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match sessions.history(p.orchestrator_id).await {
        Ok(hist) => match serde_json::to_value(hist) {
            Ok(v) => Response::ok(req.id, v),
            Err(e) => Response::err(req.id, ErrorBody::new(ErrorCode::Internal, e.to_string())),
        },
        Err(err) => map_err(req.id, err),
    }
}

fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone()).map_err(|err| {
        Response::err(
            req.id,
            ErrorBody::new(ErrorCode::InvalidMessage, format!("invalid params: {err}")),
        )
    })
}

fn map_err(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) | CoreError::NoSuchPane(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}
