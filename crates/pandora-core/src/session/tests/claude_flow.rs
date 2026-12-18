use serde_json::{json, Value};

use super::super::item::{ItemKind, PermissionStatus, SessionItem, SessionState, ToolStatus};
use super::super::process::build_claude_args;
use super::claude_dedupe::send_text_delta_at;
use super::{split_acp_pair, wait_for_blocked, wait_for_idle, FakeAgent};
use crate::agents::Registry;

pub(super) async fn read_claude_user(agent: &mut FakeAgent, expected_text: &str) {
    let msg = agent.read_rpc().await;
    assert_eq!(msg["type"], "user");
    assert_eq!(msg["message"]["content"][0]["text"], expected_text);
}

async fn send_claude_init(agent: &mut FakeAgent, model: &str) {
    agent
        .write_rpc(json!({
            "type": "system",
            "subtype": "init",
            "session_id": "sess-claude-1",
            "model": model,
            "tools": ["Bash", "Write"],
            "slash_commands": ["/help", "/compact"],
            "permissionMode": "default",
            "cwd": "/tmp/wt"
        }))
        .await;
}

pub(super) async fn send_stream_event(agent: &mut FakeAgent, event: Value) {
    agent
        .write_rpc(json!({ "type": "stream_event", "event": event }))
        .await;
}

async fn send_text_delta(agent: &mut FakeAgent, text: &str) {
    send_text_delta_at(agent, 0, text).await;
}

pub(super) fn assert_single_agent_text(items: &[SessionItem], expected: &str) {
    let agent_items: Vec<_> = items
        .iter()
        .filter(|it| matches!(it.kind, ItemKind::Agent { .. }))
        .collect();
    assert_eq!(agent_items.len(), 1);
    assert!(matches!(&agent_items[0].kind, ItemKind::Agent { text } if text == expected));
}

pub(super) async fn send_assistant_text(agent: &mut FakeAgent, msg_id: &str, text: &str) {
    agent
        .write_rpc(json!({
            "type": "assistant",
            "message": { "id": msg_id, "content": [{ "type": "text", "text": text }] }
        }))
        .await;
}

pub(super) async fn send_claude_result(
    agent: &mut FakeAgent,
    duration_ms: u64,
    stop_reason: Option<&str>,
) {
    let mut val = json!({
        "type": "result",
        "subtype": "success",
        "is_error": false,
        "duration_ms": duration_ms
    });
    if let Some(reason) = stop_reason {
        val["stop_reason"] = json!(reason);
    }
    agent.write_rpc(val).await;
}

async fn send_perm_req(agent: &mut FakeAgent, req_id: &str, tool: &str, input: Value, id: &str) {
    agent
        .write_rpc(json!({
            "type": "control_request",
            "request_id": req_id,
            "request": {
                "subtype": "can_use_tool",
                "tool_name": tool,
                "display_name": tool,
                "description": tool,
                "input": input,
                "tool_use_id": id
            }
        }))
        .await;
}

async fn read_perm_resp(agent: &mut FakeAgent, req_id: &str, behavior: &str) -> Value {
    let resp = agent.read_rpc().await;
    assert_eq!(resp["type"], "control_response");
    assert_eq!(resp["response"]["request_id"], req_id);
    assert_eq!(resp["response"]["response"]["behavior"], behavior);
    resp
}

async fn send_stream_preamble(agent: &mut FakeAgent) {
    let status = json!({ "type": "system", "subtype": "status", "status": "thinking" });
    let rate = json!({ "type": "rate_limit_event", "rate_limit_info": { "status": "allowed" } });
    let start = json!({
        "type": "stream_event",
        "event": { "type": "message_start", "message": { "id": "msg-1" } }
    });
    agent.write_rpc(status).await;
    agent.write_rpc(rate).await;
    agent.write_rpc(start).await;
}

