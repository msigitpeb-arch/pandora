use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use pandora_proto::Event;
use serde_json::json;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::{broadcast, mpsc, Mutex};
use tokio::task::JoinHandle;

use super::acp::AcpAdapter;
use super::acp_config::apply_saved_acp_options;
use super::adapter::{AdapterEvent, ModelOption, ProtocolAdapter, SessionCapabilities};
use super::claude::ClaudeStreamAdapter;
use super::context::{build_context_prompt, clear_pending_context, has_pending_context};
pub use super::history::SessionHistory;
use super::history::{load_items_from_db, load_session_history, read_setting_str};
use super::item::{ItemKind, SessionState};
use super::lifecycle::stop_session_handles;
use super::models_cache::read_models_cache;
use super::stderr::{truncate_chars, StderrBuffer};
use super::turn::{emit_state, TurnBuffer};
use crate::agents::spec::Protocol;
use crate::agents::Registry;
use crate::store::orchestrator::Orchestrator;
use crate::store::Store;
use crate::CoreError;

pub struct OrchestratorSession {
    pub(super) orch_id: i64,
    pub(super) state: Mutex<SessionState>,
    pub(super) buffer: Mutex<TurnBuffer>,
    pub(super) adapter: Mutex<Option<ProtocolAdapter>>,
    pub(super) caps: Mutex<SessionCapabilities>,
    pub(super) child_task: Mutex<Option<JoinHandle<()>>>,
    pub(super) event_tx: Mutex<Option<mpsc::Sender<AdapterEvent>>>,
    pub(super) stderr: Mutex<Option<StderrBuffer>>,
}

#[derive(Clone)]
pub struct SessionManager {
    pub(super) store: Arc<Store>,
    pub(super) registry: Arc<Registry>,
    pub(super) events: broadcast::Sender<Event>,
    pub(super) sessions: Arc<Mutex<HashMap<i64, Arc<OrchestratorSession>>>>,
}

