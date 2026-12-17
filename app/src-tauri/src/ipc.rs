use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Weak};
use std::time::Duration;

use pandora_proto::{
    default_endpoint, Connection, Event, Message, ReadHalf, Request, Response, WriteHalf,
};
use serde_json::{json, Value};
use tokio::sync::{oneshot, watch, Mutex};
use tokio::task::JoinHandle;
use tokio::time::timeout;

use crate::core_launch;
use crate::recovery::{
    sleep_or_shutdown, Backoff, RecoveryController, DEFAULT_INITIAL_BACKOFF, DEFAULT_MAX_BACKOFF,
};

const RPC_TIMEOUT: Duration = Duration::from_secs(15);
const MODEL_SYNC_TIMEOUT: Duration = Duration::from_secs(90);

pub(crate) fn rpc_timeout_for(method: &str) -> Duration {
    match method {
        "agent.refresh_models" => MODEL_SYNC_TIMEOUT,
        _ => RPC_TIMEOUT,
    }
}

pub type EventSink = Arc<dyn Fn(Event) + Send + Sync>;
pub(crate) type ConnectFuture = Pin<Box<dyn Future<Output = Result<Connection, String>> + Send>>;
pub(crate) type ConnectFn = Arc<dyn Fn(String) -> ConnectFuture + Send + Sync>;

struct ActiveConn {
    writer: Arc<Mutex<WriteHalf>>,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Response>>>>,
    reader_task: JoinHandle<()>,
}

struct BridgeInner {
    endpoint_override: Option<String>,
    connect_lock: Mutex<()>,
    active: Arc<Mutex<Option<ActiveConn>>>,
    next_id: AtomicU64,
    shutdown_sent: AtomicBool,
    recovery: Arc<RecoveryController>,
    backoff_initial: Duration,
    backoff_max: Duration,
    connector: ConnectFn,
    waiter: ConnectFn,
}

pub struct CoreBridge {
    inner: Arc<BridgeInner>,
}

impl Default for CoreBridge {
    fn default() -> Self {
        Self::new(None)
    }
}

impl Drop for CoreBridge {
    fn drop(&mut self) {
        self.inner.recovery.shutdown();
    }
}

impl CoreBridge {
    pub fn new(endpoint_override: Option<String>) -> Self {
        let connector: ConnectFn =
            Arc::new(|ep| Box::pin(async move { core_launch::connect_or_start(&ep).await }));
        let waiter: ConnectFn =
            Arc::new(|ep| Box::pin(async move { core_launch::wait_for_core(&ep).await }));
        Self::build(
            endpoint_override,
            DEFAULT_INITIAL_BACKOFF,
            DEFAULT_MAX_BACKOFF,
            connector,
            waiter,
        )
    }

    #[cfg(test)]
    pub(crate) fn with_connectors(
        endpoint_override: Option<String>,
        backoff_initial: Duration,
        backoff_max: Duration,
        connector: ConnectFn,
        waiter: ConnectFn,
    ) -> Self {
        Self::build(
            endpoint_override,
            backoff_initial,
            backoff_max,
            connector,
            waiter,
        )
    }

    fn build(
        endpoint_override: Option<String>,
        backoff_initial: Duration,
        backoff_max: Duration,
        connector: ConnectFn,
        waiter: ConnectFn,
    ) -> Self {
        Self {
            inner: Arc::new(BridgeInner {
                endpoint_override,
                connect_lock: Mutex::new(()),
                active: Arc::new(Mutex::new(None)),
                next_id: AtomicU64::new(1),
                shutdown_sent: AtomicBool::new(false),
                recovery: Arc::new(RecoveryController::new()),
                backoff_initial,
                backoff_max,
                connector,
                waiter,
            }),
        }
    }

    #[cfg(test)]
    pub fn shutdown(&self) {
        self.inner.recovery.shutdown();
    }

