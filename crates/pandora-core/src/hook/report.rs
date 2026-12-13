use crate::status::{AgentState, StatusTracker};

pub fn map_claude_event(event: &str) -> Option<AgentState> {
    match event {
        "UserPromptSubmit" | "PreToolUse" => Some(AgentState::Working),
        "Notification" => Some(AgentState::Blocked),
        "Stop" => Some(AgentState::Idle),
        "SessionEnd" => Some(AgentState::Done),
        _ => None,
    }
}

pub fn apply_report(
    status: &StatusTracker,
    pane_id: u64,
    agent: &str,
    session_id: Option<String>,
    event: &str,
) -> bool {
    if agent != "claude" {
        return false;
    }
    let Some(state) = map_claude_event(event) else {
        return false;
    };
    status.report_hook(pane_id, agent, state, session_id);
    true
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use tokio::sync::broadcast;

    use super::*;
    use crate::pty::PtyManager;
    use crate::status::{Debouncer, DEBOUNCE_DURATION, HOOK_HOLD_DURATION};

    fn make_tracker() -> (StatusTracker, broadcast::Receiver<pandora_proto::Event>) {
        let (events_tx, events_rx) = broadcast::channel(16);
        let pty = PtyManager::new(events_tx.clone());
        (StatusTracker::new(pty, events_tx), events_rx)
    }

    #[test]
    fn maps_claude_events_and_ignores_unknown() {
        assert_eq!(
            map_claude_event("UserPromptSubmit"),
            Some(AgentState::Working)
        );
        assert_eq!(map_claude_event("PreToolUse"), Some(AgentState::Working));
        assert_eq!(map_claude_event("Notification"), Some(AgentState::Blocked));
        assert_eq!(map_claude_event("Stop"), Some(AgentState::Idle));
        assert_eq!(map_claude_event("SessionEnd"), Some(AgentState::Done));
        assert_eq!(map_claude_event("PostToolUse"), None);
    }

    #[test]
    fn hook_report_notification_sets_blocked_and_emits_event() {
        let (tracker, mut rx) = make_tracker();
        let applied = apply_report(
            &tracker,
            7,
            "claude",
            Some("sess-abc".into()),
            "Notification",
        );
        assert!(applied);
        assert_eq!(tracker.status(7), Some(AgentState::Blocked));
        assert_eq!(tracker.session_id(7).as_deref(), Some("sess-abc"));

        let ev = rx.try_recv().unwrap();
        assert_eq!(ev.topic, "status_changed");
        assert_eq!(ev.data["pane_id"].as_u64(), Some(7));
        assert_eq!(ev.data["agent"].as_str(), Some("claude"));
        assert_eq!(ev.data["state"].as_str(), Some("blocked"));
    }

    #[test]
    fn hook_holds_non_blocked_screen_for_30s_but_allows_blocked() {
        let (tracker, _rx) = make_tracker();
        let mut debouncer = Debouncer::new();
        let t0 = Instant::now();

        tracker.report_hook_at(1, "claude", AgentState::Idle, Some("s1".into()), t0);
        assert_eq!(tracker.status(1), Some(AgentState::Idle));

        let t1 = t0 + Duration::from_secs(5);
        tracker.observe_screen_at(1, "claude", AgentState::Working, &mut debouncer, t1);
        tracker.observe_screen_at(
            1,
            "claude",
            AgentState::Working,
            &mut debouncer,
            t1 + DEBOUNCE_DURATION,
        );
        assert_eq!(tracker.status(1), Some(AgentState::Idle));

        let t2 = t0 + Duration::from_secs(10);
        tracker.observe_screen_at(1, "claude", AgentState::Blocked, &mut debouncer, t2);
        tracker.observe_screen_at(
            1,
            "claude",
            AgentState::Blocked,
            &mut debouncer,
            t2 + DEBOUNCE_DURATION,
        );
        assert_eq!(tracker.status(1), Some(AgentState::Blocked));

        let t3 = t0 + HOOK_HOLD_DURATION;
        tracker.observe_screen_at(1, "claude", AgentState::Working, &mut debouncer, t3);
        tracker.observe_screen_at(
            1,
            "claude",
            AgentState::Working,
            &mut debouncer,
            t3 + DEBOUNCE_DURATION,
        );
        assert_eq!(tracker.status(1), Some(AgentState::Working));
    }
}
