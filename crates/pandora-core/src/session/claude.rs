use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot, Mutex};

use super::adapter::{AdapterEvent, ModelOption, SessionCapabilities, StartInfo};
use super::attachments::{build_claude_user_message, SendAttachment};
use super::claude_map::{parse_stdout_line, ClaudeAction, StreamParseState};
use crate::agents::AgentSpec;
use crate::CoreError;

const EVENT_QUEUE_CAP: usize = 256;
const STDIN_QUEUE_CAP: usize = 128;

type ControlWaiters = Arc<Mutex<HashMap<String, oneshot::Sender<Result<(), CoreError>>>>>;
type TurnWaiter = Arc<Mutex<Option<oneshot::Sender<Result<String, CoreError>>>>>;

#[derive(Clone)]
pub struct ClaudeStreamAdapter {
    stdin_tx: mpsc::Sender<String>,
    next_req_id: Arc<AtomicU64>,
    pending_controls: ControlWaiters,
    pending_perms: Arc<Mutex<HashMap<String, Value>>>,
    pending_turn: TurnWaiter,
    cancel_requested: Arc<AtomicBool>,
    caps: Arc<Mutex<SessionCapabilities>>,
    slash_commands: Arc<Mutex<Vec<String>>>,
}

struct LoopHandles {
    stdin_tx: mpsc::Sender<String>,
    event_tx: mpsc::Sender<AdapterEvent>,
    pending_controls: ControlWaiters,
    pending_perms: Arc<Mutex<HashMap<String, Value>>>,
    pending_turn: TurnWaiter,
    cancel_requested: Arc<AtomicBool>,
    caps: Arc<Mutex<SessionCapabilities>>,
    slash_commands: Arc<Mutex<Vec<String>>>,
}

impl ClaudeStreamAdapter {
    pub fn connect<R, W>(
        reader: R,
        writer: W,
        spec: &AgentSpec,
        session_id: Option<String>,
        current_model: Option<String>,
        current_effort: Option<String>,
    ) -> (Self, StartInfo, mpsc::Receiver<AdapterEvent>)
    where
        R: AsyncRead + Unpin + Send + 'static,
        W: AsyncWrite + Unpin + Send + 'static,
    {
        let (stdin_tx, stdin_rx) = mpsc::channel(STDIN_QUEUE_CAP);
        let (event_tx, event_rx) = mpsc::channel(EVENT_QUEUE_CAP);
        tokio::spawn(writer_loop(writer, stdin_rx));

        let caps = build_initial_caps(spec, current_model, current_effort);
        let adapter = Self {
            stdin_tx: stdin_tx.clone(),
            next_req_id: Arc::new(AtomicU64::new(1)),
            pending_controls: Arc::new(Mutex::new(HashMap::new())),
            pending_perms: Arc::new(Mutex::new(HashMap::new())),
            pending_turn: Arc::new(Mutex::new(None)),
            cancel_requested: Arc::new(AtomicBool::new(false)),
            caps: Arc::new(Mutex::new(caps.clone())),
            slash_commands: Arc::new(Mutex::new(Vec::new())),
        };
        let handles = LoopHandles {
            stdin_tx,
            event_tx,
            pending_controls: Arc::clone(&adapter.pending_controls),
            pending_perms: Arc::clone(&adapter.pending_perms),
            pending_turn: Arc::clone(&adapter.pending_turn),
            cancel_requested: Arc::clone(&adapter.cancel_requested),
            caps: Arc::clone(&adapter.caps),
            slash_commands: Arc::clone(&adapter.slash_commands),
        };
        tokio::spawn(incoming_loop(reader, handles));
        let info = StartInfo {
            agent_session_id: session_id,
            capabilities: caps,
        };
        (adapter, info, event_rx)
    }

    pub async fn prompt(&self, text: &str) -> Result<String, CoreError> {
        self.prompt_with_attachments(text, &[]).await
    }

