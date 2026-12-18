use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use pandora_proto::Event;
use tokio::sync::{broadcast, mpsc};
use tokio::task::JoinHandle;

use super::acp::AcpAdapter;
use super::acp_config::apply_saved_acp_options;
use super::adapter::{AdapterEvent, ProtocolAdapter, StartInfo};
use super::claude::ClaudeStreamAdapter;
use super::history::read_setting_str;
use super::item::SessionState;
use super::manager::{OrchestratorSession, SessionManager};
use super::models_cache::{apply_probed_models, read_update_hint};
use super::process::spawn_structured_process;
use super::stderr::{truncate_chars, StderrBuffer};
use super::turn::emit_state;
use crate::agents::spec::Protocol;
use crate::store::orchestrator::Orchestrator;
use crate::store::Store;
use crate::CoreError;

impl SessionManager {
    pub async fn send(&self, orch_id: i64, text: String) -> Result<String, CoreError> {
        self.send_with_client_id(orch_id, text, None).await
    }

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
        let mut proc = spawn_structured_process(
            &self.store,
            spec,
            orch.id,
            &cwd,
            model.as_deref(),
            effort.as_deref(),
            orch.agent_session_id.as_deref(),
        )
        .await?;
        *session.stderr.lock().await = Some(proc.stderr.clone());
        let protocol = spec.structured.as_ref().map(|s| s.protocol);
        let (adapter, info, event_rx, model_notice) = match protocol {
            Some(Protocol::ClaudeStream) => {
                let (claude, info, rx) = ClaudeStreamAdapter::connect(
                    proc.stdout,
                    proc.stdin,
                    spec,
                    proc.session_id,
                    model,
                    effort,
                );
                (ProtocolAdapter::ClaudeStream(claude), info, rx, None)
            }
            _ => {
                let res = connect_acp_with_config(
                    &self.store,
                    orch.id,
                    &spec.name,
                    proc.stdout,
                    proc.stdin,
                    &cwd,
                    orch.agent_session_id.as_deref(),
                )
                .await;
                match res {
                    Ok((acp, info, rx, notice)) => (ProtocolAdapter::Acp(acp), info, rx, notice),
                    Err(err) => {
                        log_connect_failure(&mut proc.child, &proc.stderr, orch.id, &err).await;
                        return Err(err);
                    }
                }
            }
        };
        let (merged_rx, child_handle) =
            monitor_child_exit(proc.child, event_rx, orch.id, proc.stderr);
        self.finish_connect(
            session,
            &orch.agent,
            adapter,
            info,
            merged_rx,
            Some(child_handle),
        )
        .await;
        if let Some(notice) = model_notice {
            let _ = session
                .buffer
                .lock()
                .await
                .push_status(&self.store, &self.events, notice);
        }
        Ok(())
    }

    pub(super) async fn finish_connect(
        &self,
        session: &Arc<OrchestratorSession>,
        agent_id: &str,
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
        let mut caps = info.capabilities;
        let protocol = self
            .registry
            .get(agent_id)
            .and_then(|s| s.structured.as_ref())
            .map(|s| s.protocol);
        apply_probed_models(&self.store, agent_id, protocol, &mut caps);
        *session.caps.lock().await = caps;
        *session.adapter.lock().await = Some(adapter);
        *session.child_task.lock().await = child_handle;
        let (local_tx, local_rx) = mpsc::channel(256);
        *session.event_tx.lock().await = Some(local_tx.clone());
        forward_events(event_rx, local_tx);
        let loop_handle = tokio::spawn(run_event_loop(
            Arc::clone(&self.store),
            self.events.clone(),
            Arc::clone(session),
            local_rx,
        ));
        if let Some(prev) = session.event_loop_task.lock().await.replace(loop_handle) {
            prev.abort();
        }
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
        let prompt_handle = tokio::spawn(async move {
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
        if let Some(prev) = session.prompt_task.lock().await.replace(prompt_handle) {
            prev.abort();
        }
        Ok(())
    }
}

fn monitor_child_exit(
    mut child: tokio::process::Child,
    event_rx: mpsc::Receiver<AdapterEvent>,
    orch_id: i64,
    stderr: StderrBuffer,
) -> (mpsc::Receiver<AdapterEvent>, JoinHandle<()>) {
    let (merged_tx, merged_rx) = mpsc::channel(256);
    forward_events(event_rx, merged_tx.clone());
    let child_handle = tokio::spawn(async move {
        let code = child.wait().await.ok().and_then(|s| s.code());
        if code != Some(0) {
            tokio::task::yield_now().await;
            let tail = stderr.last_lines(3);
            tracing::warn!(
                orchestrator_id = orch_id,
                exit_code = ?code,
                stderr = %tail.join(" | "),
                "agent process exited with non-zero status"
            );
        }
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
        let Some(ev) = prepare_event(&session, &store, &events, ev).await else {
            continue;
        };
        let next_state = session.buffer.lock().await.apply_event(&store, &events, ev);
        if let Some(next) = next_state {
            let mut st = session.state.lock().await;
            if *st != SessionState::Exited || next == SessionState::Exited {
                *st = next;
                emit_state(&events, session.orch_id, next);
            }
            if next == SessionState::Exited {
                *session.adapter.lock().await = None;
            }
            drop(st);
            if matches!(next, SessionState::Idle | SessionState::Exited) {
                session.turn_notify.notify_waiters();
            }
        }
    }
}

fn with_update_hint(store: &Store, orch_id: i64, message: String) -> String {
    let agent = store
        .get_orchestrator(orch_id)
        .ok()
        .flatten()
        .map(|o| o.agent);
    let Some(hint) = agent.and_then(|a| read_update_hint(store, &a)) else {
        return message;
    };
    format!(
        "{message}\n\nYour Claude CLI is out of date ({hint}). Run `claude update` in your terminal. \
Pandora never updates or signs in to your agents, to keep your account safe."
    )
}

async fn prepare_event(
    session: &OrchestratorSession,
    store: &Store,
    events: &broadcast::Sender<Event>,
    ev: AdapterEvent,
) -> Option<AdapterEvent> {
    let stderr = session.stderr.lock().await.clone();
    match ev {
        AdapterEvent::Error { message } => {
            let exited = *session.state.lock().await == SessionState::Exited;
            let active = session.buffer.lock().await.is_turn_active();
            if exited && !active {
                return None;
            }
            let msg = format_with_stderr(stderr.as_ref(), &message);
            Some(AdapterEvent::Error {
                message: with_update_hint(store, session.orch_id, msg),
            })
        }
        AdapterEvent::Exited { code } => {
            let mut buf = session.buffer.lock().await;
            if buf.is_turn_active() {
                let base = match code {
                    Some(c) => format!("agent exited with code {c}"),
                    None => "agent exited unexpectedly".into(),
                };
                let msg = format_with_stderr(stderr.as_ref(), &base);
                buf.fail_turn(store, events, msg);
            }
            Some(AdapterEvent::Exited { code })
        }
        other => Some(other),
    }
}

fn format_with_stderr(stderr: Option<&StderrBuffer>, summary: &str) -> String {
    match stderr {
        Some(buf) => buf.format_error(summary),
        None => truncate_chars(summary, 500),
    }
}

async fn connect_acp_with_config(
    store: &Store,
    orch_id: i64,
    agent_name: &str,
    stdout: tokio::process::ChildStdout,
    stdin: tokio::process::ChildStdin,
    cwd: &std::path::Path,
    saved_session_id: Option<&str>,
) -> Result<
    (
        AcpAdapter,
        StartInfo,
        mpsc::Receiver<AdapterEvent>,
        Option<String>,
    ),
    CoreError,
> {
    let (acp, mut info, rx) = AcpAdapter::connect(stdout, stdin, cwd, saved_session_id).await?;
    let notice =
        apply_saved_acp_options(store, orch_id, agent_name, &acp, &mut info.capabilities).await?;
    Ok((acp, info, rx, notice))
}

async fn log_connect_failure(
    child: &mut tokio::process::Child,
    stderr: &StderrBuffer,
    orch_id: i64,
    err: &CoreError,
) {
    tokio::task::yield_now().await;
    let exit_code = child.try_wait().ok().flatten().and_then(|s| s.code());
    let tail = stderr.last_lines(3);
    tracing::warn!(
        orchestrator_id = orch_id,
        exit_code = ?exit_code,
        stderr = %tail.join(" | "),
        error = %err,
        "acp agent failed before ready"
    );
}

pub(super) async fn stop_session_handles(session: &OrchestratorSession) {
    *session.adapter.lock().await = None;
    *session.event_tx.lock().await = None;
    if let Some(handle) = session.prompt_task.lock().await.take() {
        handle.abort();
    }
    if let Some(handle) = session.event_loop_task.lock().await.take() {
        handle.abort();
    }
    if let Some(handle) = session.child_task.lock().await.take() {
        handle.abort();
    }
}
