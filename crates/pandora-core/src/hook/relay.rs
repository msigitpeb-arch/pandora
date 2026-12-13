use std::io::Read;
use std::time::Duration;

use pandora_proto::{connect, default_endpoint, Message, Request};
use serde::Deserialize;
use serde_json::json;

pub const MAX_STDIN_BYTES: usize = 64 * 1024;
pub const RELAY_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct HookStdin {
    #[serde(default)]
    pub session_id: Option<String>,
    pub hook_event_name: String,
}

pub fn parse_hook_stdin(bytes: &[u8]) -> Option<HookStdin> {
    if bytes.len() > MAX_STDIN_BYTES {
        return None;
    }
    let parsed: HookStdin = serde_json::from_slice(bytes).ok()?;
    if parsed.hook_event_name.trim().is_empty() {
        return None;
    }
    Some(parsed)
}

fn read_limited_stdin() -> Option<Vec<u8>> {
    let mut buf = Vec::new();
    let stdin = std::io::stdin();
    let mut handle = stdin.lock().take((MAX_STDIN_BYTES + 1) as u64);
    handle.read_to_end(&mut buf).ok()?;
    if buf.len() > MAX_STDIN_BYTES {
        return None;
    }
    Some(buf)
}

pub async fn run(agent: &str) {
    if agent != "claude" {
        return;
    }
    let Ok(raw_id) = std::env::var("PANDORA_PANE_ID") else {
        return;
    };
    let Ok(pane_id) = raw_id.trim().parse::<u64>() else {
        return;
    };
    let _ = tokio::time::timeout(RELAY_TIMEOUT, send_from_stdin(pane_id, agent)).await;
}

async fn send_from_stdin(pane_id: u64, agent: &str) -> Option<()> {
    let bytes = tokio::task::spawn_blocking(read_limited_stdin)
        .await
        .ok()??;
    let parsed = parse_hook_stdin(&bytes)?;
    let endpoint = default_endpoint().ok()?;
    let mut conn = connect(&endpoint).await.ok()?;
    let req = Request::new(
        1,
        "hook.report",
        json!({
            "pane_id": pane_id,
            "agent": agent,
            "session_id": parsed.session_id,
            "event": parsed.hook_event_name,
        }),
    );
    conn.send(&Message::Request(req)).await.ok()?;
    let _ = conn.recv().await;
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_stdin_extracts_only_session_id_and_event_name() {
        let raw = br#"{
            "session_id": "sess-123",
            "hook_event_name": "PreToolUse",
            "tool_name": "Bash",
            "tool_input": { "command": "secret-token-stuff" },
            "transcript_path": "/tmp/transcript.jsonl"
        }"#;
        let parsed = parse_hook_stdin(raw).unwrap();
        assert_eq!(parsed.session_id.as_deref(), Some("sess-123"));
        assert_eq!(parsed.hook_event_name, "PreToolUse");
    }

    #[test]
    fn parse_stdin_rejects_invalid_empty_or_oversized() {
        assert!(parse_hook_stdin(b"not json").is_none());
        assert!(parse_hook_stdin(br#"{"session_id":"s"}"#).is_none());
        assert!(parse_hook_stdin(br#"{"hook_event_name":""}"#).is_none());

        let big = vec![b'a'; MAX_STDIN_BYTES + 1];
        assert!(parse_hook_stdin(&big).is_none());
    }
}
