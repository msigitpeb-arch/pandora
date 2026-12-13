use std::time::{Duration, Instant};

use super::rules::AgentState;
use super::tracker::{send_status_changed, PaneStatusEntry, StateMap, StatusTracker};

pub const HOOK_HOLD_DURATION: Duration = Duration::from_secs(30);

pub fn should_apply_screen(
    candidate: AgentState,
    hook_last_report: Option<Instant>,
    now: Instant,
) -> bool {
    if candidate == AgentState::Blocked {
        return true;
    }
    match hook_last_report {
        Some(last) => now.saturating_duration_since(last) >= HOOK_HOLD_DURATION,
        None => true,
    }
}

pub(super) fn apply_hook_state(
    states: &StateMap,
    pane_id: u64,
    agent_id: &str,
    state: AgentState,
    session_id: Option<String>,
    now: Instant,
) -> Option<String> {
    let mut guard = states.lock().ok()?;
    let entry = guard.entry(pane_id).or_insert_with(|| PaneStatusEntry {
        agent_id: agent_id.to_owned(),
        ..PaneStatusEntry::default()
    });
    if entry.agent_id.is_empty() {
        entry.agent_id = agent_id.to_owned();
    }
    entry.hook_last_report = Some(now);
    if let Some(sid) = session_id.filter(|s| !s.is_empty()) {
        entry.session_id = Some(sid);
    }
    if entry.state == Some(state) {
        None
    } else {
        entry.state = Some(state);
        Some(entry.agent_id.clone())
    }
}

impl StatusTracker {
    pub fn report_hook(
        &self,
        pane_id: u64,
        agent_id: &str,
        state: AgentState,
        session_id: Option<String>,
    ) {
        self.report_hook_at(pane_id, agent_id, state, session_id, Instant::now());
    }

    pub fn report_hook_at(
        &self,
        pane_id: u64,
        agent_id: &str,
        state: AgentState,
        session_id: Option<String>,
        now: Instant,
    ) {
        if let Some(agent) =
            apply_hook_state(&self.states, pane_id, agent_id, state, session_id, now)
        {
            send_status_changed(&self.events, pane_id, &agent, state);
        }
    }
}