impl SessionManager {
    pub fn new(
        store: Arc<Store>,
        registry: Arc<Registry>,
        events: broadcast::Sender<Event>,
    ) -> Self {
        Self {
            store,
            registry,
            events,
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn send(&self, orch_id: i64, text: String) -> Result<String, CoreError> {
        let orch = self.require_chat_orch(orch_id)?;
        let session = self.get_or_create_session(&orch).await?;
        self.ensure_not_busy(&session).await?;
        let pending = has_pending_context(&self.store, orch_id);
        let prompt_text = if pending {
            build_context_prompt(&self.store, orch_id, &orch.agent, &text)?
        } else {
            text.clone()
        };
        let (item_id, is_first_user) = {
            let mut buf = session.buffer.lock().await;
            let had_user = buf
                .items()
                .iter()
                .any(|i| matches!(i.kind, ItemKind::User { .. }));
            let id = buf.push_user(&self.store, &self.events, text.clone())?;
            (id, !had_user)
        };
        if is_first_user {
            crate::orch::title::apply_auto_title_if_pending(
                &self.store,
                &self.events,
                orch_id,
                &text,
            );
        }
        if let Err(err) = self.ensure_started(&orch, &session).await {
            self.fail_active_turn(&session, &err.to_string(), SessionState::Exited)
                .await;
            return Err(err);
        }
        if let Err(err) = self.spawn_prompt(&session, prompt_text).await {
            self.fail_active_turn(&session, &err.to_string(), SessionState::Exited)
                .await;
            return Err(err);
        }
        if pending {
            clear_pending_context(&self.store, orch_id);
        }
        Ok(item_id)
    }

    pub async fn attach_duplex<R, W>(
        &self,
        orch_id: i64,
        reader: R,
        writer: W,
    ) -> Result<(), CoreError>
    where
        R: AsyncRead + Unpin + Send + 'static,
        W: AsyncWrite + Unpin + Send + 'static,
    {
        let orch = self.require_chat_orch(orch_id)?;
        let session = self.get_or_create_session(&orch).await?;
        let spec = self
            .registry
            .get(&orch.agent)
            .ok_or_else(|| CoreError::Invalid(format!("unknown agent: {}", orch.agent)))?;
        let protocol = spec.structured.as_ref().map(|s| s.protocol);
        let (adapter, info, event_rx, model_notice) = match protocol {
            Some(Protocol::ClaudeStream) => {
                let model = read_setting_str(&self.store, &format!("orch.{orch_id}.model"));
                let effort = read_setting_str(&self.store, &format!("orch.{orch_id}.effort"));
                let (claude, info, rx) = ClaudeStreamAdapter::connect(
                    reader,
                    writer,
                    spec,
                    orch.agent_session_id.clone(),
                    model,
                    effort,
                );
                (ProtocolAdapter::ClaudeStream(claude), info, rx, None)
            }
            _ => {
                let cwd = PathBuf::from(orch.worktree_path.as_deref().unwrap_or("."));
                let (acp, mut info, rx) =
                    AcpAdapter::connect(reader, writer, &cwd, orch.agent_session_id.as_deref())
                        .await?;
                let notice = apply_saved_acp_options(
                    &self.store,
                    orch.id,
                    &spec.name,
                    &acp,
                    &mut info.capabilities,
                )
                .await?;
                (ProtocolAdapter::Acp(acp), info, rx, notice)
            }
        };
        self.finish_connect(&session, &orch.agent, adapter, info, event_rx, None)
            .await;
        if let Some(notice) = model_notice {
            session
                .buffer
                .lock()
                .await
                .push_status(&self.store, &self.events, notice)?;
        }
        Ok(())
    }

    pub async fn cancel(&self, orch_id: i64) -> Result<(), CoreError> {
        let session = self.get_live_session(orch_id).await?;
        let req_ids = session
            .buffer
            .lock()
            .await
            .drain_pending_permissions(&self.store, &self.events);
        let adapter = session.adapter.lock().await.clone();
        if let Some(adapter) = adapter {
            for req_id in req_ids {
                let _ = adapter.reply_permission(&req_id, None).await;
            }
            adapter.cancel().await?;
        }
        Ok(())
    }

    pub async fn permission(
        &self,
        orch_id: i64,
        request_id: &str,
        option_id: Option<&str>,
    ) -> Result<(), CoreError> {
        let session = self.get_live_session(orch_id).await?;
        let adapter = session
            .adapter
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::Invalid("session is not running".into()))?;
        adapter.reply_permission(request_id, option_id).await?;
        let still_blocked = session.buffer.lock().await.resolve_permission(
            &self.store,
            &self.events,
            request_id,
            option_id,
        );
        let mut st = session.state.lock().await;
        if *st == SessionState::Blocked && !still_blocked {
            *st = SessionState::Working;
            emit_state(&self.events, orch_id, SessionState::Working);
        }
        Ok(())
    }

    pub async fn set_model(
        &self,
        orch_id: i64,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<(), CoreError> {
        let orch = self.require_chat_orch(orch_id)?;
        let live_session = self.sessions.lock().await.get(&orch_id).cloned();
        if let Some(m) = model {
            let session_models = if let Some(session) = &live_session {
                session.caps.lock().await.models.clone()
            } else {
                Vec::new()
            };
            if !session_models.is_empty() {
                ensure_model_available(&session_models, m)?;
            } else if let Some(cache) = read_models_cache(&self.store, &orch.agent) {
                ensure_model_available(&cache.models, m)?;
            }
            self.store
                .set_setting(&format!("orch.{orch_id}.model"), &json!(m))?;
        }
        if let Some(e) = effort {
            self.store
                .set_setting(&format!("orch.{orch_id}.effort"), &json!(e))?;
        }
        if let Some(session) = live_session {
            let adapter = session.adapter.lock().await.clone();
            if let Some(adapter) = adapter {
                let is_claude = matches!(adapter, ProtocolAdapter::ClaudeStream(_));
                let updated = adapter.set_model(model, effort).await?;
                *session.caps.lock().await = updated;
                let has_child = session.child_task.lock().await.is_some();
                let is_idle = *session.state.lock().await == SessionState::Idle;
                if is_claude && effort.is_some() && has_child && is_idle {
                    let refreshed = self.require_chat_orch(orch.id)?;
                    stop_session_handles(&session).await;
                    self.ensure_started(&refreshed, &session).await?;
                    self.set_state(&session, SessionState::Idle).await;
                }
            }
        }
        Ok(())
    }

    pub async fn history(&self, orch_id: i64) -> Result<SessionHistory, CoreError> {
        load_session_history(self, orch_id).await
    }

    pub async fn has_running_session(&self, orch_id: i64) -> bool {
        let session = self.sessions.lock().await.get(&orch_id).cloned();
        let Some(session) = session else {
            return false;
        };
        let st = *session.state.lock().await;
        if matches!(
            st,
            SessionState::Starting | SessionState::Working | SessionState::Blocked
        ) {
            return true;
        }
        session.adapter.lock().await.is_some() && st != SessionState::Exited
    }

    pub async fn stop_orchestrator(&self, orch_id: i64) {
        let session = self.sessions.lock().await.remove(&orch_id);
        if let Some(session) = session {
            stop_session_handles(&session).await;
        }
    }

    pub async fn shutdown_all(&self) {
        let all: Vec<_> = {
            let mut guard = self.sessions.lock().await;
            guard.drain().map(|(_, s)| s).collect()
        };
        for session in all {
            stop_session_handles(&session).await;
        }
    }

    pub(super) fn require_chat_orch(&self, orch_id: i64) -> Result<Orchestrator, CoreError> {
        let orch = self
            .store
            .get_orchestrator(orch_id)?
            .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {orch_id}")))?;
        if orch.open_in != "chat" {
            return Err(CoreError::Invalid(format!(
                "orchestrator {orch_id} is not in chat mode"
            )));
        }
        let spec = self
            .registry
            .get(&orch.agent)
            .ok_or_else(|| CoreError::Invalid(format!("unknown agent: {}", orch.agent)))?;
        if spec.structured.is_none() {
            return Err(CoreError::Invalid(format!(
                "agent '{}' does not support chat mode",
                orch.agent
            )));
        }
        Ok(orch)
    }

    pub(super) async fn get_or_create_session(
        &self,
        orch: &Orchestrator,
    ) -> Result<Arc<OrchestratorSession>, CoreError> {
        let mut guard = self.sessions.lock().await;
        if let Some(existing) = guard.get(&orch.id) {
            return Ok(Arc::clone(existing));
        }
        let (items, max_seq) = load_items_from_db(&self.store, orch.id)?;
        let wt = orch.worktree_path.as_deref().map(PathBuf::from);
        let session = Arc::new(OrchestratorSession {
            orch_id: orch.id,
            state: Mutex::new(SessionState::Idle),
            buffer: Mutex::new(TurnBuffer::new(orch.id, wt, items, max_seq)),
            adapter: Mutex::new(None),
            caps: Mutex::new(SessionCapabilities::default()),
            child_task: Mutex::new(None),
            event_tx: Mutex::new(None),
            stderr: Mutex::new(None),
        });
        guard.insert(orch.id, Arc::clone(&session));
        Ok(session)
    }

    async fn fail_active_turn(
        &self,
        session: &OrchestratorSession,
        summary: &str,
        next_state: SessionState,
    ) {
        let msg = match session.stderr.lock().await.clone() {
            Some(buf) => buf.format_error(summary),
            None => truncate_chars(summary, 500),
        };
        session
            .buffer
            .lock()
            .await
            .fail_turn(&self.store, &self.events, msg);
        self.set_state(session, next_state).await;
    }

    async fn get_live_session(&self, orch_id: i64) -> Result<Arc<OrchestratorSession>, CoreError> {
        self.sessions
            .lock()
            .await
            .get(&orch_id)
            .cloned()
            .ok_or_else(|| CoreError::Invalid(format!("no active session for {orch_id}")))
    }

    pub(super) async fn ensure_not_busy(
        &self,
        session: &OrchestratorSession,
    ) -> Result<(), CoreError> {
        let st = *session.state.lock().await;
        if matches!(
            st,
            SessionState::Starting | SessionState::Working | SessionState::Blocked
        ) {
            return Err(CoreError::Invalid(super::turn::AGENT_BUSY_MSG.into()));
        }
        Ok(())
    }

    pub(super) async fn set_state(&self, session: &OrchestratorSession, next: SessionState) {
        *session.state.lock().await = next;
        emit_state(&self.events, session.orch_id, next);
    }
}

pub(crate) fn ensure_model_available(models: &[ModelOption], id: &str) -> Result<(), CoreError> {
    if let Some(m) = models.iter().find(|m| m.id == id) {
        if let Some(reason) = &m.unavailable {
            return Err(CoreError::Invalid(format!(
                "{} needs a newer CLI: {reason}",
                m.name
            )));
        }
    }
    Ok(())
}