    pub async fn shutdown_core(&self) {
        if self.inner.shutdown_sent.swap(true, Ordering::SeqCst) {
            self.inner.recovery.shutdown();
            return;
        }
        self.inner.recovery.shutdown();
        if self.inner.active.lock().await.is_some() {
            // Best-effort: abaikan error/timeout saat app sedang ditutup.
            let _ = timeout(
                Duration::from_millis(500),
                self.inner.raw_call("shutdown", json!({})),
            )
            .await;
            self.inner.clear_active_connection().await;
        }
    }

    pub async fn ensure_connected(&self, sink: EventSink) -> Result<(), String> {
        if self.inner.recovery.is_shutting_down() {
            return Err("aplikasi sedang ditutup".into());
        }
        if self.inner.active.lock().await.is_some() {
            return Ok(());
        }
        let _guard = self.inner.connect_lock.lock().await;
        if self.inner.recovery.is_shutting_down() {
            return Err("aplikasi sedang ditutup".into());
        }
        if self.inner.active.lock().await.is_some() {
            return Ok(());
        }
        let endpoint = self.inner.resolve_endpoint()?;
        let conn = (self.inner.connector)(endpoint).await?;
        self.inner.install_and_subscribe(conn, sink).await
    }

    pub async fn reconnect(&self, sink: EventSink) -> Result<(), String> {
        if self.inner.recovery.is_shutting_down() {
            return Err("aplikasi sedang ditutup".into());
        }
        let _guard = self.inner.connect_lock.lock().await;
        if self.inner.recovery.is_shutting_down() {
            return Err("aplikasi sedang ditutup".into());
        }
        self.inner.disconnect_locked().await;
        let endpoint = self.inner.resolve_endpoint()?;
        let conn = (self.inner.waiter)(endpoint).await?;
        self.inner.install_and_subscribe(conn, sink).await
    }

    pub async fn call(
        &self,
        method: &str,
        params: Value,
        sink: EventSink,
    ) -> Result<Value, String> {
        self.ensure_connected(sink).await?;
        self.inner.raw_call(method, params).await
    }

    pub async fn disconnect(&self) {
        let _guard = self.inner.connect_lock.lock().await;
        self.inner.disconnect_locked().await;
    }
}

impl BridgeInner {
    fn resolve_endpoint(&self) -> Result<String, String> {
        match &self.endpoint_override {
            Some(ep) => Ok(ep.clone()),
            None => default_endpoint().map_err(|e| e.to_string()),
        }
    }

    async fn install_and_subscribe(
        self: &Arc<Self>,
        conn: Connection,
        sink: EventSink,
    ) -> Result<(), String> {
        self.install_connection(conn, Arc::clone(&sink)).await?;
        if let Err(err) = self.send_subscribe(&sink).await {
            self.clear_active_connection().await;
            return Err(err);
        }
        Ok(())
    }

    async fn install_connection(
        self: &Arc<Self>,
        conn: Connection,
        sink: EventSink,
    ) -> Result<(), String> {
        let (reader, writer) = conn.split();
        let writer = Arc::new(Mutex::new(writer));
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let inner_ref = Arc::downgrade(self);
        let pending_ref = Arc::clone(&pending);
        let reader_task = tokio::spawn(async move {
            run_reader(reader, pending_ref, sink, inner_ref).await;
        });
        *self.active.lock().await = Some(ActiveConn {
            writer,
            pending,
            reader_task,
        });
        Ok(())
    }

    async fn send_subscribe(&self, sink: &EventSink) -> Result<(), String> {
        let res = self.raw_call("subscribe", json!({ "topics": [] })).await?;
        if let Some(last_start) = res.get("last_core_start").filter(|v| !v.is_null()) {
            sink(Event::new("core_started", last_start.clone()));
        }
        Ok(())
    }

    async fn disconnect_locked(&self) {
        self.recovery.cancel();
        self.clear_active_connection().await;
    }

    async fn clear_active_connection(&self) {
        if let Some(conn) = self.active.lock().await.take() {
            conn.reader_task.abort();
            conn.pending.lock().await.clear();
        }
    }

    fn spawn_recovery(self: &Arc<Self>, sink: EventSink) {
        let inner = Arc::clone(self);
        self.recovery.try_spawn(move |mut shutdown_rx| async move {
            run_recovery(inner, sink, &mut shutdown_rx).await;
        });
    }

