use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use pandora_proto::{
    Connection, ErrorBody, ErrorCode, Event, Listener, Message, ProtoError, ReadHalf, Request,
    Response, WriteHalf,
};
use serde_json::json;
use tokio::sync::{broadcast, watch, Mutex};

use crate::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    Shutdown,
    Restart,
}

pub struct CoreState {
    started_at: SystemTime,
    pid: u32,
    events: broadcast::Sender<Event>,
    shutdown: watch::Sender<Option<Exit>>,
}

impl CoreState {
    pub fn new(events: broadcast::Sender<Event>, shutdown: watch::Sender<Option<Exit>>) -> Self {
        Self {
            started_at: SystemTime::now(),
            pid: std::process::id(),
            events,
            shutdown,
        }
    }
}

pub fn handle(state: &CoreState, req: &Request) -> (Response, Option<Exit>) {
    match req.method.as_str() {
        "ping" => (Response::ok(req.id, json!({ "pong": true })), None),
        "status" => (status_response(state, req.id), None),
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
    let started_at = state
        .started_at
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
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
        }),
    )
}

pub async fn serve(
    listener: Listener,
    state: Arc<CoreState>,
    mut shutdown_rx: watch::Receiver<Option<Exit>>,
) -> Result<Exit, CoreError> {
    loop {
        if let Some(exit) = *shutdown_rx.borrow() {
            return Ok(exit);
        }
        tokio::select! {
            changed = shutdown_rx.changed() => {
                if changed.is_err() {
                    return Ok(Exit::Shutdown);
                }
                if let Some(exit) = *shutdown_rx.borrow() {
                    return Ok(exit);
                }
            }
            accepted = listener.accept() => {
                let conn = accepted?;
                let conn_state = Arc::clone(&state);
                tokio::spawn(async move {
                    handle_connection(conn, conn_state).await;
                });
            }
        }
    }
}

async fn handle_connection(conn: Connection, state: Arc<CoreState>) {
    let (reader, writer) = conn.split();
    let writer = Arc::new(Mutex::new(writer));
    let forwarder = tokio::spawn(forward_events(
        state.events.subscribe(),
        Arc::clone(&writer),
    ));
    request_loop(reader, writer, state).await;
    forwarder.abort();
}

async fn request_loop(mut reader: ReadHalf, writer: Arc<Mutex<WriteHalf>>, state: Arc<CoreState>) {
    loop {
        match reader.recv().await {
            Ok(Some(Message::Request(req))) => {
                if !dispatch_request(&state, &writer, &req).await {
                    break;
                }
            }
            Ok(Some(_)) => {
                let err = Response::err(
                    0,
                    ErrorBody::new(ErrorCode::InvalidMessage, "expected request message"),
                );
                if send_msg(&writer, Message::Response(err)).await.is_err() {
                    break;
                }
            }
            Ok(None) => break,
            Err(err) => {
                if send_proto_error(&writer, err).await {
                    break;
                }
            }
        }
    }
}

async fn dispatch_request(
    state: &CoreState,
    writer: &Arc<Mutex<WriteHalf>>,
    req: &Request,
) -> bool {
    let (resp, exit) = handle(state, req);
    if send_msg(writer, Message::Response(resp)).await.is_err() {
        return false;
    }
    if let Some(exit) = exit {
        let _ = state.shutdown.send(Some(exit));
        return false;
    }
    true
}

async fn send_proto_error(writer: &Arc<Mutex<WriteHalf>>, err: ProtoError) -> bool {
    let close = matches!(
        err,
        ProtoError::Closed | ProtoError::TooLarge(_) | ProtoError::Io(_)
    );
    let _ = send_msg(writer, Message::Response(Response::err(0, err.to_body()))).await;
    close
}

async fn forward_events(mut rx: broadcast::Receiver<Event>, writer: Arc<Mutex<WriteHalf>>) {
    loop {
        match rx.recv().await {
            Ok(event) => {
                if send_msg(&writer, Message::Event(event)).await.is_err() {
                    break;
                }
            }
            Err(broadcast::error::RecvError::Lagged(_)) => continue,
            Err(broadcast::error::RecvError::Closed) => break,
        }
    }
}

async fn send_msg(writer: &Arc<Mutex<WriteHalf>>, msg: Message) -> Result<(), ProtoError> {
    let mut guard = writer.lock().await;
    guard.send(&msg).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_state() -> CoreState {
        let (events, _) = broadcast::channel(8);
        let (shutdown, _) = watch::channel(None);
        CoreState::new(events, shutdown)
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
