use std::time::Duration;

use pandora_proto::{default_endpoint, Message, ProtoError, Request};
use serde_json::Value;

const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug)]
pub enum CliError {
    Usage(String),
    NotRunning,
    Core(String),
}

impl CliError {
    pub fn code(&self) -> u8 {
        match self {
            Self::Core(_) => 1,
            Self::Usage(_) => 2,
            Self::NotRunning => 3,
        }
    }

    pub fn message(&self) -> &str {
        match self {
            Self::Usage(msg) | Self::Core(msg) => msg,
            Self::NotRunning => "core tidak berjalan",
        }
    }
}

pub async fn call(method: &str, params: Value) -> Result<Value, CliError> {
    let endpoint = default_endpoint().map_err(|e| CliError::Core(e.to_string()))?;
    tokio::time::timeout(REQUEST_TIMEOUT, send_and_recv(&endpoint, method, params))
        .await
        .map_err(|_| CliError::Core("request timeout (10s)".into()))?
}

async fn send_and_recv(endpoint: &str, method: &str, params: Value) -> Result<Value, CliError> {
    let mut conn = pandora_proto::connect(endpoint)
        .await
        .map_err(map_connect_err)?;
    let req = Request::new(1, method, params);
    conn.send(&Message::Request(req))
        .await
        .map_err(|e| CliError::Core(e.to_string()))?;
    loop {
        match conn.recv().await {
            Ok(Some(Message::Response(resp))) => {
                if let Some(err) = resp.error {
                    return Err(CliError::Core(err.message));
                }
                return Ok(resp.result.unwrap_or(Value::Null));
            }
            Ok(Some(Message::Event(_))) => continue,
            Ok(Some(Message::Request(_))) => {
                return Err(CliError::Core("unexpected request from core".into()));
            }
            Ok(None) => return Err(CliError::Core("koneksi ditutup oleh core".into())),
            Err(e) => return Err(CliError::Core(e.to_string())),
        }
    }
}

pub async fn connect_and_subscribe(
    topics: &[String],
    orch: Option<i64>,
) -> Result<pandora_proto::Connection, CliError> {
    let endpoint = default_endpoint().map_err(|e| CliError::Core(e.to_string()))?;
    tokio::time::timeout(REQUEST_TIMEOUT, subscribe_conn(&endpoint, topics, orch))
        .await
        .map_err(|_| CliError::Core("request timeout (10s)".into()))?
}

async fn subscribe_conn(
    endpoint: &str,
    topics: &[String],
    orch: Option<i64>,
) -> Result<pandora_proto::Connection, CliError> {
    let mut conn = pandora_proto::connect(endpoint)
        .await
        .map_err(map_connect_err)?;
    let mut params = serde_json::json!({ "topics": topics });
    if let Some(orch_id) = orch {
        params["orchestrator_id"] = serde_json::json!(orch_id);
    }
    let req = Request::new(1, "subscribe", params);
    conn.send(&Message::Request(req))
        .await
        .map_err(|e| CliError::Core(e.to_string()))?;
    loop {
        match conn.recv().await {
            Ok(Some(Message::Response(resp))) => {
                if let Some(err) = resp.error {
                    return Err(CliError::Core(err.message));
                }
                return Ok(conn);
            }
            Ok(Some(Message::Event(_))) => continue,
            Ok(Some(Message::Request(_))) => {
                return Err(CliError::Core("unexpected request from core".into()));
            }
            Ok(None) => return Err(CliError::Core("koneksi ditutup oleh core".into())),
            Err(e) => return Err(CliError::Core(e.to_string())),
        }
    }
}

fn map_connect_err(err: ProtoError) -> CliError {
    match err {
        ProtoError::Io(_) => CliError::NotRunning,
        other => CliError::Core(other.to_string()),
    }
}
