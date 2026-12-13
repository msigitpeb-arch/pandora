use std::sync::Arc;

use pandora_proto::Event;
use serde_json::json;
use tokio::sync::{broadcast, watch};
use tokio::task::JoinHandle;

use super::topics;
use crate::server::Exit;
use crate::store::notification::{NewNotification, NotificationRecord};
use crate::store::Store;
use crate::CoreError;

pub fn spawn(
    store: Arc<Store>,
    events: broadcast::Sender<Event>,
    shutdown_rx: watch::Receiver<Option<Exit>>,
) -> JoinHandle<()> {
    tokio::spawn(run(store, events, shutdown_rx))
}

async fn run(
    store: Arc<Store>,
    events: broadcast::Sender<Event>,
    mut shutdown_rx: watch::Receiver<Option<Exit>>,
) {
    let mut rx = events.subscribe();
    loop {
        tokio::select! {
            changed = shutdown_rx.changed() => {
                if changed.is_err() || shutdown_rx.borrow().is_some() {
                    break;
                }
            }
            ev = rx.recv() => match ev {
                Ok(event) => {
                    if let Err(err) = process_event(&store, &events, &event) {
                        tracing::warn!(error = %err, topic = %event.topic, "notification failed");
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    }
}

pub fn process_event(
    store: &Store,
    events: &broadcast::Sender<Event>,
    event: &Event,
) -> Result<(), CoreError> {
    let inserted = match event.topic.as_str() {
        topics::INBOX_MESSAGE => handle_inbox_message(store, event)?,
        topics::STATUS_CHANGED => handle_status_changed(store, event)?,
        topics::HANDOFF_FAILED => handle_handoff_failed(store, event)?,
        _ => None,
    };
    if let Some(rec) = inserted {
        emit_notification(events, &rec);
    }
    Ok(())
}

fn handle_inbox_message(
    store: &Store,
    event: &Event,
) -> Result<Option<NotificationRecord>, CoreError> {
    let msg = &event.data["message"];
    let Some(msg_kind) = msg["kind"].as_str() else {
        return Ok(None);
    };
    let orch_id = event.data["orchestrator_id"]
        .as_i64()
        .or_else(|| msg["orchestrator_id"].as_i64());
    let worker_id = msg["worker_id"].as_i64();
    let worker = worker_id.and_then(|wid| store.get_worker(wid).ok().flatten());
    let pane_id = worker.as_ref().and_then(|w| w.pane_id);
    let task_id = worker.as_ref().and_then(|w| w.task_id);

    let (kind, action, title) = match msg_kind {
        "question" => (
            "question",
            "reply",
            worker_id.map_or_else(
                || "Worker bertanya".into(),
                |w| format!("Worker {w} bertanya"),
            ),
        ),
        "worker_done" => (
            "review",
            "review",
            task_id.map_or_else(
                || "Task siap direview".into(),
                |t| format!("Task {t} siap direview"),
            ),
        ),
        "escalation" => (
            "needs_you",
            "reply",
            worker_id.map_or_else(
                || "Worker butuh bantuan".into(),
                |w| format!("Worker {w} butuh bantuan"),
            ),
        ),
        _ => return Ok(None),
    };

    let rec = store.insert_notification(NewNotification {
        kind,
        orchestrator_id: orch_id,
        pane_id,
        task_id,
        title: &title,
        action: Some(action),
    })?;
    Ok(Some(rec))
}

fn handle_status_changed(
    store: &Store,
    event: &Event,
) -> Result<Option<NotificationRecord>, CoreError> {
    if event.data["state"].as_str() != Some("blocked") {
        return Ok(None);
    }
    let Some(pane_id) = event.data["pane_id"]
        .as_u64()
        .and_then(|v| i64::try_from(v).ok())
    else {
        return Ok(None);
    };
    if store.has_unread_pane_notification(pane_id, "agent_blocked")? {
        return Ok(None);
    }
    let title = format!("Pane {pane_id} diblokir");
    let rec = store.insert_notification(NewNotification {
        kind: "agent_blocked",
        orchestrator_id: None,
        pane_id: Some(pane_id),
        task_id: None,
        title: &title,
        action: Some("open_pane"),
    })?;
    Ok(Some(rec))
}

fn handle_handoff_failed(
    store: &Store,
    event: &Event,
) -> Result<Option<NotificationRecord>, CoreError> {
    let Some(orch_id) = event.data["orchestrator_id"].as_i64() else {
        return Ok(None);
    };
    let title = format!("Handoff orchestrator {orch_id} gagal");
    let rec = store.insert_notification(NewNotification {
        kind: "handoff_failed",
        orchestrator_id: Some(orch_id),
        pane_id: None,
        task_id: None,
        title: &title,
        action: Some("open_orchestrator"),
    })?;
    Ok(Some(rec))
}

fn emit_notification(events: &broadcast::Sender<Event>, rec: &NotificationRecord) {
    let _ = events.send(Event::new(
        topics::NOTIFICATION,
        json!({
            "id": rec.id,
            "kind": rec.kind,
            "title": rec.title,
            "action": rec.action,
            "orchestrator_id": rec.orchestrator_id,
            "pane_id": rec.pane_id,
            "task_id": rec.task_id,
        }),
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_blocked_dedups_until_marked_read() {
        let store = Store::open_in_memory().unwrap();
        let (events_tx, mut events_rx) = broadcast::channel(8);
        let ev = Event::new(
            topics::STATUS_CHANGED,
            json!({ "pane_id": 7, "agent": "claude", "state": "blocked" }),
        );

        process_event(&store, &events_tx, &ev).unwrap();
        process_event(&store, &events_tx, &ev).unwrap();

        let unread = store.list_notifications(true, 10).unwrap();
        assert_eq!(unread.len(), 1);
        assert_eq!(unread[0].kind, "agent_blocked");
        assert_eq!(unread[0].action.as_deref(), Some("open_pane"));
        assert!(events_rx.try_recv().is_ok());
        assert!(events_rx.try_recv().is_err());

        store.mark_notifications_read(&[unread[0].id]).unwrap();
        process_event(&store, &events_tx, &ev).unwrap();
        assert_eq!(store.list_notifications(true, 10).unwrap().len(), 1);
        assert_eq!(store.list_notifications(false, 10).unwrap().len(), 2);
    }
}
