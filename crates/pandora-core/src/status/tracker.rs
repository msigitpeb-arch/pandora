use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use pandora_proto::Event;
use serde_json::json;
use tokio::sync::broadcast;

use super::rules::{classify, AgentState, StatusRules};
use crate::pty::PtyManager;

pub const DEBOUNCE_DURATION: Duration = Duration::from_millis(300);

type StateMap = Arc<Mutex<HashMap<u64, Option<AgentState>>>>;

#[derive(Debug, Default, Clone)]
pub struct Debouncer {
    last_seen: Option<AgentState>,
    stable: Option<AgentState>,
    since: Option<Instant>,
}

impl Debouncer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn current(&self) -> Option<AgentState> {
        self.stable
    }

    pub fn is_pending(&self) -> bool {
        self.last_seen.is_some() && self.last_seen != self.stable
    }

    pub fn observe(&mut self, state: AgentState, now: Instant) -> Option<AgentState> {
        if state == AgentState::Done {
            return self.mark_done(now);
        }
        if self.stable == Some(state) {
            self.last_seen = Some(state);
            self.since = Some(now);
            return None;
        }
        if self.last_seen == Some(state) {
            let elapsed = self
                .since
                .is_some_and(|t| now.saturating_duration_since(t) >= DEBOUNCE_DURATION);
            if elapsed {
                self.stable = Some(state);
                return Some(state);
            }
            return None;
        }
        self.last_seen = Some(state);
        self.since = Some(now);
        None
    }

    fn mark_done(&mut self, now: Instant) -> Option<AgentState> {
        if self.stable == Some(AgentState::Done) {
            return None;
        }
        self.last_seen = Some(AgentState::Done);
        self.stable = Some(AgentState::Done);
        self.since = Some(now);
        Some(AgentState::Done)
    }
}

#[derive(Clone)]
pub struct StatusTracker {
    states: StateMap,
    pty: PtyManager,
    events: broadcast::Sender<Event>,
}

impl StatusTracker {
    pub fn new(pty: PtyManager, events: broadcast::Sender<Event>) -> Self {
        Self {
            states: Arc::new(Mutex::new(HashMap::new())),
            pty,
            events,
        }
    }

    pub fn status(&self, pane_id: u64) -> Option<AgentState> {
        self.states
            .lock()
            .ok()
            .and_then(|g| g.get(&pane_id).copied().flatten())
    }