    async fn raw_call(&self, method: &str, params: Value) -> Result<Value, String> {
        let (writer, pending) = {
            let guard = self.active.lock().await;
            let conn = guard
                .as_ref()
                .ok_or_else(|| "koneksi ke pandora-core terputus".to_owned())?;
            (Arc::clone(&conn.writer), Arc::clone(&conn.pending))
        };
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        pending.lock().await.insert(id, tx);
        let req = Request::new(id, method, params);
        if let Err(err) = writer.lock().await.send(&Message::Request(req)).await {
            pending.lock().await.remove(&id);
            return Err(err.to_string());
        }
        let resp = match timeout(rpc_timeout_for(method), rx).await {
            Ok(Ok(r)) => r,
            Ok(Err(_)) => return Err("koneksi ke pandora-core ditutup".into()),
            Err(_) => {
                pending.lock().await.remove(&id);
                return Err(format!("timeout memanggil {method}"));
            }
        };
        if let Some(err) = resp.error {
            return Err(err.message);
        }
        Ok(resp.result.unwrap_or(Value::Null))
    }
}

enum RecoveryAttempt {
    Connected,
    Retry,
    Cancelled,
}

async fn run_recovery(
    inner: Arc<BridgeInner>,
    sink: EventSink,
    shutdown_rx: &mut watch::Receiver<bool>,
) {
    let mut backoff = Backoff::new(inner.backoff_initial, inner.backoff_max);
    loop {
        let delay = backoff.next_delay();
        if !sleep_or_shutdown(delay, shutdown_rx).await {
            break;
        }
        match try_recover_once(&inner, &sink, shutdown_rx).await {
            RecoveryAttempt::Connected | RecoveryAttempt::Cancelled => break,
            RecoveryAttempt::Retry => continue,
        }
    }
}

async fn try_recover_once(
    inner: &Arc<BridgeInner>,
    sink: &EventSink,
    shutdown_rx: &mut watch::Receiver<bool>,
) -> RecoveryAttempt {
    let _guard = inner.connect_lock.lock().await;
    if inner.recovery.is_shutting_down() || *shutdown_rx.borrow() {
        return RecoveryAttempt::Cancelled;
    }
    if inner.active.lock().await.is_some() {
        return RecoveryAttempt::Connected;
    }
    let Ok(endpoint) = inner.resolve_endpoint() else {
        return RecoveryAttempt::Retry;
    };
    let conn = tokio::select! {
        res = (inner.connector)(endpoint) => match res {
            Ok(c) => c,
            Err(_) => return RecoveryAttempt::Retry,
        },
        _ = shutdown_rx.changed() => return RecoveryAttempt::Cancelled,
    };
    if inner
        .install_and_subscribe(conn, Arc::clone(sink))
        .await
        .is_ok()
    {
        RecoveryAttempt::Connected
    } else {
        RecoveryAttempt::Retry
    }
}

async fn run_reader(
    mut reader: ReadHalf,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Response>>>>,
    sink: EventSink,
    inner: Weak<BridgeInner>,
) {
    loop {
        match reader.recv().await {
            Ok(Some(Message::Response(resp))) => {
                if let Some(tx) = pending.lock().await.remove(&resp.id) {
                    let _ = tx.send(resp);
                }
            }
            Ok(Some(Message::Event(ev))) => sink(ev),
            Ok(Some(Message::Request(_))) => {}
            Ok(None) | Err(_) => break,
        }
    }
    pending.lock().await.clear();
    let Some(inner) = inner.upgrade() else {
        return;
    };
    let mut guard = inner.active.lock().await;
    if !guard
        .as_ref()
        .is_some_and(|c| Arc::ptr_eq(&c.pending, &pending))
    {
        return;
    }
    let _ = guard.take();
    drop(guard);
    if inner.recovery.is_shutting_down() {
        return;
    }
    sink(Event::new("core_disconnected", json!({})));
    inner.spawn_recovery(sink);
}

#[cfg(test)]
#[path = "ipc_tests.rs"]
mod tests;
