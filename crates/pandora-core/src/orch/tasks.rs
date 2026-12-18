use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use pandora_proto::Event;
use serde::Serialize;
use serde_json::json;
use tokio::sync::broadcast;

use super::prompt::{self, DEFAULT_IDLE_WAIT};
use super::task_state::{validate_transition, TaskState};
use crate::agents::LaunchOptions;
use crate::events::topics;
use crate::rpc_agent::{start_agent_pane, AgentStartConfig};
use crate::server::CoreState;
use crate::store::work::{Task, Worker};
use crate::store::Store;
use crate::CoreError;

const WORKER_HELP: &str =
    "Laporkan progres atau hasil lewat: pandora worker <status|done|ask|escalate> \"<teks>\"";

#[derive(Debug, Clone, Serialize)]
pub struct DispatchResult {
    pub task: Task,
    pub worker: Worker,
    pub pane_id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_orch_id: Option<i64>,
}

pub fn create_task(
    store: &Store,
    events: &broadcast::Sender<Event>,
    orchestrator_id: i64,
    title: &str,
    spec: &str,
    agent: Option<&str>,
) -> Result<Task, CoreError> {
    if title.trim().is_empty() {
        return Err(CoreError::Invalid("task title must not be empty".into()));
    }
    if let Some(a) = agent {
        if a.trim().is_empty() {
            return Err(CoreError::Invalid("agent must not be empty".into()));
        }
    }
    require_orchestrator(store, orchestrator_id)?;
    let task = store.insert_task(
        orchestrator_id,
        title,
        spec,
        agent,
        TaskState::Ready.as_str(),
    )?;
    emit_task_changed(events, &task);
    Ok(task)
}

pub fn list_tasks(store: &Store, orchestrator_id: i64) -> Result<Vec<Task>, CoreError> {
    require_orchestrator(store, orchestrator_id)?;
    store.list_tasks(orchestrator_id)
}

pub fn list_workers(store: &Store, orchestrator_id: i64) -> Result<Vec<Worker>, CoreError> {
    require_orchestrator(store, orchestrator_id)?;
    store.list_workers(orchestrator_id)
}

pub fn set_task_status(
    store: &Store,
    events: &broadcast::Sender<Event>,
    task_id: i64,
    status_str: &str,
) -> Result<Task, CoreError> {
    let to: TaskState = status_str.parse()?;
    let task = require_task(store, task_id)?;
    let from: TaskState = task.status.parse()?;
    validate_transition(from, to)?;
    store.update_task_status(task_id, to.as_str())?;
    let updated = require_task(store, task_id)?;
    emit_task_changed(events, &updated);
    Ok(updated)
}

struct DispatchTarget {
    orch_id: i64,
    cwd: PathBuf,
    agent: String,
}

pub async fn dispatch_task(
    state: &CoreState,
    task_id: i64,
    agent_override: Option<&str>,
) -> Result<DispatchResult, CoreError> {
    let target = prepare_dispatch(&state.store, task_id, agent_override)?;
    let worker = state.store.insert_worker(
        target.orch_id,
        Some(task_id),
        &target.agent,
        None,
        "running",
    )?;
    let pane_id = spawn_worker_pane(
        state,
        &target.agent,
        target.cwd,
        target.orch_id,
        worker.id,
        task_id,
    )
    .await?;
    state
        .store
        .update_worker_pane(worker.id, Some(pane_id as i64))?;
    finish_dispatch(state, task_id, worker.id, pane_id)
}

fn prepare_dispatch(
    store: &Store,
    task_id: i64,
    agent_override: Option<&str>,
) -> Result<DispatchTarget, CoreError> {
    let task = require_task(store, task_id)?;
    let from: TaskState = task.status.parse()?;
    validate_transition(from, TaskState::OnGoing)?;
    let orch = require_orchestrator(store, task.orchestrator_id)?;
    let cwd = orch
        .worktree_path
        .map(PathBuf::from)
        .ok_or_else(|| CoreError::Invalid("orchestrator has no worktree".into()))?;
    let agent = resolve_worker_agent(agent_override, task.agent.as_deref(), &orch.agent)?;
    Ok(DispatchTarget {
        orch_id: orch.id,
        cwd,
        agent,
    })
}

