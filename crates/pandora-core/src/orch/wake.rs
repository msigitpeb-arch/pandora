use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use pandora_proto::Event;
use tokio::sync::{broadcast, mpsc};

use super::chat_wake::ChatWakeState;
use super::prompt;
use crate::pty::PtyManager;
use crate::session::SessionManager;
use crate::status::{AgentState, StatusTracker};
use crate::store::Store;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum WakeGate {
    #[default]
    Ready,
    SentWaitWorking,
    WorkingAfterSent,
}

#[derive(Debug, Default, Clone)]
pub struct WakePolicy {
    gate: WakeGate,
    last_state: Option<AgentState>,
}

impl WakePolicy {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn on_status(&mut self, state: AgentState) {
        self.last_state = Some(state);
        match (self.gate, state) {
            (WakeGate::SentWaitWorking, AgentState::Working) => {
                self.gate = WakeGate::WorkingAfterSent;
            }
            (WakeGate::WorkingAfterSent, AgentState::Idle) => {
                self.gate = WakeGate::Ready;
            }
            _ => {}
        }
    }

    pub fn should_wake(&self, unread_count: usize, pane_alive: bool) -> bool {
        pane_alive
            && unread_count > 0
            && self.gate == WakeGate::Ready
            && self.last_state == Some(AgentState::Idle)
    }

    pub fn mark_woken(&mut self) {
        self.gate = WakeGate::SentWaitWorking;
    }

    pub fn reset(&mut self) {
        self.gate = WakeGate::Ready;
        self.last_state = None;
    }
}

#[derive(Debug, Clone, Copy)]
enum WakeCmd {
    CheckOrch(i64),
    RegisterPane { orch_id: i64, pane_id: u64 },
}

#[derive(Clone)]
pub struct WakeCoordinator {
    store: Arc<Store>,
    pty: PtyManager,
    status: StatusTracker,
    events: broadcast::Sender<Event>,
    sessions: Option<SessionManager>,
    cmd_tx: Arc<Mutex<Option<mpsc::UnboundedSender<WakeCmd>>>>,
}

impl WakeCoordinator {
    pub fn new(
        store: Arc<Store>,
        pty: PtyManager,
        status: StatusTracker,
        events: broadcast::Sender<Event>,
    ) -> Self {
        Self {
            store,
            pty,
            status,
            events,
            sessions: None,
            cmd_tx: Arc::new(Mutex::new(None)),
        }
    }

    pub fn with_sessions(mut self, sessions: SessionManager) -> Self {
        self.sessions = Some(sessions);
        self
    }

    pub fn register_pane(&self, orch_id: i64, pane_id: u64) {
        self.send_cmd(WakeCmd::RegisterPane { orch_id, pane_id });
    }

    pub fn notify_inbox(&self, orch_id: i64) {
        self.send_cmd(WakeCmd::CheckOrch(orch_id));
    }

    fn send_cmd(&self, cmd: WakeCmd) {
        let Ok(mut guard) = self.cmd_tx.lock() else {
            return;
        };
        if let Some(tx) = guard.as_ref() {
            if tx.send(cmd).is_ok() {
                return;
            }
        }
        let (tx, rx) = mpsc::unbounded_channel();
        let _ = tx.send(cmd);
        *guard = Some(tx);
        spawn_wake_loop(
            Arc::clone(&self.store),
            self.pty.clone(),
            self.status.clone(),
            self.sessions.clone(),
            self.events.subscribe(),
            rx,
        );
    }
}

