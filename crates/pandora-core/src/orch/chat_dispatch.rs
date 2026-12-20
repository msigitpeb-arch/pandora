use std::sync::Arc;

use pandora_proto::Event;
use serde_json::{json, Value};

use super::rpc_create::validate_chat_mode;
use super::task_state::{validate_transition, TaskState};
use super::tasks::{
    emit_task_changed, format_task_prompt, require_orchestrator, require_task,
    resolve_worker_agent, DispatchResult,
};
use crate::events::topics;
use crate::project::{CreateOrchOptions, ProjectService};
use crate::server::CoreState;
use crate::store::orchestrator::Orchestrator;
use crate::store::Store;
use crate::CoreError;

pub const DEFAULT_MAX_WORKERS: usize = 3;

fn read_bool_setting(store: &Store, key: &str) -> bool {
    match store.get_setting(key) {
        Ok(Some(Value::Bool(b))) => b,
        Ok(Some(Value::String(s))) => s == "true",
        _ => false,
    }
}

pub(crate) fn is_orchestration_enabled(store: &Store) -> bool {
    read_bool_setting(store, "orchestration.enabled")
}

pub(crate) fn is_subagent_auto_allow(store: &Store) -> bool {
    is_orchestration_enabled(store)
        && read_bool_setting(store, "orchestration.auto_allow_subagents")
}

pub(crate) fn max_workers_limit(store: &Store) -> usize {
    match store.get_setting("orchestration.max_workers") {
        Ok(Some(Value::Number(n))) => n
            .as_u64()
            .map(|v| v as usize)
            .unwrap_or(DEFAULT_MAX_WORKERS),
        Ok(Some(Value::String(s))) => s.parse::<usize>().unwrap_or(DEFAULT_MAX_WORKERS),
        _ => DEFAULT_MAX_WORKERS,
    }
}

pub async fn dispatch_chat_task(
    state: &CoreState,
    task_id: i64,
    agent_override: Option<&str>,
) -> Result<DispatchResult, CoreError> {
    if !is_orchestration_enabled(&state.store) {
        return Err(CoreError::Invalid(
            "Orchestrator mode is off. Turn it on in Settings > Orchestration.".into(),
        ));
    }
    let task = require_task(&state.store, task_id)?;
    let from: TaskState = task.status.parse()?;
    validate_transition(from, TaskState::OnGoing)?;
    let root = require_orchestrator(&state.store, task.orchestrator_id)?;
    if root.parent_id.is_some() || !root.is_orchestrator {
        return Err(CoreError::Invalid(
            "Only a workspace orchestrator can start sub-agents.".into(),
        ));
    }
    let running = state.store.count_running_chat_workers(root.id)?;
    let max_workers = max_workers_limit(&state.store);
    if running >= max_workers {
        return Err(CoreError::Invalid(format!(
            "{running} sub-agents are already running. Wait for one to finish."
        )));
    }
    let agent = resolve_worker_agent(agent_override, task.agent.as_deref(), &root.agent)?;
    validate_chat_mode(state, &agent)?;
    let child = create_child_chat(state, &root, &agent, &task.title).await?;
    let worker = state
        .store
        .insert_worker(root.id, Some(task_id), &agent, None, "running")?;
    state
        .store
        .update_worker_chat_orch(worker.id, Some(child.id))?;
    state
        .store
        .update_task_status(task_id, TaskState::OnGoing.as_str())?;
    let updated_task = require_task(&state.store, task_id)?;
    emit_task_changed(&state.events, &updated_task);
    let prompt_text = format_task_prompt(&updated_task.title, &updated_task.spec);
    spawn_chat_prompt(state, child.id, worker.id, task_id, prompt_text);
    let updated_worker = state
        .store
        .get_worker(worker.id)?
        .ok_or_else(|| CoreError::Store("worker disappeared after insert".into()))?;
    Ok(DispatchResult {
        task: updated_task,
        worker: updated_worker,
        pane_id: 0,
        chat_orch_id: Some(child.id),
    })
}

async fn create_child_chat(
    state: &CoreState,
    root: &Orchestrator,
    agent: &str,
    title: &str,
) -> Result<Orchestrator, CoreError> {
    let store = Arc::clone(&state.store);
    let data_dir = state.data_dir.clone();
    let (project_id, root_id, agent_owned, title_owned) =
        (root.project_id, root.id, agent.to_owned(), title.to_owned());
    let mut child = tokio::task::spawn_blocking(move || {
        ProjectService::new(&store, &data_dir).create_orchestrator_with(CreateOrchOptions {
            project_id,
            parent_id: Some(root_id),
            agent: Some(&agent_owned),
            title: &title_owned,
            name: None,
            branch: None,
            base: None,
        })
    })
    .await
    .map_err(|e| CoreError::Invalid(e.to_string()))??;
    state.store.set_orchestrator_open_in(child.id, "chat")?;
    child.open_in = "chat".to_owned();
    if !title.trim().is_empty() {
        state.store.set_orchestrator_title(child.id, title)?;
        child.title = Some(title.to_owned());
    }
    let _ = state.events.send(Event::new(
        topics::ORCH_CHANGED,
        json!({ "orchestrator": &child }),
    ));
    Ok(child)
}

fn spawn_chat_prompt(
    state: &CoreState,
    child_orch_id: i64,
    worker_id: i64,
    task_id: i64,
    prompt_text: String,
) {
    let sessions = state.sessions.clone();
    let store = Arc::clone(&state.store);
    tokio::spawn(async move {
        if let Err(err) = sessions.send(child_orch_id, prompt_text).await {
            tracing::warn!(
                task_id,
                worker_id,
                child_orch_id,
                error = %err,
                "failed to send task prompt to child chat"
            );
            let _ = store.update_worker_status(worker_id, "prompt_failed");
        }
    });
}
