use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use pandora_proto::Event;
use serde::Serialize;
use serde_json::json;
use tokio::sync::{broadcast, watch};

pub use super::handoff::SwitchCoordinator;
use super::handoff::{
    self, archive_chat, wait_for_stable_handoff, ActiveGuard, HandoffWaitOutcome, HANDOFF_PROMPT,
    NEW_ORCH_PROMPT,
};
use super::prompt::{self, DEFAULT_IDLE_WAIT};
use super::rpc::{start_orchestrator_with, StartOrchOptions};
use super::wake::WakeCoordinator;
use crate::agents::Registry;
use crate::chat::ChatService;
use crate::events::topics;
use crate::project::git_exclude::ensure_pandora_excluded;
use crate::pty::PtyManager;
use crate::server::CoreState;
use crate::status::StatusTracker;
use crate::store::orchestrator::NO_AGENT;
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SwitchState {
    Started,
    Switched,
}

#[derive(Clone)]
struct SwitchCtx {
    events: broadcast::Sender<Event>,
    pty: PtyManager,
    status: StatusTracker,
    chat: ChatService,
    wake: WakeCoordinator,
    store: Arc<Store>,
    registry: Arc<Registry>,
    handoffs: SwitchCoordinator,
}

impl SwitchCtx {
    fn from_state(state: &CoreState) -> Self {
        Self {
            events: state.events.clone(),
            pty: state.pty.clone(),
            status: state.status.clone(),
            chat: state.chat.clone(),
            wake: state.wake.clone(),
            store: Arc::clone(&state.store),
            registry: Arc::clone(&state.registry),
            handoffs: state.handoffs.clone(),
        }
    }
}

struct SwitchJob {
    ctx: SwitchCtx,
    orch_id: i64,
    old_pane_id: u64,
    old_agent: String,
    target_agent: String,
    worktree: PathBuf,
    timeout: Duration,
    cancel_rx: watch::Receiver<bool>,
    ready_rx: watch::Receiver<bool>,
}