async fn spawn_worker_pane(
    state: &CoreState,
    agent: &str,
    cwd: PathBuf,
    orch_id: i64,
    worker_id: i64,
    task_id: i64,
) -> Result<u64, CoreError> {
    let cfg = AgentStartConfig {
        agent: agent.to_owned(),
        cwd,
        opts: LaunchOptions::default(),
        cols: 80,
        rows: 24,
        env_overrides: worker_env(orch_id, worker_id, task_id),
    };
    match start_agent_pane(&state.registry, &state.pty, &state.status, &state.chat, cfg).await {
        Ok(id) => Ok(id),
        Err(err) => {
            let _ = state.store.update_worker_status(worker_id, "failed");
            Err(err)
        }
    }
}

fn finish_dispatch(
    state: &CoreState,
    task_id: i64,
    worker_id: i64,
    pane_id: u64,
) -> Result<DispatchResult, CoreError> {
    state
        .store
        .update_task_status(task_id, TaskState::OnGoing.as_str())?;
    let updated_task = require_task(&state.store, task_id)?;
    emit_task_changed(&state.events, &updated_task);
    let prompt_text = format_task_prompt(&updated_task.title, &updated_task.spec);
    spawn_prompt_delivery(state, task_id, worker_id, pane_id, prompt_text);
    let updated_worker = state
        .store
        .get_worker(worker_id)?
        .ok_or_else(|| CoreError::Store("worker disappeared after insert".into()))?;
    Ok(DispatchResult {
        task: updated_task,
        worker: updated_worker,
        pane_id,
        chat_orch_id: None,
    })
}

fn spawn_prompt_delivery(
    state: &CoreState,
    task_id: i64,
    worker_id: i64,
    pane_id: u64,
    prompt_text: String,
) {
    let store = Arc::clone(&state.store);
    let pty = state.pty.clone();
    let status = state.status.clone();
    tokio::spawn(async move {
        if let Err(err) =
            prompt::send_prompt(&pty, &status, pane_id, &prompt_text, DEFAULT_IDLE_WAIT).await
        {
            tracing::warn!(
                task_id,
                worker_id,
                pane_id,
                error = %err,
                "failed to send task prompt"
            );
            let _ = store.update_worker_status(worker_id, "prompt_failed");
        }
    });
}

pub(crate) fn resolve_worker_agent(
    override_agent: Option<&str>,
    task_agent: Option<&str>,
    orch_agent: &str,
) -> Result<String, CoreError> {
    let chosen = override_agent
        .or(task_agent)
        .unwrap_or(orch_agent)
        .trim()
        .to_owned();
    if chosen.is_empty() {
        return Err(CoreError::Invalid("agent must not be empty".into()));
    }
    Ok(chosen)
}

fn worker_env(orch_id: i64, worker_id: i64, task_id: i64) -> BTreeMap<String, String> {
    let mut env = BTreeMap::new();
    env.insert("PANDORA_ORCH_ID".into(), orch_id.to_string());
    env.insert("PANDORA_WORKER_ID".into(), worker_id.to_string());
    env.insert("PANDORA_TASK_ID".into(), task_id.to_string());
    env.insert("PANDORA_ROLE".into(), "worker".into());
    env.insert("PANDORA_HELP".into(), WORKER_HELP.into());
    env
}

pub(crate) fn format_task_prompt(title: &str, spec: &str) -> String {
    let closing = "Kalau selesai, jalankan: pandora worker done \"<ringkasan>\". Jika ada pertanyaan, jalankan: pandora worker ask \"<pertanyaan>\"";
    if spec.trim().is_empty() {
        format!("{title}\n\n{closing}")
    } else {
        format!("{title}\n\n{spec}\n\n{closing}")
    }
}

pub(crate) fn emit_task_changed(events: &broadcast::Sender<Event>, task: &Task) {
    let _ = events.send(Event::new(
        topics::TASK_CHANGED,
        json!({
            "task_id": task.id,
            "orchestrator_id": task.orchestrator_id,
            "status": task.status,
        }),
    ));
}

pub(crate) fn require_orchestrator(
    store: &Store,
    orchestrator_id: i64,
) -> Result<crate::store::orchestrator::Orchestrator, CoreError> {
    store
        .get_orchestrator(orchestrator_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {orchestrator_id}")))
}

pub(crate) fn require_task(store: &Store, task_id: i64) -> Result<Task, CoreError> {
    store
        .get_task(task_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such task: {task_id}")))
}
