use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;

use crate::chat::ChatService;

#[derive(Deserialize)]
struct HistoryParams {
    pane_id: u64,
}

pub async fn dispatch(
    chat: &ChatService,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "chat.history" => handle_history(chat, req),
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

fn handle_history(chat: &ChatService, req: &Request) -> Response {
    let params: HistoryParams = match serde_json::from_value(req.params.clone()) {
        Ok(p) => p,
        Err(err) => {
            return Response::err(
                req.id,
                ErrorBody::new(ErrorCode::InvalidMessage, format!("invalid params: {err}")),
            );
        }
    };
    match chat.history(params.pane_id) {
        Some(messages) => Response::ok(
            req.id,
            json!({ "mode": "transcript", "messages": messages }),
        ),
        None => Response::ok(req.id, json!({ "mode": "terminal", "messages": [] })),
    }
}
