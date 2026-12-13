use pandora_proto::Event;
use serde_json::{json, Value};
use tokio::sync::broadcast;

use super::task_state::{can_transition, TaskState};
use super::tasks::emit_task_changed;
use super::wake::WakeCoordinator;
use crate::events::topics;
use crate::store::work::MessageRecord;
use crate::store::Store;
use crate::CoreError;

const VALID_KINDS: &[&str] = &["status", "worker_done", "question", "escalation"];

pub fn post_message(
    store: &Store,
    events: &broadcast::Sender<Event>,
    wake: &WakeCoordinator,
    worker_id: i64,
    kind: &str,
    body: Value,
) -> Result<MessageRecord, CoreError> {
    if !VALID_KINDS.contains(&kind) {
        return Err(CoreError::Invalid(format!("invalid message kind: {kind}")));
    }
    let worker = store
        .get_worker(worker_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such worker: {worker_id}")))?;
    let msg = store.insert_message(worker.orchestrator_id, Some(worker.id), kind, &body)?;
    apply_kind_effects(store, events, worker.id, worker.task_id, kind)?;
    let _ = events.send(Event::new(
        topics::INBOX_MESSAGE,
        json!({
            "orchestrator_id": worker.orchestrator_id,
            "message": msg,
        }),
    ));
    wake.notify_inbox(worker.orchestrator_id);
    Ok(msg)
}

pub fn list_messages(
    store: &Store,
    orchestrator_id: i64,
    unread_only: bool,
) -> Result<Vec<MessageRecord>, CoreError> {
    store
        .get_orchestrator(orchestrator_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {orchestrator_id}")))?;
    store.list_messages_filtered(orchestrator_id, unread_only)
}

pub fn mark_read(store: &Store, ids: &[i64]) -> Result<usize, CoreError> {
    store.mark_messages_read(ids)
}

fn apply_kind_effects(
    store: &Store,
    events: &broadcast::Sender<Event>,
    worker_id: i64,
    task_id: Option<i64>,
    kind: &str,
) -> Result<(), CoreError> {
    match kind {
        "worker_done" => {
            store.update_worker_status(worker_id, "done")?;
            transition_task_if_valid(store, events, task_id, TaskState::Review)?;
        }
        "escalation" => {
            transition_task_if_valid(store, events, task_id, TaskState::NeedsYou)?;
        }
        _ => {}
    }
    Ok(())
}

fn transition_task_if_valid(
    store: &Store,
    events: &broadcast::Sender<Event>,
    task_id: Option<i64>,
    target: TaskState,
) -> Result<(), CoreError> {
    let Some(tid) = task_id else {
        return Ok(());
    };
    let Some(task) = store.get_task(tid)? else {
        return Ok(());
    };
    let Ok(from) = task.status.parse::<TaskState>() else {
        return Ok(());
    };
    if can_transition(from, target) {
        store.update_task_status(tid, target.as_str())?;
        if let Some(updated) = store.get_task(tid)? {
            emit_task_changed(events, &updated);
        }
    }
    Ok(())
}