    pub async fn prompt_with_attachments(
        &self,
        text: &str,
        attachments: &[SendAttachment],
    ) -> Result<String, CoreError> {
        let payload = build_claude_user_message(text, attachments)?;
        let (tx, rx) = oneshot::channel();
        {
            let mut guard = self.pending_turn.lock().await;
            if guard.is_some() {
                return Err(CoreError::Invalid("turn already in progress".into()));
            }
            *guard = Some(tx);
        }
        self.cancel_requested.store(false, Ordering::SeqCst);
        if let Err(err) = self.write_json(&payload).await {
            *self.pending_turn.lock().await = None;
            return Err(err);
        }
        rx.await
            .map_err(|_| CoreError::Invalid("claude stream closed during turn".into()))?
    }

    pub async fn cancel(&self) -> Result<(), CoreError> {
        self.cancel_requested.store(true, Ordering::SeqCst);
        let req_id = format!("pd-{}", self.next_req_id.fetch_add(1, Ordering::Relaxed));
        let payload = json!({
            "type": "control_request",
            "request_id": req_id,
            "request": { "subtype": "interrupt" }
        });
        self.write_json(&payload).await
    }

    pub async fn reply_permission(
        &self,
        request_id: &str,
        option_id: Option<&str>,
    ) -> Result<(), CoreError> {
        let input = self
            .pending_perms
            .lock()
            .await
            .remove(request_id)
            .ok_or_else(|| {
                CoreError::Invalid(format!("unknown permission request: {request_id}"))
            })?;
        let body = if option_id == Some("allow") {
            json!({ "behavior": "allow", "updatedInput": input })
        } else {
            json!({ "behavior": "deny", "message": "Ditolak user" })
        };
        let payload = json!({
            "type": "control_response",
            "response": {
                "subtype": "success",
                "request_id": request_id,
                "response": body,
            }
        });
        self.write_json(&payload).await
    }

