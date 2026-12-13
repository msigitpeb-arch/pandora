use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use pandora_proto::{
    default_endpoint, Connection, Event, Message, ReadHalf, Request, Response, WriteHalf,
};
use serde_json::{json, Value};
use tokio::sync::{oneshot, Mutex};
use tokio::task::JoinHandle;
use tokio::time::timeout;

use crate::core_launch;

const RPC_TIMEOUT: Duration = Duration::from_secs(15);

pub type EventSink = Arc<dyn Fn(Event) + Send + Sync>;

struct ActiveConn {
    writer: Arc<Mutex<WriteHalf>>,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Response>>>>,
    reader_task: JoinHandle<()>,
}

pub struct CoreBridge {
    endpoint_override: Option<String>,
    connect_lock: Mutex<()>,
    active: Arc<Mutex<Option<ActiveConn>>>,
    next_id: AtomicU64,
}

impl Default for CoreBridge {
    fn default() -> Self {
        Self::new(None)
    }
}

impl CoreBridge {
    pub fn new(endpoint_override: Option<String>) -> Self {
        Self {
            endpoint_override,
            connect_lock: Mutex::new(()),
            active: Arc::new(Mutex::new(None)),
            next_id: AtomicU64::new(1),
        }
    }

    fn resolve_endpoint(&self) -> Result<String, String> {
        match &self.endpoint_override {
            Some(ep) => Ok(ep.clone()),
            None => default_endpoint().map_err(|e| e.to_string()),
        }
    }

    pub async fn ensure_connected(&self, sink: EventSink) -> Result<(), String> {
        if self.active.lock().await.is_some() {
            return Ok(());
        }
        let _guard = self.connect_lock.lock().await;
        if self.active.lock().await.is_some() {
            return Ok(());
        }
        let endpoint = self.resolve_endpoint()?;
        let conn = core_launch::connect_or_start(&endpoint).await?;
        self.install_connection(conn, sink).await?;
        self.send_subscribe().await
    }

    pub async fn reconnect(&self, sink: EventSink) -> Result<(), String> {
        let _guard = self.connect_lock.lock().await;
        self.disconnect_locked().await;
        let endpoint = self.resolve_endpoint()?;
        let conn = core_launch::wait_for_core(&endpoint).await?;
        self.install_connection(conn, sink).await?;
        self.send_subscribe().await
    }

    async fn install_connection(&self, conn: Connection, sink: EventSink) -> Result<(), String> {
        let (reader, writer) = conn.split();
        let writer = Arc::new(Mutex::new(writer));
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let active_ref = Arc::clone(&self.active);
        let pending_ref = Arc::clone(&pending);
        let reader_task = tokio::spawn(async move {
            run_reader(reader, pending_ref, sink, active_ref).await;
        });
        *self.active.lock().await = Some(ActiveConn {
            writer,
            pending,
            reader_task,
        });
        Ok(())
    }

    async fn send_subscribe(&self) -> Result<(), String> {
        let _ = self.raw_call("subscribe", json!({ "topics": [] })).await?;
        Ok(())
    }

    pub async fn call(
        &self,
        method: &str,
        params: Value,
        sink: EventSink,
    ) -> Result<Value, String> {
        self.ensure_connected(sink).await?;
        self.raw_call(method, params).await
    }

    pub async fn disconnect(&self) {
        let _guard = self.connect_lock.lock().await;
        self.disconnect_locked().await;
    }

    async fn disconnect_locked(&self) {
        if let Some(conn) = self.active.lock().await.take() {
            conn.reader_task.abort();
            conn.pending.lock().await.clear();
        }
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
        let resp = match timeout(RPC_TIMEOUT, rx).await {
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

async fn run_reader(
    mut reader: ReadHalf,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Response>>>>,
    sink: EventSink,
    active: Arc<Mutex<Option<ActiveConn>>>,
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
    let _ = active.lock().await.take();
    sink(Event::new("core_disconnected", json!({})));
}

#[cfg(test)]
mod tests {
    use pandora_proto::{listen, Message, Response};
    use tokio::sync::mpsc;

    use super::*;

    fn test_endpoint(suffix: &str) -> String {
        if cfg!(windows) {
            format!("pandora-app-test-{}-{suffix}", std::process::id())
        } else {
            std::env::temp_dir()
                .join(format!(
                    "pandora-app-test-{}-{suffix}.sock",
                    std::process::id()
                ))
                .to_string_lossy()
                .into_owned()
        }
    }

    #[tokio::test]
    async fn bridge_calls_rpc_and_forwards_events() {
        let ep = test_endpoint("rpc");
        let listener = listen(&ep).await.unwrap();
        let server = tokio::spawn(async move {
            let mut conn = listener.accept().await.unwrap();
            let sub = match conn.recv().await.unwrap().unwrap() {
                Message::Request(r) => r,
                _ => panic!("expected subscribe"),
            };
            assert_eq!(sub.method, "subscribe");
            conn.send(&Message::Response(Response::ok(
                sub.id,
                json!({ "ok": true }),
            )))
            .await
            .unwrap();

            let ping = match conn.recv().await.unwrap().unwrap() {
                Message::Request(r) => r,
                _ => panic!("expected ping"),
            };
            assert_eq!(ping.method, "ping");
            conn.send(&Message::Event(Event::new(
                "status_changed",
                json!({ "pane_id": 1, "state": "idle" }),
            )))
            .await
            .unwrap();
            conn.send(&Message::Response(Response::ok(
                ping.id,
                json!({ "pong": true }),
            )))
            .await
            .unwrap();
        });

        let bridge = CoreBridge::new(Some(ep));
        let (tx, mut rx) = mpsc::unbounded_channel();
        let sink: EventSink = Arc::new(move |ev| {
            let _ = tx.send(ev);
        });
        let res = bridge.call("ping", json!({}), sink).await.unwrap();
        assert_eq!(res, json!({ "pong": true }));
        let ev = rx.recv().await.unwrap();
        assert_eq!(ev.topic, "status_changed");
        bridge.disconnect().await;
        server.await.unwrap();
    }
}
