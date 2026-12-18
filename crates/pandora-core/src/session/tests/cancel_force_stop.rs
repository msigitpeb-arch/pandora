use std::time::{Duration, Instant};

use serde_json::json;

use super::super::cancel::cancel_with_grace;
use super::super::item::{ItemKind, PermissionStatus, SessionState};
use super::{split_acp_pair, wait_for_blocked, wait_for_idle};

#[tokio::test]
async fn claude_ignoring_interrupt_is_force_stopped_within_grace_and_can_resume() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let _agent_task = tokio::spawn(async move {
        let _user = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "type": "system",
                "subtype": "init",
                "session_id": "sess-stuck-1",
                "model": "claude-sonnet-4-5"
            }))
            .await;
        let _interrupt = agent.read_rpc().await;
        tokio::time::sleep(Duration::from_secs(30)).await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "stuck".into()).await.unwrap();

    let start = Instant::now();
    mgr.cancel(orch_id).await.unwrap();
    assert!(
        start.elapsed() < Duration::from_secs(1),
        "cancel RPC must return immediately after interrupt"
    );

    for _ in 0..70 {
        if mgr.history(orch_id).await.unwrap().state == SessionState::Idle {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let elapsed = start.elapsed();
    assert!(
        elapsed <= Duration::from_secs(6),
        "expected Idle within ~6s, took {elapsed:?}"
    );

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(hist.state, SessionState::Idle);
    assert!(!hist
        .items
        .iter()
        .any(|it| matches!(it.kind, ItemKind::Error { .. })));
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "cancelled"
    )));
    assert!(!mgr.has_running_session(orch_id).await);

    let (client_io2, agent_io2) = tokio::io::duplex(64 * 1024);
    let (cr2, cw2) = tokio::io::split(client_io2);
    let (ar2, aw2) = tokio::io::split(agent_io2);
    let mut agent2 = super::FakeAgent {
        reader: tokio::io::BufReader::new(ar2),
        writer: aw2,
    };
    let agent2_task = tokio::spawn(async move {
        let msg = agent2.read_rpc().await;
        assert_eq!(msg["type"], "user");
        assert_eq!(msg["message"]["content"][0]["text"], "follow up");
        agent2
            .write_rpc(json!({
                "type": "assistant",
                "message": { "id": "m2", "content": [{ "type": "text", "text": "resumed ok" }] }
            }))
            .await;
        agent2
            .write_rpc(json!({
                "type": "result",
                "subtype": "success",
                "is_error": false,
                "duration_ms": 10,
                "stop_reason": "end_turn"
            }))
            .await;
    });

    mgr.attach_duplex(orch_id, cr2, cw2).await.unwrap();
    mgr.send(orch_id, "follow up".into()).await.unwrap();
    agent2_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist2 = mgr.history(orch_id).await.unwrap();
    assert!(hist2
        .items
        .iter()
        .any(|it| matches!(&it.kind, ItemKind::User { text, .. } if text == "stuck")));
    assert!(hist2
        .items
        .iter()
        .any(|it| matches!(&it.kind, ItemKind::Agent { text } if text == "resumed ok")));
}

#[tokio::test]
async fn acp_ignoring_interrupt_with_pending_perm_is_force_stopped_without_error() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let _agent_task = tokio::spawn(async move {
        agent.handshake("sess-acp-stuck").await;
        let _prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 88,
                "method": "session/request_permission",
                "params": {
                    "title": "Run tool",
                    "options": [{ "optionId": "ok", "name": "Ok", "kind": "allow_once" }]
                }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["result"]["outcome"]["outcome"], "cancelled");
        let cancel_notif = agent.read_rpc().await;
        assert_eq!(cancel_notif["method"], "session/cancel");
        tokio::time::sleep(Duration::from_secs(30)).await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "do".into()).await.unwrap();
    let _ = wait_for_blocked(&mgr, orch_id).await;

    cancel_with_grace(&mgr, orch_id, Duration::from_millis(80))
        .await
        .unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(hist.state, SessionState::Idle);
    assert!(!hist
        .items
        .iter()
        .any(|it| matches!(it.kind, ItemKind::Error { .. })));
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
    assert!(!mgr.has_running_session(orch_id).await);
}

#[tokio::test]
async fn claude_responding_to_interrupt_stops_cleanly_without_force_stop_or_error() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let agent_task = tokio::spawn(async move {
        let _u1 = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "type": "control_request",
                "request_id": "perm-r",
                "request": {
                    "subtype": "can_use_tool",
                    "tool_name": "Bash",
                    "display_name": "Bash",
                    "description": "Bash",
                    "input": { "command": "sleep 5" },
                    "tool_use_id": "tu-r"
                }
            }))
            .await;
        let _perm_resp = agent.read_rpc().await;
        let _interrupt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "type": "result",
                "subtype": "error_during_execution",
                "is_error": true,
                "result": "The user doesn't want to proceed with this tool use.",
                "duration_ms": 5
            }))
            .await;
        let u2 = agent.read_rpc().await;
        assert_eq!(u2["message"]["content"][0]["text"], "second");
        agent
            .write_rpc(json!({
                "type": "result",
                "subtype": "success",
                "is_error": false,
                "duration_ms": 5,
                "stop_reason": "end_turn"
            }))
            .await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "first".into()).await.unwrap();
    let _ = wait_for_blocked(&mgr, orch_id).await;

    cancel_with_grace(&mgr, orch_id, Duration::from_millis(200))
        .await
        .unwrap();
    wait_for_idle(&mgr, orch_id).await;
    assert!(mgr.has_running_session(orch_id).await);

    mgr.send(orch_id, "second".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert!(!hist
        .items
        .iter()
        .any(|it| matches!(it.kind, ItemKind::Error { .. })));
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "cancelled"
    )));
}