    pub fn track_pane(&self, pane_id: u64, agent_id: String, rules: StatusRules) {
        if let Ok(mut guard) = self.states.lock() {
            guard.insert(pane_id, None);
        }
        let Ok(output_rx) = self.pty.subscribe_output(pane_id) else {
            return;
        };
        let events_rx = self.events.subscribe();
        let pty = self.pty.clone();
        let events = self.events.clone();
        let states = Arc::clone(&self.states);
        tokio::spawn(run_pane_tracker(
            pane_id, agent_id, rules, pty, events, output_rx, events_rx, states,
        ));
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_pane_tracker(
    pane_id: u64,
    agent_id: String,
    rules: StatusRules,
    pty: PtyManager,
    events: broadcast::Sender<Event>,
    mut output_rx: broadcast::Receiver<Vec<u8>>,
    mut events_rx: broadcast::Receiver<Event>,
    states: StateMap,
) {
    let mut debouncer = Debouncer::new();
    if pty.is_exited(pane_id).unwrap_or(false) {
        if let Some(state) = debouncer.observe(AgentState::Done, Instant::now()) {
            emit_state(pane_id, &agent_id, state, &events, &states);
        }
        return;
    }

    let mut last_eval: Option<tokio::time::Instant> = None;
    let mut dirty = false;
    loop {
        let next_check = next_eval_instant(dirty, debouncer.is_pending(), last_eval);
        tokio::select! {
            ev = events_rx.recv() => match ev {
                Ok(event) if is_pane_exited(&event, pane_id) => {
                    if let Some(state) = debouncer.observe(AgentState::Done, Instant::now()) {
                        emit_state(pane_id, &agent_id, state, &events, &states);
                    }
                    break;
                }
                Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(broadcast::error::RecvError::Closed) => break,
            },
            chunk = output_rx.recv() => match chunk {
                Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => {
                    dirty = true;
                    drain_output(&mut output_rx);
                }
                Err(broadcast::error::RecvError::Closed) => {
                    if let Some(state) = debouncer.observe(AgentState::Done, Instant::now()) {
                        emit_state(pane_id, &agent_id, state, &events, &states);
                    }
                    break;
                }
            },
            () = sleep_until_opt(next_check), if next_check.is_some() => {
                evaluate_screen(pane_id, &agent_id, &rules, &pty, &events, &states, &mut debouncer);
                dirty = false;
                last_eval = Some(tokio::time::Instant::now());
            }
        }
    }
}

fn next_eval_instant(
    dirty: bool,
    pending: bool,
    last_eval: Option<tokio::time::Instant>,
) -> Option<tokio::time::Instant> {
    if !dirty && !pending {
        return None;
    }
    Some(match last_eval {
        Some(t) => t + DEBOUNCE_DURATION,
        None => tokio::time::Instant::now(),
    })
}

async fn sleep_until_opt(until: Option<tokio::time::Instant>) {
    if let Some(t) = until {
        tokio::time::sleep_until(t).await;
    }
}

fn drain_output(rx: &mut broadcast::Receiver<Vec<u8>>) {
    while matches!(
        rx.try_recv(),
        Ok(_) | Err(broadcast::error::TryRecvError::Lagged(_))
    ) {}
}

fn is_pane_exited(event: &Event, pane_id: u64) -> bool {
    event.topic == "pane_exited" && event.data.get("id").and_then(|v| v.as_u64()) == Some(pane_id)
}

fn evaluate_screen(
    pane_id: u64,
    agent_id: &str,
    rules: &StatusRules,
    pty: &PtyManager,
    events: &broadcast::Sender<Event>,
    states: &StateMap,
    debouncer: &mut Debouncer,
) {
    let Ok(lines) = pty.screen_lines(pane_id) else {
        return;
    };
    let Some(candidate) = classify(rules, &lines) else {
        return;
    };
    if let Some(new_state) = debouncer.observe(candidate, Instant::now()) {
        emit_state(pane_id, agent_id, new_state, events, states);
    }
}

fn emit_state(
    pane_id: u64,
    agent_id: &str,
    state: AgentState,
    events: &broadcast::Sender<Event>,
    states: &StateMap,
) {
    if let Ok(mut guard) = states.lock() {
        guard.insert(pane_id, Some(state));
    }
    let _ = events.send(Event::new(
        "status_changed",
        json!({ "pane_id": pane_id, "agent": agent_id, "state": state }),
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_observation_does_not_change_state() {
        let mut d = Debouncer::new();
        let t0 = Instant::now();
        assert_eq!(d.observe(AgentState::Working, t0), None);
        assert_eq!(d.current(), None);
    }

    #[test]
    fn two_observations_at_least_300ms_apart_change_state() {
        let mut d = Debouncer::new();
        let t0 = Instant::now();
        assert_eq!(d.observe(AgentState::Working, t0), None);
        assert_eq!(
            d.observe(AgentState::Working, t0 + Duration::from_millis(299)),
            None
        );
        assert_eq!(
            d.observe(AgentState::Working, t0 + Duration::from_millis(300)),
            Some(AgentState::Working)
        );
        assert_eq!(d.current(), Some(AgentState::Working));
    }

    #[test]
    fn flicker_a_b_a_does_not_trigger_b() {
        let mut d = Debouncer::new();
        let t0 = Instant::now();
        assert_eq!(d.observe(AgentState::Working, t0), None);
        assert_eq!(
            d.observe(AgentState::Working, t0 + Duration::from_millis(300)),
            Some(AgentState::Working)
        );

        let t1 = t0 + Duration::from_millis(500);
        assert_eq!(d.observe(AgentState::Blocked, t1), None);
        assert_eq!(
            d.observe(AgentState::Working, t1 + Duration::from_millis(100)),
            None
        );
        assert_eq!(
            d.observe(AgentState::Blocked, t1 + Duration::from_millis(400)),
            None
        );
        assert_eq!(d.current(), Some(AgentState::Working));
    }

    #[test]
    fn done_transitions_immediately() {
        let mut d = Debouncer::new();
        let t0 = Instant::now();
        assert_eq!(d.observe(AgentState::Done, t0), Some(AgentState::Done));
        assert_eq!(d.current(), Some(AgentState::Done));
        assert_eq!(
            d.observe(AgentState::Done, t0 + Duration::from_millis(10)),
            None
        );
    }
}
