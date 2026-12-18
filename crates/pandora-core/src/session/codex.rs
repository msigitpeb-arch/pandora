use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use serde_json::{json, Value};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::{mpsc, oneshot, Mutex};

use super::adapter::{AdapterEvent, ModelOption, SessionCapabilities, StartInfo};
use super::attachments::SendAttachment;
use super::codex_input::build_codex_input;
use super::codex_map::{
    map_notification, map_server_request, CodexNotificationAction, CodexParseState,
    CodexRequestAction,
};
use super::jsonrpc::{IncomingMessage, JsonRpcClient};
use crate::agents::AgentSpec;
use crate::CoreError;

const EVENT_QUEUE_CAP: usize = 256;
type TurnWaiter = Arc<Mutex<Option<oneshot::Sender<Result<String, CoreError>>>>>;

#[derive(Clone)]
pub struct CodexAdapter {
    client: JsonRpcClient,
    thread_id: String,
    active_turn_id: Arc<Mutex<Option<String>>>,
    pending_turn: TurnWaiter,
    pending_perms: Arc<Mutex<HashMap<String, Value>>>,
    caps: Arc<Mutex<SessionCapabilities>>,
}

struct LoopState {
    client: JsonRpcClient,
    event_tx: mpsc::Sender<AdapterEvent>,
    active_turn_id: Arc<Mutex<Option<String>>>,
    pending_turn: TurnWaiter,
    pending_perms: Arc<Mutex<HashMap<String, Value>>>,
    parse: CodexParseState,
    perm_seq: AtomicU64,
}

impl CodexAdapter {
    #[allow(clippy::too_many_arguments)]
    pub async fn connect<R, W>(
        reader: R,
        writer: W,
        spec: &AgentSpec,
        cwd: &Path,
        saved_session_id: Option<&str>,
        model: Option<String>,
        effort: Option<String>,
        bypass: bool,
    ) -> Result<(Self, StartInfo, mpsc::Receiver<AdapterEvent>), CoreError>
    where
        R: AsyncRead + Unpin + Send + 'static,
        W: AsyncWrite + Unpin + Send + 'static,
    {
        let (client, in_rx) = JsonRpcClient::new(reader, writer);
        let (event_tx, event_rx) = mpsc::channel(EVENT_QUEUE_CAP);
        let active_turn_id = Arc::new(Mutex::new(None));
        let pending_turn = Arc::new(Mutex::new(None));
        let pending_perms = Arc::new(Mutex::new(HashMap::new()));
        let loop_state = LoopState {
            client: client.clone(),
            event_tx,
            active_turn_id: Arc::clone(&active_turn_id),
            pending_turn: Arc::clone(&pending_turn),
            pending_perms: Arc::clone(&pending_perms),
            parse: CodexParseState::default(),
            perm_seq: AtomicU64::new(1),
        };
        tokio::spawn(incoming_loop(in_rx, loop_state));
        initialize_codex(&client).await?;
        let thread_id = open_or_resume_thread(&client, cwd, saved_session_id, bypass).await?;
        let caps = build_initial_caps(spec, model, effort);
        let adapter = Self {
            client,
            thread_id: thread_id.clone(),
            active_turn_id,
            pending_turn,
            pending_perms,
            caps: Arc::new(Mutex::new(caps.clone())),
        };
        let info = StartInfo {
            agent_session_id: Some(thread_id),
            capabilities: caps,
        };
        Ok((adapter, info, event_rx))
    }

    pub async fn prompt_with_attachments(
        &self,
        text: &str,
        attachments: &[SendAttachment],
    ) -> Result<String, CoreError> {
        let params = self.build_turn_params(text, attachments).await;
        let (tx, rx) = oneshot::channel();
        {
            let mut guard = self.pending_turn.lock().await;
            if guard.is_some() {
                return Err(CoreError::Invalid("turn already in progress".into()));
            }
            *guard = Some(tx);
        }
        match self.client.request("turn/start", params).await {
            Ok(val) => {
                let tid = val.pointer("/turn/id").and_then(Value::as_str);
                *self.active_turn_id.lock().await = tid.map(str::to_owned);
            }
            Err(err) => {
                *self.pending_turn.lock().await = None;
                return Err(CoreError::Invalid(err.to_string()));
            }
        }
        rx.await
            .map_err(|_| CoreError::Invalid("codex stream closed during turn".into()))?
    }

    pub async fn cancel(&self) -> Result<(), CoreError> {
        let Some(turn_id) = self.active_turn_id.lock().await.clone() else {
            return Ok(());
        };
        let params = json!({ "threadId": self.thread_id, "turnId": turn_id });
        self.client
            .request("turn/interrupt", params)
            .await
            .map_err(|e| CoreError::Invalid(e.to_string()))?;
        Ok(())
    }

    pub async fn reply_permission(
        &self,
        request_id: &str,
        option_id: Option<&str>,
    ) -> Result<(), CoreError> {
        let rpc_id = self
            .pending_perms
            .lock()
            .await
            .remove(request_id)
            .ok_or_else(|| CoreError::Invalid(format!("unknown permission: {request_id}")))?;
        let decision = option_id.unwrap_or("cancel");
        self.client
            .respond_ok(rpc_id, json!({ "decision": decision }))
            .await
            .map_err(|e| CoreError::Invalid(e.to_string()))
    }