#[tokio::test]
async fn claude_streaming_replaces_with_final_text_and_ignores_rate_limit_status() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let agent_task = tokio::spawn(async move {
        read_claude_user(&mut agent, "halo").await;
        send_claude_init(&mut agent, "claude-sonnet-4-5").await;
        send_stream_preamble(&mut agent).await;
        send_text_delta(&mut agent, "Halo ").await;
        send_text_delta(&mut agent, "dunia").await;
        send_assistant_text(&mut agent, "msg-1", "Halo dunia!").await;
        send_claude_result(&mut agent, 42, Some("end_turn")).await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "halo".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(hist.state, SessionState::Idle);
    assert_eq!(hist.current_model.as_deref(), Some("claude-sonnet-4-5"));
    assert_eq!(hist.models.len(), 4);
    assert_eq!(
        hist.effort_values
            .iter()
            .map(|e| e.id.as_str())
            .collect::<Vec<_>>(),
        vec!["low", "medium", "high", "xhigh", "max"]
    );
    assert_single_agent_text(&hist.items, "Halo dunia!");
    assert!(hist.items.iter().any(
        |it| matches!(&it.kind, ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "end_turn")
    ));
}

#[tokio::test]
async fn claude_tool_use_and_result_updates_item() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let agent_task = tokio::spawn(async move {
        read_claude_user(&mut agent, "run").await;
        agent
            .write_rpc(json!({
                "type": "assistant",
                "message": { "id": "msg-tool", "content": [{ "type": "tool_use", "id": "tu-1", "name": "Bash", "input": { "command": "echo halo" } }] }
            }))
            .await;
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        agent
            .write_rpc(json!({
                "type": "user",
                "message": { "content": [{ "type": "tool_result", "tool_use_id": "tu-1", "content": "halo", "is_error": false }] }
            }))
            .await;
        send_claude_result(&mut agent, 15, Some("end_turn")).await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "run".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    let tool = hist
        .items
        .iter()
        .find(|it| matches!(it.kind, ItemKind::Tool { .. }))
        .unwrap();
    assert!(matches!(
        &tool.kind,
        ItemKind::Tool { tool_id, title, status: ToolStatus::Completed, detail: Some(detail), .. }
            if tool_id == "tu-1" && title == "Bash: echo halo" && detail == "halo"
    ));
}

#[tokio::test]
async fn claude_permission_allow_and_deny() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let orig_input = json!({ "file_path": "a.txt", "content": "hi" });
    let expected_input = orig_input.clone();
    let agent_task = tokio::spawn(async move {
        read_claude_user(&mut agent, "write").await;
        send_perm_req(&mut agent, "perm-1", "Write", orig_input, "tu-w1").await;
        let allow_resp = read_perm_resp(&mut agent, "perm-1", "allow").await;
        assert_eq!(
            allow_resp["response"]["response"]["updatedInput"],
            expected_input
        );

        let deny_in = json!({ "file_path": "b.txt" });
        send_perm_req(&mut agent, "perm-2", "Write", deny_in, "tu-w2").await;
        read_perm_resp(&mut agent, "perm-2", "deny").await;
        send_claude_result(&mut agent, 20, Some("end_turn")).await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "write".into()).await.unwrap();
    let req1 = wait_for_blocked(&mgr, orch_id).await;
    assert_eq!(req1, "perm-1");
    mgr.permission(orch_id, &req1, Some("allow")).await.unwrap();

    let req2 = wait_for_blocked(&mgr, orch_id).await;
    assert_eq!(req2, "perm-2");
    mgr.permission(orch_id, &req2, Some("deny")).await.unwrap();

    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    let perms: Vec<_> = hist
        .items
        .iter()
        .filter_map(|it| match &it.kind {
            ItemKind::Permission {
                request_id,
                status,
                chosen,
                ..
            } => Some((request_id.as_str(), *status, chosen.as_deref())),
            _ => None,
        })
        .collect();
    assert_eq!(
        perms,
        vec![
            ("perm-1", PermissionStatus::Allowed, Some("allow")),
            ("perm-2", PermissionStatus::Denied, Some("deny")),
        ]
    );
}

#[tokio::test]
async fn claude_cancel_denies_pending_permission_and_sends_interrupt() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let agent_task = tokio::spawn(async move {
        read_claude_user(&mut agent, "stop").await;
        let input = json!({ "command": "sleep 10" });
        send_perm_req(&mut agent, "perm-c", "Bash", input, "tu-c").await;
        read_perm_resp(&mut agent, "perm-c", "deny").await;

        let interrupt = agent.read_rpc().await;
        assert_eq!(interrupt["type"], "control_request");
        assert_eq!(interrupt["request"]["subtype"], "interrupt");
        agent
            .write_rpc(json!({
                "type": "control_response",
                "response": { "subtype": "success", "request_id": interrupt["request_id"] }
            }))
            .await;
        send_claude_result(&mut agent, 10, None).await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "stop".into()).await.unwrap();
    let _ = wait_for_blocked(&mgr, orch_id).await;
    mgr.cancel(orch_id).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::Permission {
            status: PermissionStatus::Cancelled,
            ..
        }
    )));
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "cancelled"
    )));
}

#[tokio::test]
async fn claude_set_model_sends_control_request() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let agent_task = tokio::spawn(async move {
        let req = agent.read_rpc().await;
        assert_eq!(req["type"], "control_request");
        assert_eq!(req["request"]["subtype"], "set_model");
        assert_eq!(req["request"]["model"], "opus");
        agent
            .write_rpc(json!({
                "type": "control_response",
                "response": { "subtype": "success", "request_id": req["request_id"] }
            }))
            .await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.set_model(orch_id, Some("opus"), None).await.unwrap();
    agent_task.await.unwrap();

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(hist.current_model.as_deref(), Some("opus"));
}

#[test]
fn claude_launch_args_session_id_resume_and_bypass() {
    let reg = Registry::builtin().unwrap();
    let claude = reg.get("claude").unwrap();

    let first = build_claude_args(claude, None, None, false, "uuid-123", false).unwrap();
    assert!(first.windows(2).any(|w| w == ["--session-id", "uuid-123"]));
    assert!(!first.contains(&"--resume".to_owned()));
    assert!(!first.contains(&"--dangerously-skip-permissions".to_owned()));

    let second = build_claude_args(claude, None, None, false, "uuid-123", true).unwrap();
    assert!(second.windows(2).any(|w| w == ["--resume", "uuid-123"]));
    assert!(!second.contains(&"--session-id".to_owned()));
    assert!(!second.contains(&"--dangerously-skip-permissions".to_owned()));

    let with_bypass = build_claude_args(claude, None, None, true, "uuid-123", false).unwrap();
    assert!(with_bypass.contains(&"--dangerously-skip-permissions".to_owned()));
}
