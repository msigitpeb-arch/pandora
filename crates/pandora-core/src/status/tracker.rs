use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use pandora_proto::Event;
use serde_json::json;
use tokio::sync::broadcast;

use super::hook_hold::should_apply_screen;
use super::rules::{classify, AgentState, StatusRules};
use crate::events::topics;
use crate::pty::PtyManager;

pub const DEBOUNCE_DURATION: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, Default)]
pub(super) struct PaneStatusEntry {
    pub(super) agent_id: String,
    pub(super) state: Option<AgentState>,
    pub(super) hook_last_report: Option<Instant>,
    pub(super) session_id: Option<String>,
}

pub(super) type StateMap = Arc<Mutex<HashMap<u64, PaneStatusEntry>>>;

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

    pub fn sync(&mut self, state: Option<AgentState>) {
        if self.stable != state {
            self.stable = state;
            self.last_seen = state;
            self.since = None;
        }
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

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct PaneStatusSummary {
    pub pane_id: u64,
    pub agent: String,
    pub state: Option<AgentState>,
}

#[derive(Clone)]
pub struct StatusTracker {
    pub(super) states: StateMap,
    pty: PtyManager,
    pub(super) events: broadcast::Sender<Event>,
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
            .and_then(|g| g.get(&pane_id).and_then(|e| e.state))
    }

    pub fn list(&self) -> Vec<PaneStatusSummary> {
        let Ok(guard) = self.states.lock() else {
            return Vec::new();
        };
        let mut items: Vec<PaneStatusSummary> = guard
            .iter()
            .map(|(&pane_id, entry)| PaneStatusSummary {
                pane_id,
                agent: entry.agent_id.clone(),
                state: entry.state,
            })
            .collect();
        items.sort_by_key(|item| item.pane_id);
        items
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Event> {
        self.events.subscribe()
    }

    pub fn session_id(&self, pane_id: u64) -> Option<String> {
        self.states
            .lock()
            .ok()
            .and_then(|g| g.get(&pane_id).and_then(|e| e.session_id.clone()))
    }

    pub fn observe_screen_at(
        &self,
        pane_id: u64,
        agent_id: &str,
        candidate: AgentState,
        debouncer: &mut Debouncer,
        now: Instant,
    ) {
        let (allow, current_state) = {
            let Ok(guard) = self.states.lock() else {
                return;
            };
            let entry = guard.get(&pane_id);
            let hook_last = entry.and_then(|e| e.hook_last_report);
            let state = entry.and_then(|e| e.state);
            (should_apply_screen(candidate, hook_last, now), state)
        };
        if !allow {
            return;
        }
        debouncer.sync(current_state);
        if let Some(new_state) = debouncer.observe(candidate, now) {
            emit_state(pane_id, agent_id, new_state, &self.events, &self.states);
        }
    }

    pub fn track_pane(&self, pane_id: u64, agent_id: String, rules: StatusRules) {
        if let Ok(mut guard) = self.states.lock() {
            guard.insert(
                pane_id,
                PaneStatusEntry {
                    agent_id: agent_id.clone(),
                    ..PaneStatusEntry::default()
                },
            );
        }
        let Ok(output_rx) = self.pty.subscribe_output(pane_id) else {
            return;
        };
        let events_rx = self.events.subscribe();
        let tracker = self.clone();
        tokio::spawn(run_pane_tracker(
            pane_id, agent_id, rules, tracker, output_rx, events_rx,
        ));
    }
}

async fn run_pane_tracker(
    pane_id: u64,
    agent_id: String,
    rules: StatusRules,
    tracker: StatusTracker,
    mut output_rx: broadcast::Receiver<Vec<u8>>,
    mut events_rx: broadcast::Receiver<Event>,
) {
    let mut debouncer = Debouncer::new();
    if tracker.pty.is_exited(pane_id).unwrap_or(false) {
        if let Some(state) = debouncer.observe(AgentState::Done, Instant::now()) {
            emit_state(pane_id, &agent_id, state, &tracker.events, &tracker.states);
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
                        emit_state(pane_id, &agent_id, state, &tracker.events, &tracker.states);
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
                        emit_state(pane_id, &agent_id, state, &tracker.events, &tracker.states);
                    }
                    break;
                }
            },
            () = sleep_until_opt(next_check), if next_check.is_some() => {
                evaluate_screen(pane_id, &agent_id, &rules, &tracker, &mut debouncer);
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
    event.topic == topics::PANE_EXITED
        && event.data.get("id").and_then(|v| v.as_u64()) == Some(pane_id)
}

fn evaluate_screen(
    pane_id: u64,
    agent_id: &str,
    rules: &StatusRules,
    tracker: &StatusTracker,
    debouncer: &mut Debouncer,
) {
    let Ok(lines) = tracker.pty.screen_lines(pane_id) else {
        return;
    };
    let Some(candidate) = classify(rules, &lines) else {
        return;
    };
    tracker.observe_screen_at(pane_id, agent_id, candidate, debouncer, Instant::now());
}

fn emit_state(
    pane_id: u64,
    agent_id: &str,
    state: AgentState,
    events: &broadcast::Sender<Event>,
    states: &StateMap,
) {
    if let Ok(mut guard) = states.lock() {
        let entry = guard.entry(pane_id).or_insert_with(|| PaneStatusEntry {
            agent_id: agent_id.to_owned(),
            ..PaneStatusEntry::default()
        });
        entry.state = Some(state);
    }
    send_status_changed(events, pane_id, agent_id, state);
}

pub(super) fn send_status_changed(
    events: &broadcast::Sender<Event>,
    pane_id: u64,
    agent_id: &str,
    state: AgentState,
) {
    let _ = events.send(Event::new(
        topics::STATUS_CHANGED,
        json!({ "pane_id": pane_id, "agent": agent_id, "state": state }),
    ));
}

#[cfg(test)]
#[path = "tracker_tests.rs"]
mod tests;