    pub async fn set_model(
        &self,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<SessionCapabilities, CoreError> {
        if let Some(m) = model {
            self.send_control_request(json!({ "subtype": "set_model", "model": m }))
                .await?;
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

    pub async fn slash_commands(&self) -> Vec<String> {
        self.slash_commands.lock().await.clone()
    }

    async fn send_control_request(&self, request: Value) -> Result<(), CoreError> {
        let req_id = format!("pd-{}", self.next_req_id.fetch_add(1, Ordering::Relaxed));
        let (tx, rx) = oneshot::channel();
        self.pending_controls
            .lock()
            .await
            .insert(req_id.clone(), tx);
        let payload = json!({
            "type": "control_request",
            "request_id": req_id,
            "request": request,
        });
        if let Err(err) = self.write_json(&payload).await {
            self.pending_controls.lock().await.remove(&req_id);
            return Err(err);
        }
        rx.await.map_err(|_| {
            CoreError::Invalid("claude stream closed waiting for control_response".into())
        })?
    }

    async fn write_json(&self, val: &Value) -> Result<(), CoreError> {
        let line = serde_json::to_string(val).map_err(|e| CoreError::Invalid(e.to_string()))?;
        self.stdin_tx
            .send(line)
            .await
            .map_err(|_| CoreError::Invalid("claude stdin closed".into()))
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
                .map(|m| ModelOption::new(m.id.clone(), m.name.clone()))
                .collect()
        })
        .unwrap_or_default();
    let effort_values = spec
        .effort
        .as_ref()
        .map(|e| {
            e.values
                .iter()
                .map(|v| ModelOption::new(v.clone(), v.clone()))
                .collect()
        })
        .unwrap_or_default();
    SessionCapabilities {
        models,
        current_model,
        effort_values,
        current_effort,
        supports_dynamic_model: true,
        supports_dynamic_effort: false,
    }
}

async fn writer_loop<W: AsyncWrite + Unpin>(mut writer: W, mut rx: mpsc::Receiver<String>) {
    while let Some(mut line) = rx.recv().await {
        line.push('\n');
        if writer.write_all(line.as_bytes()).await.is_err() {
            break;
        }
        if writer.flush().await.is_err() {
            break;
        }
    }
}

async fn incoming_loop<R: AsyncRead + Unpin>(reader: R, handles: LoopHandles) {
    let mut lines = BufReader::new(reader).lines();
    let mut state = StreamParseState::default();
    while let Ok(Some(line)) = lines.next_line().await {
        if line.trim().is_empty() {
            continue;
        }
        handle_action(&handles, parse_stdout_line(&mut state, &line)).await;
    }
    fail_pending_waiters(&handles).await;
}

async fn handle_action(handles: &LoopHandles, action: ClaudeAction) {
    match action {
        ClaudeAction::Ignore => {}
        ClaudeAction::Events(evs) => {
            for ev in evs {
                let _ = handles.event_tx.send(ev).await;
            }
        }
        ClaudeAction::Init {
            model,
            slash_commands,
        } => handle_init(handles, model, slash_commands).await,
        ClaudeAction::PermissionRequest {
            request_id,
            title,
            input,
            options,
        } => handle_perm_req(handles, request_id, title, input, options).await,
        ClaudeAction::UnsupportedControl { request_id } => {
            send_unsupported_control(&handles.stdin_tx, &request_id).await;
        }
        ClaudeAction::ControlResponse {
            request_id,
            ok,
            error,
        } => handle_control_resp(handles, &request_id, ok, error).await,
        ClaudeAction::TurnResult {
            stop_reason,
            error_message,
        } => handle_turn_result(handles, stop_reason, error_message).await,
    }
}

async fn handle_init(handles: &LoopHandles, model: Option<String>, slash_commands: Vec<String>) {
    *handles.slash_commands.lock().await = slash_commands;
    if let Some(m) = model {
        handles.caps.lock().await.current_model = Some(m.clone());
        let _ = handles
            .event_tx
            .send(AdapterEvent::InitModel { model: m })
            .await;
    }
}

async fn handle_perm_req(
    handles: &LoopHandles,
    request_id: String,
    title: String,
    input: Value,
    options: Vec<super::item::PermissionOption>,
) {
    handles
        .pending_perms
        .lock()
        .await
        .insert(request_id.clone(), input);
    let _ = handles
        .event_tx
        .send(AdapterEvent::PermissionRequest {
            request_id,
            title,
            options,
        })
        .await;
}

async fn send_unsupported_control(stdin_tx: &mpsc::Sender<String>, request_id: &str) {
    let resp = json!({
        "type": "control_response",
        "response": { "subtype": "error", "request_id": request_id, "error": "unsupported" }
    });
    if let Ok(line) = serde_json::to_string(&resp) {
        let _ = stdin_tx.send(line).await;
    }
}

async fn handle_control_resp(
    handles: &LoopHandles,
    request_id: &str,
    ok: bool,
    error: Option<String>,
) {
    if let Some(tx) = handles.pending_controls.lock().await.remove(request_id) {
        let res = if ok {
            Ok(())
        } else {
            Err(CoreError::Invalid(
                error.unwrap_or_else(|| "control request failed".into()),
            ))
        };
        let _ = tx.send(res);
    }
}

async fn handle_turn_result(
    handles: &LoopHandles,
    stop_reason: String,
    error_message: Option<String>,
) {
    let was_cancelled = handles.cancel_requested.swap(false, Ordering::SeqCst);
    if !was_cancelled {
        if let Some(message) = error_message {
            let _ = handles.event_tx.send(AdapterEvent::Error { message }).await;
        }
    }
    let final_reason = if was_cancelled {
        "cancelled".to_owned()
    } else {
        stop_reason
    };
    if let Some(tx) = handles.pending_turn.lock().await.take() {
        let _ = tx.send(Ok(final_reason));
    }
}

async fn fail_pending_waiters(handles: &LoopHandles) {
    if let Some(tx) = handles.pending_turn.lock().await.take() {
        let _ = tx.send(Err(CoreError::Invalid(
            "claude process exited during turn".into(),
        )));
    }
    let mut controls = handles.pending_controls.lock().await;
    for (_, tx) in controls.drain() {
        let _ = tx.send(Err(CoreError::Invalid(
            "claude process exited during control request".into(),
        )));
    }
}
