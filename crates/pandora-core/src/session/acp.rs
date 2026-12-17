use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

use serde_json::{json, Value};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::{mpsc, Mutex};

use super::acp_parse::{
    parse_capabilities, parse_permission_request, parse_session_update, AcpConfigIds,
};
use super::adapter::{AdapterEvent, SessionCapabilities, StartInfo};
use super::attachments::{build_acp_prompt_blocks, SendAttachment};
use super::jsonrpc::{IncomingMessage, JsonRpcClient};
use crate::CoreError;

const EVENT_QUEUE_CAP: usize = 256;

#[derive(Clone)]
pub struct AcpAdapter {
    client: JsonRpcClient,
    session_id: String,
    pending_perms: Arc<Mutex<HashMap<String, Value>>>,
    caps: Arc<Mutex<SessionCapabilities>>,
    config_ids: AcpConfigIds,
    supports_image_prompt: bool,
}

impl AcpAdapter {
    pub async fn connect<R, W>(
        reader: R,
        writer: W,
        cwd: &Path,
        saved_session_id: Option<&str>,
    ) -> Result<(Self, StartInfo, mpsc::Receiver<AdapterEvent>), CoreError>
    where
        R: AsyncRead + Unpin + Send + 'static,
        W: AsyncWrite + Unpin + Send + 'static,
    {
        let (client, in_rx) = JsonRpcClient::new(reader, writer);
        let (event_tx, event_rx) = mpsc::channel(EVENT_QUEUE_CAP);
        let pending_perms = Arc::new(Mutex::new(HashMap::new()));
        let loading = Arc::new(AtomicBool::new(false));
        tokio::spawn(incoming_loop(
            client.clone(),
            in_rx,
            event_tx,
            Arc::clone(&pending_perms),
            Arc::clone(&loading),
        ));
        let init = initialize_acp(&client).await?;
        let load_supported = init
            .get("agentCapabilities")
            .and_then(|c| c.get("loadSession"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let supports_image_prompt = init
            .get("agentCapabilities")
            .and_then(|c| c.get("promptCapabilities"))
            .and_then(|p| p.get("image"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let (session_id, caps, config_ids) =
            open_or_load_session(&client, cwd, saved_session_id, load_supported, &loading).await?;
        let adapter = Self {
            client,
            session_id: session_id.clone(),
            pending_perms,
            caps: Arc::new(Mutex::new(caps.clone())),
            config_ids,
            supports_image_prompt,
        };
        let info = StartInfo {
            agent_session_id: Some(session_id),
            capabilities: caps,
        };
        Ok((adapter, info, event_rx))
    }

    pub async fn prompt(&self, text: &str) -> Result<String, CoreError> {
        self.prompt_with_attachments(text, &[]).await
    }

    pub async fn prompt_with_attachments(
        &self,
        text: &str,
        attachments: &[SendAttachment],
    ) -> Result<String, CoreError> {
        let start = Instant::now();
        let prompt_blocks = build_acp_prompt_blocks(text, attachments, self.supports_image_prompt)?;
        let params = json!({
            "sessionId": self.session_id,
            "prompt": prompt_blocks,
        });
        let res = self.client.request("session/prompt", params).await;
        match res {
            Ok(val) => {
                let stop_reason = val
                    .get("stopReason")
                    .and_then(|v| v.as_str())
                    .unwrap_or("end_turn")
                    .to_owned();
                Ok(stop_reason)
            }
            Err(err) => Err(CoreError::Invalid(format!(
                "{} (after {}ms)",
                err,
                start.elapsed().as_millis()
            ))),
        }
    }

    pub async fn cancel(&self) -> Result<(), CoreError> {
        self.client
            .notify("session/cancel", json!({ "sessionId": self.session_id }))
            .await
            .map_err(|e| CoreError::Invalid(e.to_string()))
    }

    pub async fn reply_permission(
        &self,
        request_id: &str,
        option_id: Option<&str>,
    ) -> Result<(), CoreError> {
        let rpc_id = {
            let mut guard = self.pending_perms.lock().await;
            guard.remove(request_id)
        };
        let Some(rpc_id) = rpc_id else {
            return Err(CoreError::Invalid(format!(
                "unknown permission request: {request_id}"
            )));
        };
        let outcome = match option_id {
            Some(opt) => json!({ "outcome": { "outcome": "selected", "optionId": opt } }),
            None => json!({ "outcome": { "outcome": "cancelled" } }),
        };
        self.client
            .respond_ok(rpc_id, outcome)
            .await
            .map_err(|e| CoreError::Invalid(e.to_string()))
    }

    pub async fn set_model(
        &self,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<SessionCapabilities, CoreError> {
        if let Some(m) = model {
            self.apply_model(m).await?;
        }
        if let Some(e) = effort {
            self.apply_effort(e).await?;
        }
        let mut caps = self.caps.lock().await;
        if let Some(m) = model {
            caps.current_model = Some(m.to_owned());
        }
        if let Some(e) = effort {
            caps.current_effort = Some(e.to_owned());
        }
        Ok(caps.clone())
    }

    async fn apply_model(&self, model: &str) -> Result<(), CoreError> {
        if let Some(cfg_id) = &self.config_ids.model_config_id {
            return self.set_config_option(cfg_id, model).await;
        }
        if self.config_ids.uses_set_model {
            self.client
                .request(
                    "session/set_model",
                    json!({ "sessionId": self.session_id, "modelId": model }),
                )
                .await
                .map_err(|e| CoreError::Invalid(e.to_string()))?;
        }
        Ok(())
    }

    async fn apply_effort(&self, effort: &str) -> Result<(), CoreError> {
        if let Some(cfg_id) = &self.config_ids.effort_config_id {
            self.set_config_option(cfg_id, effort).await?;
        }
        Ok(())
    }

    async fn set_config_option(&self, config_id: &str, value: &str) -> Result<(), CoreError> {
        self.client
            .request(
                "session/set_config_option",
                json!({ "sessionId": self.session_id, "configId": config_id, "value": value }),
            )
            .await
            .map_err(|e| CoreError::Invalid(e.to_string()))?;
        Ok(())
    }
}

async fn initialize_acp(client: &JsonRpcClient) -> Result<Value, CoreError> {
    client
        .request(
            "initialize",
            json!({
                "protocolVersion": 1,
                "clientCapabilities": {
                    "fs": { "readTextFile": false, "writeTextFile": false },
                    "terminal": false
                },
                "clientInfo": {
                    "name": "pandora",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }),
        )
        .await
        .map_err(|e| CoreError::Invalid(format!("acp initialize failed: {e}")))
}

async fn open_or_load_session(
    client: &JsonRpcClient,
    cwd: &Path,
    saved_session_id: Option<&str>,
    load_supported: bool,
    loading: &AtomicBool,
) -> Result<(String, SessionCapabilities, AcpConfigIds), CoreError> {
    let cwd_str = cwd.to_string_lossy().into_owned();
    if let (Some(sid), true) = (saved_session_id, load_supported) {
        loading.store(true, Ordering::SeqCst);
        let res = client
            .request(
                "session/load",
                json!({ "sessionId": sid, "cwd": cwd_str, "mcpServers": [] }),
            )
            .await;
        loading.store(false, Ordering::SeqCst);
        if let Ok(val) = res {
            let (caps, ids) = parse_capabilities(&val);
            return Ok((sid.to_owned(), caps, ids));
        }
        tracing::warn!(
            session_id = sid,
            "acp session/load failed, starting new session"
        );
    }
    let val = client
        .request("session/new", json!({ "cwd": cwd_str, "mcpServers": [] }))
        .await
        .map_err(|e| CoreError::Invalid(format!("acp session/new failed: {e}")))?;
    let sid = val
        .get("sessionId")
        .and_then(|v| v.as_str())
        .ok_or_else(|| CoreError::Invalid("acp session/new missing sessionId".into()))?
        .to_owned();
    let (caps, ids) = parse_capabilities(&val);
    Ok((sid, caps, ids))
}

async fn incoming_loop(
    client: JsonRpcClient,
    mut in_rx: mpsc::Receiver<IncomingMessage>,
    event_tx: mpsc::Sender<AdapterEvent>,
    pending_perms: Arc<Mutex<HashMap<String, Value>>>,
    loading: Arc<AtomicBool>,
) {
    let seq = AtomicU64::new(1);
    while let Some(msg) = in_rx.recv().await {
        match msg {
            IncomingMessage::Notification { method, params } => {
                if method == "session/update" {
                    let is_loading = loading.load(Ordering::SeqCst);
                    if let Some(ev) = parse_session_update(&params, is_loading) {
                        let _ = event_tx.send(ev).await;
                    }
                } else {
                    tracing::debug!(method, "ignoring acp notification");
                }
            }
            IncomingMessage::Request { id, method, params } => {
                if method == "session/request_permission" {
                    let req_id = format!("perm-{}", seq.fetch_add(1, Ordering::Relaxed));
                    pending_perms.lock().await.insert(req_id.clone(), id);
                    let (title, options) = parse_permission_request(&params);
                    let _ = event_tx
                        .send(AdapterEvent::PermissionRequest {
                            request_id: req_id,
                            title,
                            options,
                        })
                        .await;
                } else {
                    let _ = client.respond_err(id, -32601, "method not supported").await;
                }
            }
        }
    }
}
