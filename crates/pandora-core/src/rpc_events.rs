use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::{mpsc, watch};

use crate::events::EventFilter;
use crate::server::CoreState;
use crate::store::Store;
use crate::CoreError;

const DEFAULT_LIMIT: usize = 100;

#[derive(Deserialize)]
struct SubscribeParams {
    #[serde(default)]
    topics: Vec<String>,
    orchestrator_id: Option<i64>,
    pane_id: Option<u64>,
}

#[derive(Deserialize)]
struct ListNotificationParams {
    #[serde(default)]
    unread_only: bool,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct MarkReadParams {
    ids: Vec<i64>,
}

pub async fn dispatch_notification(
    store: &Store,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "notification.list" => handle_list(store, req),
        "notification.mark_read" => handle_mark_read(store, req),
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

pub fn handle_subscribe(
    state: &CoreState,
    req: &Request,
    filter_tx: Option<&watch::Sender<Option<EventFilter>>>,
) -> Response {
    let p: SubscribeParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let filter = match EventFilter::new(p.topics.clone(), p.orchestrator_id, p.pane_id) {
        Ok(f) => f,
        Err(err) => return map_core_error(req.id, err),
    };
    if let Some(tx) = filter_tx {
        let _ = tx.send(Some(filter));
    }
    Response::ok(
        req.id,
        json!({
            "topics": p.topics,
            "last_core_start": {
                "at": state.started_unix(),
                "after_restart": state.after_restart,
            }
        }),
    )
}

pub fn handle_unsubscribe(
    req: &Request,
    filter_tx: Option<&watch::Sender<Option<EventFilter>>>,
) -> Response {
    if let Some(tx) = filter_tx {
        let _ = tx.send(None);
    }
    Response::ok(req.id, json!({ "ok": true }))
}

fn handle_list(store: &Store, req: &Request) -> Response {
    let p: ListNotificationParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let limit = p.limit.unwrap_or(DEFAULT_LIMIT);
    match store.list_notifications(p.unread_only, limit) {
        Ok(items) => match serde_json::to_value(items) {
            Ok(val) => Response::ok(req.id, val),
            Err(err) => map_core_error(req.id, CoreError::Store(err.to_string())),
        },
        Err(err) => map_core_error(req.id, err),
    }
}

fn handle_mark_read(store: &Store, req: &Request) -> Response {
    let p: MarkReadParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    match store.mark_notifications_read(&p.ids) {
        Ok(updated) => Response::ok(req.id, json!({ "updated": updated })),
        Err(err) => map_core_error(req.id, err),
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

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}
