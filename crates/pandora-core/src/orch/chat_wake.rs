use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use pandora_proto::Event;
use serde_json::Value;
use tokio::sync::mpsc;

use super::chat_dispatch::is_orchestration_enabled;
use crate::events::topics;
use crate::session::{SessionManager, SessionState};
use crate::store::work::MessageRecord;
use crate::store::Store;

pub fn is_wake_eligible_message(msg: &MessageRecord) -> bool {
    msg.worker_id.is_some()
        && matches!(msg.kind.as_str(), "worker_done" | "question" | "escalation")
}

pub fn format_worker_report(store: &Store, msg: &MessageRecord) -> Option<String> {
    if !is_wake_eligible_message(msg) {
        return None;
    }
    let worker_id = msg.worker_id?;
    let worker = store.get_worker(worker_id).ok().flatten()?;
    let task = worker
        .task_id
        .and_then(|tid| store.get_task(tid).ok().flatten());
    let (task_id, task_title) = match task {
        Some(t) => (t.id, t.title),
        None => (0, String::new()),
    };
    let verb = if msg.kind == "question" {
        "asked"
    } else {
        "reported"
    };
    let body = match &msg.body {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    Some(format!(
        "[Pandora] Sub-agent {} on task #{task_id} \"{task_title}\" {verb}: {body}",
        worker.agent
    ))
}

#[derive(Default)]
pub(super) struct ChatWakeState {
    session_states: HashMap<i64, SessionState>,
    in_flight: HashSet<i64>,
}

impl ChatWakeState {
    pub fn on_event(&mut self, event: &Event) -> Option<i64> {
        if event.topic != topics::SESSION_STATE {
            return None;
        }
        let orch_id = event.data.get("orchestrator_id").and_then(|v| v.as_i64())?;
        let state: SessionState = event
            .data
            .get("state")
            .cloned()
            .and_then(|v| serde_json::from_value(v).ok())?;
        self.session_states.insert(orch_id, state);
        (state == SessionState::Idle).then_some(orch_id)
    }

    pub fn on_send_finished(&mut self, orch_id: i64, succeeded: bool) {
        self.in_flight.remove(&orch_id);
        if !succeeded {
            self.session_states.insert(orch_id, SessionState::Idle);
        }
    }

    pub fn is_idle(&self, orch_id: i64) -> bool {
        self.session_states
            .get(&orch_id)
            .copied()
            .unwrap_or(SessionState::Idle)
            == SessionState::Idle
    }

    pub fn try_wake_chat(
        &mut self,
        store: &Arc<Store>,
        sessions: Option<&SessionManager>,
        orch_id: i64,
        done_tx: &mpsc::UnboundedSender<(i64, bool)>,
    ) -> bool {
        let Some(sessions) = sessions else {
            return false;
        };
        if self.in_flight.contains(&orch_id) || !self.is_idle(orch_id) {
            return false;
        }
        if !is_orchestration_enabled(store) {
            return false;
        }
        let Ok(Some(orch)) = store.get_orchestrator(orch_id) else {
            return false;
        };
        if orch.open_in != "chat" || orch.parent_id.is_some() || !orch.is_orchestrator {
            return false;
        }
        let Ok(unread) = store.list_messages_filtered(orch_id, true) else {
            return false;
        };
        let Some(msg) = unread.into_iter().find(is_wake_eligible_message) else {
            return false;
        };
        let Some(text) = format_worker_report(store, &msg) else {
            return false;
        };
        self.in_flight.insert(orch_id);
        self.session_states.insert(orch_id, SessionState::Working);
        let sessions = sessions.clone();
        let store = Arc::clone(store);
        let done_tx = done_tx.clone();
        tokio::spawn(async move {
            let ok = match sessions.send(orch_id, text).await {
                Ok(_) => {
                    let _ = store.mark_messages_read(&[msg.id]);
                    true
                }
                Err(err) => {
                    tracing::warn!(
                        orch_id,
                        msg_id = msg.id,
                        error = %err,
                        "failed to wake chat orchestrator"
                    );
                    false
                }
            };
            let _ = done_tx.send((orch_id, ok));
        });
        true
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn chat_wake_state_tracks_busy_and_wakes_on_idle() {
        let mut wake = ChatWakeState::default();
        assert!(wake.is_idle(10));

        let working = Event::new(
            topics::SESSION_STATE,
            json!({ "orchestrator_id": 10, "state": "working" }),
        );
        assert_eq!(wake.on_event(&working), None);
        assert!(!wake.is_idle(10));

        let idle = Event::new(
            topics::SESSION_STATE,
            json!({ "orchestrator_id": 10, "state": "idle" }),
        );
        assert_eq!(wake.on_event(&idle), Some(10));
        assert!(wake.is_idle(10));
    }
}
