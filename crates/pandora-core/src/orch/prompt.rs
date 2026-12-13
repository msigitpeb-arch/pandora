use std::time::Duration;

use pandora_proto::Event;
use tokio::sync::broadcast;
use tokio::time::Instant;

use crate::pty::PtyManager;
use crate::status::{AgentState, StatusTracker};
use crate::CoreError;

pub const DEFAULT_IDLE_WAIT: Duration = Duration::from_secs(30);
pub const MAX_PROMPT_BYTES: usize = 16 * 1024;

pub fn format_prompt(text: &str) -> Result<Vec<u8>, CoreError> {
    let cleaned: String = text.chars().filter(|&c| c != '\x1b').collect();
    if cleaned.len() > MAX_PROMPT_BYTES {
        return Err(CoreError::Invalid(format!(
            "prompt exceeds {MAX_PROMPT_BYTES} byte limit"
        )));
    }
    Ok(format!("\x1b[200~{cleaned}\x1b[201~\r").into_bytes())
}

pub fn write_prompt_now(pty: &PtyManager, pane_id: u64, text: &str) -> Result<(), CoreError> {
    let payload = format_prompt(text)?;
    pty.write(pane_id, &payload)
}

pub async fn send_prompt(
    pty: &PtyManager,
    status: &StatusTracker,
    pane_id: u64,
    text: &str,
    timeout: Duration,
) -> Result<(), CoreError> {
    let payload = format_prompt(text)?;
    wait_for_idle(pty, status, pane_id, timeout).await;
    pty.write(pane_id, &payload)
}

async fn wait_for_idle(pty: &PtyManager, status: &StatusTracker, pane_id: u64, timeout: Duration) {
    if is_ready_or_exited(pty, status, pane_id) {
        return;
    }
    let mut rx = status.subscribe();
    if is_ready_or_exited(pty, status, pane_id) {
        return;
    }
    let deadline = Instant::now() + timeout;
    loop {
        tokio::select! {
            _ = tokio::time::sleep_until(deadline) => break,
            ev = rx.recv() => match ev {
                Ok(event) if should_stop_waiting(&event, pane_id) => break,
                Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => {
                    if is_ready_or_exited(pty, status, pane_id) {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    }
}

fn is_ready_or_exited(pty: &PtyManager, status: &StatusTracker, pane_id: u64) -> bool {
    status.status(pane_id) == Some(AgentState::Idle) || pty.is_exited(pane_id).unwrap_or(false)
}

fn should_stop_waiting(event: &Event, pane_id: u64) -> bool {
    if event.topic == "pane_exited" {
        return event.data.get("id").and_then(|v| v.as_u64()) == Some(pane_id);
    }
    if event.topic == "status_changed" {
        let same_pane = event.data.get("pane_id").and_then(|v| v.as_u64()) == Some(pane_id);
        let state = event.data.get("state").and_then(|v| v.as_str());
        return same_pane && matches!(state, Some("idle") | Some("done"));
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_prompt_strips_esc_and_wraps_bracketed_paste() {
        let out = format_prompt("hello\x1b[31m world\x1b").unwrap();
        assert_eq!(out, b"\x1b[200~hello[31m world\x1b[201~\r");
    }

    #[test]
    fn format_prompt_rejects_oversized_input() {
        let big = "a".repeat(MAX_PROMPT_BYTES + 1);
        assert!(format_prompt(&big).is_err());
    }
}