pub async fn switch_agent(
    state: &CoreState,
    orchestrator_id: i64,
    agent: &str,
    timeout_secs: u64,
) -> Result<SwitchState, CoreError> {
    if timeout_secs == 0 {
        return Err(CoreError::Invalid("timeout_secs must be > 0".into()));
    }
    if state.registry.get(agent).is_none() {
        return Err(CoreError::Invalid(format!("unknown agent: {agent}")));
    }
    let orch = state
        .store
        .get_orchestrator(orchestrator_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {orchestrator_id}")))?;
    if orch.agent == NO_AGENT || orch.agent.trim().is_empty() {
        return Err(CoreError::Invalid(
            "orchestrator has no agent configured".into(),
        ));
    }
    let live_pane = orch
        .pane_id
        .and_then(|id| u64::try_from(id).ok())
        .filter(|&pid| !state.pty.is_exited(pid).unwrap_or(true));
    let Some(old_pane_id) = live_pane else {
        return switch_stopped_orch(state, orch.id, agent).await;
    };
    let worktree = orch
        .worktree_path
        .as_deref()
        .map(PathBuf::from)
        .ok_or_else(|| CoreError::Invalid("orchestrator has no worktree".into()))?;
    ensure_pandora_excluded(&worktree)?;
    let (cancel_rx, ready_rx) = state.handoffs.try_begin(orch.id)?;
    let empty = handoff::is_chat_empty(state, &orch);
    let job = SwitchJob {
        ctx: SwitchCtx::from_state(state),
        orch_id: orchestrator_id,
        old_pane_id,
        old_agent: orch.agent,
        target_agent: agent.to_owned(),
        worktree,
        timeout: Duration::from_secs(timeout_secs),
        cancel_rx,
        ready_rx,
    };
    spawn_background_switch(job, empty);
    Ok(SwitchState::Started)
}

async fn switch_stopped_orch(
    state: &CoreState,
    orch_id: i64,
    agent: &str,
) -> Result<SwitchState, CoreError> {
    let _cancel_rx = state.handoffs.try_begin(orch_id)?;
    let _guard = ActiveGuard {
        coordinator: state.handoffs.clone(),
        orch_id,
    };
    state.store.set_orchestrator_agent(orch_id, agent)?;
    let ctx = SwitchCtx::from_state(state);
    start_orch_ctx(&ctx, orch_id).await?;
    Ok(SwitchState::Switched)
}

fn spawn_background_switch(job: SwitchJob, empty: bool) {
    tokio::spawn(async move {
        let _guard = ActiveGuard {
            coordinator: job.ctx.handoffs.clone(),
            orch_id: job.orch_id,
        };
        if empty {
            run_direct_switch(job).await;
        } else {
            run_handoff_switch(job).await;
        }
    });
}

async fn run_direct_switch(job: SwitchJob) {
    let _ = finish_switch(&job, true).await;
}

async fn run_handoff_switch(mut job: SwitchJob) {
    let started_at = SystemTime::now();
    emit_event(
        &job.ctx.events,
        topics::HANDOFF_STARTED,
        json!({ "orchestrator_id": job.orch_id, "agent": job.target_agent }),
    );
    if !send_handoff_prompt(&job.ctx, job.orch_id, job.old_pane_id, &mut job.cancel_rx).await {
        return;
    }
    let handoff_file = job.worktree.join(".pandora").join("handoff.md");
    match wait_for_stable_handoff(
        &handoff_file,
        started_at,
        job.timeout,
        &mut job.cancel_rx,
        &mut job.ready_rx,
    )
    .await
    {
        HandoffWaitOutcome::Ready => {
            let _ = finish_switch(&job, false).await;
        }
        HandoffWaitOutcome::Timeout => emit_failed(&job.ctx.events, job.orch_id, "timeout"),
        HandoffWaitOutcome::Cancelled => emit_failed(&job.ctx.events, job.orch_id, "cancelled"),
    }
}

async fn send_handoff_prompt(
    ctx: &SwitchCtx,
    orch_id: i64,
    old_pane_id: u64,
    cancel_rx: &mut watch::Receiver<bool>,
) -> bool {
    let res = tokio::select! {
        biased;
        ch = cancel_rx.changed() => {
            if ch.is_err() || *cancel_rx.borrow() {
                emit_failed(&ctx.events, orch_id, "cancelled");
                return false;
            }
            Ok(())
        }
        res = prompt::send_prompt(
            &ctx.pty,
            &ctx.status,
            old_pane_id,
            HANDOFF_PROMPT,
            DEFAULT_IDLE_WAIT,
        ) => res,
    };
    if res.is_err() {
        emit_failed(&ctx.events, orch_id, "timeout");
        return false;
    }
    true
}

async fn finish_switch(job: &SwitchJob, direct: bool) -> Result<(), CoreError> {
    let ctx = &job.ctx;
    archive_chat(
        &ctx.chat,
        &ctx.pty,
        &ctx.store,
        job.orch_id,
        &job.old_agent,
        job.old_pane_id,
    )?;
    let _ = ctx.pty.kill(job.old_pane_id);
    ctx.store.set_orchestrator_pane(job.orch_id, None)?;
    ctx.store
        .set_orchestrator_agent(job.orch_id, &job.target_agent)?;
    let new_pane_id = start_orch_ctx(ctx, job.orch_id).await?;
    if !direct {
        let _ = prompt::send_prompt(
            &ctx.pty,
            &ctx.status,
            new_pane_id,
            NEW_ORCH_PROMPT,
            DEFAULT_IDLE_WAIT,
        )
        .await;
    }
    emit_event(
        &ctx.events,
        topics::HANDOFF_DONE,
        json!({ "orchestrator_id": job.orch_id, "agent": job.target_agent, "direct": direct }),
    );
    Ok(())
}

async fn start_orch_ctx(ctx: &SwitchCtx, orch_id: i64) -> Result<u64, CoreError> {
    start_orchestrator_with(
        &ctx.store,
        &ctx.registry,
        &ctx.pty,
        &ctx.status,
        &ctx.chat,
        &ctx.wake,
        orch_id,
        StartOrchOptions::default(),
    )
    .await
}

fn emit_event(events: &broadcast::Sender<Event>, topic: &str, data: serde_json::Value) {
    let _ = events.send(Event::new(topic, data));
}

fn emit_failed(events: &broadcast::Sender<Event>, orch_id: i64, reason: &str) {
    emit_event(
        events,
        topics::HANDOFF_FAILED,
        json!({ "orchestrator_id": orch_id, "reason": reason }),
    );
}