fn spawn_wake_loop(
    store: Arc<Store>,
    pty: PtyManager,
    status: StatusTracker,
    sessions: Option<SessionManager>,
    mut events_rx: broadcast::Receiver<Event>,
    mut cmd_rx: mpsc::UnboundedReceiver<WakeCmd>,
) {
    tokio::spawn(async move {
        let mut policies: HashMap<i64, WakePolicy> = HashMap::new();
        let mut pane_to_orch: HashMap<u64, i64> = HashMap::new();
        let mut chat_wake = ChatWakeState::default();
        let (chat_done_tx, mut chat_done_rx) = mpsc::unbounded_channel();
        loop {
            tokio::select! {
                cmd = cmd_rx.recv() => match cmd {
                    Some(WakeCmd::RegisterPane { orch_id, pane_id }) => {
                        pane_to_orch.retain(|_, &mut oid| oid != orch_id);
                        pane_to_orch.insert(pane_id, orch_id);
                        policies.entry(orch_id).or_default().reset();
                        if let Some(st) = status.status(pane_id) {
                            policies.entry(orch_id).or_default().on_status(st);
                        }
                        try_wake(&store, &pty, &status, orch_id, policies.entry(orch_id).or_default());
                    }
                    Some(WakeCmd::CheckOrch(orch_id)) => {
                        if !chat_wake.try_wake_chat(&store, sessions.as_ref(), orch_id, &chat_done_tx) {
                            let policy = policies.entry(orch_id).or_default();
                            try_wake(&store, &pty, &status, orch_id, policy);
                        }
                    }
                    None => break,
                },
                done = chat_done_rx.recv() => if let Some((orch_id, ok)) = done {
                    chat_wake.on_send_finished(orch_id, ok);
                },
                ev = events_rx.recv() => match ev {
                    Ok(event) => {
                        if let Some(orch_id) = chat_wake.on_event(&event) {
                            chat_wake.try_wake_chat(&store, sessions.as_ref(), orch_id, &chat_done_tx);
                        }
                        handle_event(
                            &event,
                            &store,
                            &pty,
                            &status,
                            &mut policies,
                            &pane_to_orch,
                        );
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {}
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    });
}

fn handle_event(
    event: &Event,
    store: &Store,
    pty: &PtyManager,
    status: &StatusTracker,
    policies: &mut HashMap<i64, WakePolicy>,
    pane_to_orch: &HashMap<u64, i64>,
) {
    if event.topic != "status_changed" {
        return;
    }
    let Some(pane_id) = event.data.get("pane_id").and_then(|v| v.as_u64()) else {
        return;
    };
    let Some(&orch_id) = pane_to_orch.get(&pane_id) else {
        return;
    };
    let Some(state) = parse_state_field(&event.data) else {
        return;
    };
    let policy = policies.entry(orch_id).or_default();
    policy.on_status(state);
    try_wake(store, pty, status, orch_id, policy);
}

fn parse_state_field(data: &serde_json::Value) -> Option<AgentState> {
    data.get("state")
        .cloned()
        .and_then(|v| serde_json::from_value(v).ok())
}

fn active_orch_pane(store: &Store, pty: &PtyManager, orch_id: i64) -> Option<u64> {
    let pane_id_i64 = store.get_orchestrator_pane(orch_id).ok().flatten()?;
    let pane_id = u64::try_from(pane_id_i64).ok()?;
    let alive = !pty.is_exited(pane_id).unwrap_or(true);
    alive.then_some(pane_id)
}

fn try_wake(
    store: &Store,
    pty: &PtyManager,
    status: &StatusTracker,
    orch_id: i64,
    policy: &mut WakePolicy,
) {
    let Some(pane_id) = active_orch_pane(store, pty, orch_id) else {
        return;
    };
    if let Some(st) = status.status(pane_id) {
        if policy.last_state.is_none() {
            policy.on_status(st);
        }
    }
    let unread = store.count_unread_messages(orch_id).unwrap_or(0);
    if !policy.should_wake(unread, true) {
        return;
    }
    let text =
        format!("Pandora: {unread} pesan baru dari worker. Baca dengan: pandora inbox check");
    if prompt::write_prompt_now(pty, pane_id, &text).is_ok() {
        policy.mark_woken();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wakes_once_when_idle_and_blocks_until_working_then_idle() {
        let mut policy = WakePolicy::new();
        policy.on_status(AgentState::Idle);
        assert!(policy.should_wake(1, true));
        policy.mark_woken();

        assert!(!policy.should_wake(2, true));
        policy.on_status(AgentState::Idle);
        assert!(!policy.should_wake(2, true));

        policy.on_status(AgentState::Working);
        assert!(!policy.should_wake(2, true));

        policy.on_status(AgentState::Idle);
        assert!(policy.should_wake(2, true));
    }

    #[test]
    fn waits_for_idle_when_message_arrives_while_working() {
        let mut policy = WakePolicy::new();
        policy.on_status(AgentState::Working);
        assert!(!policy.should_wake(1, true));

        policy.on_status(AgentState::Idle);
        assert!(policy.should_wake(1, true));
    }

    #[test]
    fn does_not_wake_when_no_unread_or_dead_pane() {
        let mut policy = WakePolicy::new();
        policy.on_status(AgentState::Idle);
        assert!(!policy.should_wake(0, true));
        assert!(!policy.should_wake(1, false));
    }
}
