use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::SystemTime;

use pandora_proto::{
    Connection, ErrorBody, ErrorCode, Event, Listener, Message, ProtoError, ReadHalf, Response,
    WriteHalf,
};
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinHandle;

use crate::agents::Registry;
use crate::chat::ChatService;
use crate::orch::{SwitchCoordinator, WakeCoordinator};
use crate::pty::PtyManager;
use crate::rpc_router;
use crate::status::StatusTracker;
use crate::store::Store;
use crate::CoreError;

pub use crate::rpc_router::{dispatch, handle};

const OUTBOUND_QUEUE_CAP: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    Shutdown,
    Restart,
}

pub struct CoreState {
    pub(crate) started_at: SystemTime,
    pub(crate) pid: u32,
    pub(crate) events: broadcast::Sender<Event>,
    pub(crate) shutdown: watch::Sender<Option<Exit>>,
    pub(crate) pty: PtyManager,
    pub(crate) status: StatusTracker,
    pub(crate) chat: ChatService,
    pub(crate) wake: WakeCoordinator,
    pub(crate) handoffs: SwitchCoordinator,
    pub(crate) store: Arc<Store>,
    pub(crate) registry: Arc<Registry>,
    pub(crate) data_dir: PathBuf,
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
        let status = StatusTracker::new(pty.clone(), events.clone());
        let chat = ChatService::new(pty.clone(), status.clone(), events.clone());
        let wake = WakeCoordinator::new(
            Arc::clone(&store),
            pty.clone(),
            status.clone(),
            events.clone(),
        );
        Self {
            started_at: SystemTime::now(),
            pid: std::process::id(),
            events,
            shutdown,
            pty,
            status,
            chat,
            wake,
            handoffs: SwitchCoordinator::new(),
            store,
            registry,
            data_dir,
        }
    }

    pub fn pty(&self) -> &PtyManager {
        &self.pty
    }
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
                if !rpc_router::dispatch(&state, &out_tx, &req, &mut attached).await {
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
