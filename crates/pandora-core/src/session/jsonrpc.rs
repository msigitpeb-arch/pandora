use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot};

const MAX_LINE_BYTES: usize = 8 * 1024 * 1024;
const WRITE_QUEUE_CAP: usize = 128;
const INCOMING_QUEUE_CAP: usize = 256;

#[derive(Debug, Clone)]
pub struct JsonRpcError {
    pub code: i64,
    pub message: String,
}

impl std::fmt::Display for JsonRpcError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "json-rpc error {}: {}", self.code, self.message)
    }
}

impl std::error::Error for JsonRpcError {}

#[derive(Debug, Clone)]
pub enum IncomingMessage {
    Request {
        id: Value,
        method: String,
        params: Value,
    },
    Notification {
        method: String,
        params: Value,
    },
}

type PendingMap = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, JsonRpcError>>>>>;

#[derive(Clone)]
pub struct JsonRpcClient {
    writer_tx: mpsc::Sender<String>,
    pending: PendingMap,
    next_id: Arc<AtomicU64>,
}

impl JsonRpcClient {
    pub fn new<R, W>(reader: R, writer: W) -> (Self, mpsc::Receiver<IncomingMessage>)
    where
        R: AsyncRead + Unpin + Send + 'static,
        W: AsyncWrite + Unpin + Send + 'static,
    {
        let (writer_tx, writer_rx) = mpsc::channel(WRITE_QUEUE_CAP);
        let (in_tx, in_rx) = mpsc::channel(INCOMING_QUEUE_CAP);
        let pending = Arc::new(Mutex::new(HashMap::new()));
        tokio::spawn(write_loop(writer, writer_rx));
        tokio::spawn(read_loop(reader, Arc::clone(&pending), in_tx));
        let client = Self {
            writer_tx,
            pending,
            next_id: Arc::new(AtomicU64::new(1)),
        };
        (client, in_rx)
    }

    pub async fn request(&self, method: &str, params: Value) -> Result<Value, JsonRpcError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        {
            let mut guard = self
                .pending
                .lock()
                .map_err(|_| internal_err("lock poisoned"))?;
            guard.insert(id, tx);
        }
        let line = serialize_line(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        }))?;
        if self.writer_tx.send(line).await.is_err() {
            if let Ok(mut guard) = self.pending.lock() {
                guard.remove(&id);
            }
            return Err(internal_err("json-rpc writer closed"));
        }
        rx.await
            .map_err(|_| internal_err("json-rpc connection closed"))?
    }

    pub async fn notify(&self, method: &str, params: Value) -> Result<(), JsonRpcError> {
        let line = serialize_line(&json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params,
        }))?;
        self.writer_tx
            .send(line)
            .await
            .map_err(|_| internal_err("json-rpc writer closed"))
    }

    pub async fn respond_ok(&self, id: Value, result: Value) -> Result<(), JsonRpcError> {
        let line = serialize_line(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": result,
        }))?;
        self.writer_tx
            .send(line)
            .await
            .map_err(|_| internal_err("json-rpc writer closed"))
    }

    pub async fn respond_err(
        &self,
        id: Value,
        code: i64,
        message: &str,
    ) -> Result<(), JsonRpcError> {
        let line = serialize_line(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": code, "message": message },
        }))?;
        self.writer_tx
            .send(line)
            .await
            .map_err(|_| internal_err("json-rpc writer closed"))
    }
}

fn serialize_line(val: &Value) -> Result<String, JsonRpcError> {
    let mut s = serde_json::to_string(val).map_err(|e| internal_err(&e.to_string()))?;
    s.push('\n');
    Ok(s)
}

fn internal_err(msg: &str) -> JsonRpcError {
    JsonRpcError {
        code: -32603,
        message: msg.to_owned(),
    }
}

async fn write_loop<W: AsyncWrite + Unpin>(mut writer: W, mut rx: mpsc::Receiver<String>) {
    while let Some(line) = rx.recv().await {
        if writer.write_all(line.as_bytes()).await.is_err() {
            break;
        }
        if writer.flush().await.is_err() {
            break;
        }
    }
}