    pub async fn set_model(
        &self,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<SessionCapabilities, CoreError> {
        let mut caps = self.caps.lock().await;
        if let Some(m) = model {
            caps.current_model = Some(m.to_owned());
        }
        if let Some(e) = effort {
            caps.current_effort = Some(e.to_owned());
        }
        Ok(caps.clone())
    }

    async fn build_turn_params(&self, text: &str, attachments: &[SendAttachment]) -> Value {
        let caps = self.caps.lock().await;
        let mut params = json!({
            "threadId": self.thread_id,
            "input": build_codex_input(text, attachments),
        });
        if let Some(m) = &caps.current_model {
            params["model"] = json!(m);
        }
        if let Some(e) = &caps.current_effort {
            params["effort"] = json!(e);
        }
        params
    }
}

fn build_initial_caps(
    spec: &AgentSpec,
    current_model: Option<String>,
    current_effort: Option<String>,
) -> SessionCapabilities {
    let models = spec
        .structured
        .as_ref()
        .map(|s| {
            s.models
                .iter()
                .map(|m| ModelOption::new(&m.id, &m.name))
                .collect()
        })
        .unwrap_or_default();
    let effort_values = spec
        .effort
        .as_ref()
        .map(|e| e.values.iter().map(|v| ModelOption::new(v, v)).collect())
        .unwrap_or_default();
    SessionCapabilities {
        models,
        current_model,
        effort_values,
        current_effort,
        supports_dynamic_model: true,
        supports_dynamic_effort: true,
    }
}

async fn initialize_codex(client: &JsonRpcClient) -> Result<(), CoreError> {
    let params = json!({
        "clientInfo": { "name": "pandora", "title": "Pandora", "version": env!("CARGO_PKG_VERSION") },
        "capabilities": { "experimentalApi": false, "requestAttestation": false }
    });
    client
        .request("initialize", params)
        .await
        .map_err(|e| CoreError::Invalid(format!("codex initialize failed: {e}")))?;
    client
        .notify("initialized", json!({}))
        .await
        .map_err(|e| CoreError::Invalid(format!("codex initialized notify failed: {e}")))
}

async fn open_or_resume_thread(
    client: &JsonRpcClient,
    cwd: &Path,
    saved_session_id: Option<&str>,
    bypass: bool,
) -> Result<String, CoreError> {
    let (approval_policy, sandbox) = if bypass {
        ("never", "danger-full-access")
    } else {
        ("on-request", "workspace-write")
    };
    let base = json!({
        "cwd": cwd.to_string_lossy(),
        "approvalPolicy": approval_policy,
        "sandbox": sandbox,
        "approvalsReviewer": "user",
    });
    if let Some(sid) = saved_session_id {
        let mut params = base.clone();
        params["threadId"] = json!(sid);
        if let Ok(val) = client.request("thread/resume", params).await {
            let tid = val
                .pointer("/thread/id")
                .and_then(Value::as_str)
                .unwrap_or(sid);
            return Ok(tid.to_owned());
        }
        tracing::warn!(session_id = sid, "codex thread/resume failed, starting new");
    }
    let val = client
        .request("thread/start", base)
        .await
        .map_err(|e| CoreError::Invalid(format!("codex thread/start failed: {e}")))?;
    val.pointer("/thread/id")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| CoreError::Invalid("codex thread/start missing thread.id".into()))
}

async fn incoming_loop(mut in_rx: mpsc::Receiver<IncomingMessage>, mut state: LoopState) {
    while let Some(msg) = in_rx.recv().await {
        match msg {
            IncomingMessage::Notification { method, params } => {
                handle_notification(&mut state, &method, &params).await;
            }
            IncomingMessage::Request { id, method, params } => {
                handle_request(&state, id, &method, &params).await;
            }
        }
    }
    if let Some(tx) = state.pending_turn.lock().await.take() {
        let _ = tx.send(Err(CoreError::Invalid(
            "codex process exited during turn".into(),
        )));
    }
}

async fn handle_notification(state: &mut LoopState, method: &str, params: &Value) {
    match map_notification(&mut state.parse, method, params) {
        CodexNotificationAction::Ignore => {}
        CodexNotificationAction::Event(ev) => {
            let _ = state.event_tx.send(ev).await;
        }
        CodexNotificationAction::TurnCompleted {
            status,
            error_message,
        } => {
            *state.active_turn_id.lock().await = None;
            let stop_reason = match status.as_str() {
                "interrupted" => "cancelled",
                "failed" => {
                    let message = error_message.unwrap_or_else(|| "codex turn failed".into());
                    let _ = state.event_tx.send(AdapterEvent::Error { message }).await;
                    "error"
                }
                _ => "end_turn",
            };
            if let Some(tx) = state.pending_turn.lock().await.take() {
                let _ = tx.send(Ok(stop_reason.to_owned()));
            }
        }
    }
}

async fn handle_request(state: &LoopState, id: Value, method: &str, params: &Value) {
    match map_server_request(&state.parse, id, method, params) {
        CodexRequestAction::RespondOk { id, result } => {
            let _ = state.client.respond_ok(id, result).await;
        }
        CodexRequestAction::RespondErr { id, code, message } => {
            let _ = state.client.respond_err(id, code, message).await;
        }
        CodexRequestAction::Permission {
            rpc_id,
            title,
            options,
        } => {
            let req_id = format!("perm-{}", state.perm_seq.fetch_add(1, Ordering::Relaxed));
            state
                .pending_perms
                .lock()
                .await
                .insert(req_id.clone(), rpc_id);
            let ev = AdapterEvent::PermissionRequest {
                request_id: req_id,
                title,
                options,
            };
            let _ = state.event_tx.send(ev).await;
        }
    }
}
