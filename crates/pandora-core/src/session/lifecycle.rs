use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use pandora_proto::Event;
use tokio::sync::{broadcast, mpsc};
use tokio::task::JoinHandle;

use super::acp::AcpAdapter;
use super::adapter::{AdapterEvent, ProtocolAdapter, StartInfo};
use super::claude::ClaudeStreamAdapter;
use super::history::read_setting_str;
use super::item::SessionState;
use super::manager::{OrchestratorSession, SessionManager};
use super::process::spawn_structured_process;
use super::turn::emit_state;
use crate::agents::spec::Protocol;
use crate::store::orchestrator::Orchestrator;
use crate::store::Store;
use crate::CoreError;

impl SessionManager {
    pub(super) async fn ensure_started(
        &self,
        orch: &Orchestrator,
        session: &Arc<OrchestratorSession>,
    ) -> Result<(), CoreError> {
        let needs_start = {
            let st = *session.state.lock().await;
            session.adapter.lock().await.is_none() || st == SessionState::Exited
        };
        if !needs_start {
            return Ok(());
        }
        self.set_state(session, SessionState::Starting).await;
        match self.spawn_and_connect(orch, session).await {
            Ok(()) => Ok(()),
            Err(err) => {
                self.set_state(session, SessionState::Exited).await;
                Err(err)
            }
        }
    }

    pub(super) async fn spawn_and_connect(
        &self,
        orch: &Orchestrator,
        session: &Arc<OrchestratorSession>,
    ) -> Result<(), CoreError> {
        let spec = self
            .registry
            .get(&orch.agent)
            .ok_or_else(|| CoreError::Invalid(format!("unknown agent: {}", orch.agent)))?;
        let cwd = orch
            .worktree_path
            .as_deref()
            .map(PathBuf::from)
            .ok_or_else(|| CoreError::Invalid("orchestrator has no worktree".into()))?;
        let model = read_setting_str(&self.store, &format!("orch.{}.model", orch.id));
        let effort = read_setting_str(&self.store, &format!("orch.{}.effort", orch.id));
        let proc = spawn_structured_process(
            &self.store,
            spec,
            orch.id,
            &cwd,
            model.as_deref(),
            effort.as_deref(),
            orch.agent_session_id.as_deref(),
        )
        .await?;
        let protocol = spec.structured.as_ref().map(|s| s.protocol);
        let (adapter, info, event_rx) = match protocol {
            Some(Protocol::ClaudeStream) => {
                let (claude, info, rx) = ClaudeStreamAdapter::connect(
                    proc.stdout,
                    proc.stdin,
                    spec,
                    proc.session_id,
                    model,
                    effort,
                );
                (ProtocolAdapter::ClaudeStream(claude), info, rx)
            }
            _ => {
                let (acp, info, rx) = AcpAdapter::connect(
                    proc.stdout,
                    proc.stdin,
                    &cwd,
                    orch.agent_session_id.as_deref(),
                )
                .await?;
                (ProtocolAdapter::Acp(acp), info, rx)
            }
        };
        let (merged_rx, child_handle) = monitor_child_exit(proc.child, event_rx);
        self.finish_connect(session, adapter, info, merged_rx, Some(child_handle))
            .await;
        Ok(())
    }

    pub(super) async fn finish_connect(
        &self,
        session: &Arc<OrchestratorSession>,
        adapter: ProtocolAdapter,
        info: StartInfo,
        event_rx: mpsc::Receiver<AdapterEvent>,
        child_handle: Option<JoinHandle<()>>,
    ) {
        if let Some(sid) = &info.agent_session_id {
            let _ = self
                .store
                .set_orchestrator_agent_session_id(session.orch_id, Some(sid));
        }
        *session.caps.lock().await = info.capabilities;
        *session.adapter.lock().await = Some(adapter);
        *session.child_task.lock().await = child_handle;
        let (local_tx, local_rx) = mpsc::channel(256);
        *session.event_tx.lock().await = Some(local_tx.clone());
        forward_events(event_rx, local_tx);
        tokio::spawn(run_event_loop(
            Arc::clone(&self.store),
            self.events.clone(),
            Arc::clone(session),
            local_rx,
        ));
    }

    pub(super) async fn spawn_prompt(
        &self,
        session: &Arc<OrchestratorSession>,
        text: String,
    ) -> Result<(), CoreError> {
        let adapter = session
            .adapter
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::Invalid("session adapter not ready".into()))?;
        self.set_state(session, SessionState::Working).await;
        let event_tx = session.event_tx.lock().await.clone();
        tokio::spawn(async move {
            let start = Instant::now();
            let res = adapter.prompt(&text).await;
            tokio::task::yield_now().await;
            let ev = match res {
                Ok(stop_reason) => AdapterEvent::TurnEnd {
                    stop_reason,
                    duration_ms: start.elapsed().as_millis() as u64,
                },
                Err(err) => AdapterEvent::Error {
                    message: err.to_string(),
                },
            };
            if let Some(tx) = event_tx {
                let _ = tx.send(ev).await;
            }
        });
        Ok(())
    }
}

fn monitor_child_exit(
    mut child: tokio::process::Child,
    event_rx: mpsc::Receiver<AdapterEvent>,
) -> (mpsc::Receiver<AdapterEvent>, JoinHandle<()>) {
    let (merged_tx, merged_rx) = mpsc::channel(256);
    forward_events(event_rx, merged_tx.clone());
    let child_handle = tokio::spawn(async move {
        let code = child.wait().await.ok().and_then(|s| s.code());
        let _ = merged_tx.send(AdapterEvent::Exited { code }).await;
    });
    (merged_rx, child_handle)
}

fn forward_events(mut rx: mpsc::Receiver<AdapterEvent>, tx: mpsc::Sender<AdapterEvent>) {
    tokio::spawn(async move {
        while let Some(ev) = rx.recv().await {
            if tx.send(ev).await.is_err() {
                break;
            }
        }
    });
}

async fn run_event_loop(
    store: Arc<Store>,
    events: broadcast::Sender<Event>,
    session: Arc<OrchestratorSession>,
    mut rx: mpsc::Receiver<AdapterEvent>,
) {
    while let Some(ev) = rx.recv().await {
        if let AdapterEvent::InitModel { model } = &ev {
            session.caps.lock().await.current_model = Some(model.clone());
        }
        let is_err = matches!(ev, AdapterEvent::Error { .. });
        let next_state = session.buffer.lock().await.apply_event(&store, &events, ev);
        let resolved = next_state.or(if is_err {
            Some(SessionState::Idle)
        } else {
            None
        });
        if let Some(next) = resolved {
            let mut st = session.state.lock().await;
            if *st != SessionState::Exited || next == SessionState::Exited {
                *st = next;
                emit_state(&events, session.orch_id, next);
            }
            if next == SessionState::Exited {
                *session.adapter.lock().await = None;
            }
        }
    }
}

pub(super) async fn stop_session_handles(session: &OrchestratorSession) {
    *session.adapter.lock().await = None;
    *session.event_tx.lock().await = None;
    if let Some(handle) = session.child_task.lock().await.take() {
        handle.abort();
    }
}