async fn read_loop<R: AsyncRead + Unpin>(
    reader: R,
    pending: PendingMap,
    in_tx: mpsc::Sender<IncomingMessage>,
) {
    let mut buf_reader = BufReader::new(reader);
    loop {
        match read_bounded_line(&mut buf_reader).await {
            Ok(Some(line)) => {
                if !line.trim().is_empty() {
                    handle_line(&line, &pending, &in_tx).await;
                }
            }
            Ok(None) => break,
            Err(err) => {
                tracing::warn!(error = %err, "json-rpc read error");
                break;
            }
        }
    }
    fail_all_pending(&pending);
}

async fn read_bounded_line<R: AsyncRead + Unpin>(
    reader: &mut BufReader<R>,
) -> std::io::Result<Option<String>> {
    let mut buf = Vec::new();
    let mut oversized = false;
    loop {
        let avail = reader.fill_buf().await?;
        if avail.is_empty() {
            return finish_eof(buf, oversized);
        }
        if let Some(pos) = avail.iter().position(|&b| b == b'\n') {
            if !oversized && buf.len() + pos <= MAX_LINE_BYTES {
                buf.extend_from_slice(&avail[..pos]);
            } else {
                oversized = true;
            }
            reader.consume(pos + 1);
            if oversized {
                tracing::warn!("json-rpc line exceeded 8 MiB limit, skipping");
                return Ok(Some(String::new()));
            }
            return Ok(Some(String::from_utf8_lossy(&buf).into_owned()));
        }
        let len = avail.len();
        if !oversized && buf.len() + len <= MAX_LINE_BYTES {
            buf.extend_from_slice(avail);
        } else {
            oversized = true;
            buf.clear();
        }
        reader.consume(len);
    }
}

fn finish_eof(buf: Vec<u8>, oversized: bool) -> std::io::Result<Option<String>> {
    if buf.is_empty() && !oversized {
        Ok(None)
    } else if oversized {
        tracing::warn!("json-rpc trailing line exceeded 8 MiB limit, skipping");
        Ok(None)
    } else {
        Ok(Some(String::from_utf8_lossy(&buf).into_owned()))
    }
}

async fn handle_line(line: &str, pending: &PendingMap, in_tx: &mpsc::Sender<IncomingMessage>) {
    let val: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(err) => {
            tracing::warn!(error = %err, "skipping malformed json-rpc line");
            return;
        }
    };
    let method = val
        .get("method")
        .and_then(|v| v.as_str())
        .map(str::to_owned);
    let id = val.get("id").cloned();
    match (method, id) {
        (Some(method), Some(id)) => {
            let params = val.get("params").cloned().unwrap_or(Value::Null);
            let _ = in_tx
                .send(IncomingMessage::Request { id, method, params })
                .await;
        }
        (Some(method), None) => {
            let params = val.get("params").cloned().unwrap_or(Value::Null);
            let _ = in_tx
                .send(IncomingMessage::Notification { method, params })
                .await;
        }
        (None, Some(id)) => resolve_response(id, &val, pending),
        (None, None) => tracing::warn!("skipping json-rpc message without method or id"),
    }
}

fn resolve_response(id: Value, val: &Value, pending: &PendingMap) {
    let Some(num_id) = id.as_u64() else {
        return;
    };
    let sender = pending.lock().ok().and_then(|mut g| g.remove(&num_id));
    let Some(tx) = sender else {
        return;
    };
    if let Some(err) = val.get("error") {
        let code = err.get("code").and_then(|c| c.as_i64()).unwrap_or(-32603);
        let message = err
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("unknown error")
            .to_owned();
        let _ = tx.send(Err(JsonRpcError { code, message }));
    } else {
        let result = val.get("result").cloned().unwrap_or(Value::Null);
        let _ = tx.send(Ok(result));
    }
}

fn fail_all_pending(pending: &PendingMap) {
    if let Ok(mut guard) = pending.lock() {
        for (_, tx) in guard.drain() {
            let _ = tx.send(Err(internal_err("json-rpc connection closed")));
        }
    }
}
