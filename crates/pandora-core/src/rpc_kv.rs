use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::store::Store;

#[derive(Deserialize)]
struct NameParams {
    name: String,
}

#[derive(Deserialize)]
struct LayoutSetParams {
    name: String,
    data: Value,
}

#[derive(Deserialize)]
struct KeyParams {
    key: String,
}

#[derive(Deserialize)]
struct SettingSetParams {
    key: String,
    value: Value,
}

pub async fn dispatch(
    store: &Store,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "layout.get" => handle_layout_get(store, req),
        "layout.set" => handle_layout_set(store, req),
        "setting.get" => handle_setting_get(store, req),
        "setting.set" => handle_setting_set(store, req),
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

fn handle_layout_get(store: &Store, req: &Request) -> Response {
    let params: NameParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if params.name.trim().is_empty() {
        return invalid_resp(req.id, "name must not be empty");
    }
    match store.load_layout(&params.name) {
        Ok(layout) => Response::ok(req.id, json!({ "data": layout.map(|l| l.data) })),
        Err(err) => internal_resp(req.id, err.to_string()),
    }
}

fn handle_layout_set(store: &Store, req: &Request) -> Response {
    let params: LayoutSetParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if params.name.trim().is_empty() {
        return invalid_resp(req.id, "name must not be empty");
    }
    match store.save_layout(&params.name, &params.data) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => internal_resp(req.id, err.to_string()),
    }
}

fn handle_setting_get(store: &Store, req: &Request) -> Response {
    let params: KeyParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if params.key.trim().is_empty() {
        return invalid_resp(req.id, "key must not be empty");
    }
    match store.get_setting(&params.key) {
        Ok(value) => Response::ok(req.id, json!({ "value": value })),
        Err(err) => internal_resp(req.id, err.to_string()),
    }
}

fn handle_setting_set(store: &Store, req: &Request) -> Response {
    let params: SettingSetParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if params.key.trim().is_empty() {
        return invalid_resp(req.id, "key must not be empty");
    }
    match store.set_setting(&params.key, &params.value) {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => internal_resp(req.id, err.to_string()),
    }
}

fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone())
        .map_err(|err| invalid_resp(req.id, format!("invalid params: {err}")))
}

fn invalid_resp(id: u64, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(ErrorCode::InvalidMessage, msg))
}

fn internal_resp(id: u64, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(ErrorCode::Internal, msg))
}
