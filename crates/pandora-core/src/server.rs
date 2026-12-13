use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use pandora_proto::{
    Connection, ErrorBody, ErrorCode, Event, Listener, Message, ProtoError, ReadHalf, Request,
    Response, WriteHalf,
};
use serde_json::json;
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinHandle;

use crate::agents::Registry;
use crate::pty::PtyManager;
use crate::store::Store;
use crate::{rpc_agent, rpc_kv, rpc_pane, rpc_project, CoreError};

const OUTBOUND_QUEUE_CAP: usize = 256;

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
    pty: PtyManager,
    store: Arc<Store>,
    registry: Arc<Registry>,
    data_dir: PathBuf,
}

impl CoreState {
    pub fn new(
        events: broadcast::Sender<Event>,
        shutdown: watch::Sender<Option<Exit>>,
        pty: PtyManager,
        store: Arc<Store>,
        registry: Arc<Registry>,
        data_dir: PathBuf,
    ) -> Self {
        Self {
            started_at: SystemTime::now(),
            pid: std::process::id(),
            events,
            shutdown,
            pty,
            store,
            registry,
            data_dir,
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
    let (out_tx, out_rx) = mpsc::channel(OUTBOUND_QUEUE_CAP);
    let writer_task = tokio::spawn(write_loop(writer, out_rx));
    let forwarder = tokio::spawn(forward_events(state.events.subscribe(), out_tx.clone()));
    request_loop(reader, out_tx, state).await;
    forwarder.abort();
    let _ = writer_task.await;
}

async fn request_loop(mut reader: ReadHalf, out_tx: mpsc::Sender<Message>, state: Arc<CoreState>) {
    let mut attached: HashMap<u64, JoinHandle<()>> = HashMap::new();
    loop {
        match reader.recv().await {
            Ok(Some(Message::Request(req))) => {
                if !dispatch_request(&state, &out_tx, &req, &mut attached).await {
                    break;
                }
            }
            Ok(Some(_)) => {
                let err = Response::err(
                    0,
                    ErrorBody::new(ErrorCode::InvalidMessage, "expected request message"),
                );
                if out_tx.send(Message::Response(err)).await.is_err() {
                    break;
                }
            }
            Ok(None) => break,
            Err(err) => {
                if send_proto_error(&out_tx, err).await {
                    break;
                }
            }
        }
    }
    for (_, handle) in attached.drain() {
        handle.abort();
    }
}

async fn dispatch_request(
    state: &CoreState,
    out_tx: &mpsc::Sender<Message>,
    req: &Request,
    attached: &mut HashMap<u64, JoinHandle<()>>,
) -> bool {
    if let Some(keep_going) =
        rpc_agent::dispatch(&state.registry, &state.pty, &state.store, req, out_tx).await
    {
        return keep_going;
    }
    if let Some(keep_going) =
        rpc_pane::dispatch(&state.pty, &state.store, req, out_tx, attached).await
    {
        return keep_going;
    }
    if let Some(keep_going) =
        rpc_project::dispatch(&state.store, &state.data_dir, req, out_tx).await
    {
        return keep_going;
    }
    if let Some(keep_going) = rpc_kv::dispatch(&state.store, req, out_tx).await {
        return keep_going;
    }
    let (resp, exit) = handle(state, req);
    if out_tx.send(Message::Response(resp)).await.is_err() {
        return false;
    }
    if let Some(exit) = exit {
        let _ = state.shutdown.send(Some(exit));
        return false;
    }
    true
}

async fn send_proto_error(out_tx: &mpsc::Sender<Message>, err: ProtoError) -> bool {
    let close = matches!(
        err,
        ProtoError::Closed | ProtoError::TooLarge(_) | ProtoError::Io(_)
    );
    let _ = out_tx
        .send(Message::Response(Response::err(0, err.to_body())))
        .await;
    close
}

async fn forward_events(mut rx: broadcast::Receiver<Event>, out_tx: mpsc::Sender<Message>) {
    loop {
        match rx.recv().await {
            Ok(event) => {
                if out_tx.send(Message::Event(event)).await.is_err() {
                    break;
                }
            }
            Err(broadcast::error::RecvError::Lagged(_)) => continue,
            Err(broadcast::error::RecvError::Closed) => break,
        }
    }
}

async fn write_loop(mut writer: WriteHalf, mut out_rx: mpsc::Receiver<Message>) {
    while let Some(msg) = out_rx.recv().await {
        if writer.send(&msg).await.is_err() {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
