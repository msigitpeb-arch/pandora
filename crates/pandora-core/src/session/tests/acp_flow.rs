use serde_json::json;

use super::super::item::{ItemKind, PermissionStatus, ToolStatus};
use super::{split_acp_pair, wait_for_blocked, wait_for_idle};

#[tokio::test]
async fn basic_prompt_merges_chunks_and_persists_history() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-1").await;
        let prompt = agent.read_rpc().await;
        assert_eq!(prompt["method"], "session/prompt");
        agent.send_text_chunk("Hello ").await;
        agent.send_text_chunk("world").await;
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "hi".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(hist.items.len(), 3);
    assert!(matches!(&hist.items[0].kind, ItemKind::User { text, .. } if text == "hi"));
    assert!(matches!(&hist.items[1].kind, ItemKind::Agent { text } if text == "Hello world"));
    assert!(
        matches!(&hist.items[2].kind, ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "end_turn")
    );

    mgr.stop_orchestrator(orch_id).await;
    let reloaded = mgr.history(orch_id).await.unwrap();
    assert_eq!(reloaded.items, hist.items);
    assert_eq!(reloaded.items[0].seq, 1);
    assert_eq!(reloaded.items[1].seq, 2);
    assert_eq!(reloaded.items[2].seq, 3);
}

#[tokio::test]
async fn permission_request_and_reply_selected() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-perm").await;
        let prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 99,
                "method": "session/request_permission",
                "params": {
                    "toolCall": { "title": "Run command" },
                    "options": [{ "optionId": "allow_once", "name": "Allow", "kind": "allow_once" }]
                }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["id"], 99);
        assert_eq!(perm_resp["result"]["outcome"]["outcome"], "selected");
        assert_eq!(perm_resp["result"]["outcome"]["optionId"], "allow_once");
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "run".into()).await.unwrap();
    let req_id = wait_for_blocked(&mgr, orch_id).await;
    mgr.permission(orch_id, &req_id, Some("allow_once"))
        .await
        .unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::Permission {
            status: PermissionStatus::Allowed,
            chosen: Some(c),
            ..
        } if c == "allow_once"
    )));
}

#[tokio::test]
async fn permission_deny_persists_denied_status() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-perm-deny").await;
        let prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 100,
                "method": "session/request_permission",
                "params": {
                    "toolCall": { "title": "Delete file" },
                    "options": [
                        { "optionId": "allow_once", "name": "Allow", "kind": "allow_once" },
                        { "optionId": "reject_always", "name": "Always deny", "kind": "reject_always" }
                    ]
                }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["id"], 100);
        assert_eq!(perm_resp["result"]["outcome"]["optionId"], "reject_always");
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "rm".into()).await.unwrap();
    let req_id = wait_for_blocked(&mgr, orch_id).await;
    mgr.permission(orch_id, &req_id, Some("reject_always"))
        .await
        .unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::Permission {
            status: PermissionStatus::Denied,
            chosen: Some(c),
            ..
        } if c == "reject_always"
    )));
}

#[tokio::test]
async fn cancel_resolves_pending_permission_and_ends_turn() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-cancel").await;
        let prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 77,
                "method": "session/request_permission",
                "params": { "title": "Edit", "options": [{ "optionId": "ok", "name": "Ok", "kind": "allow_once" }] }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["result"]["outcome"]["outcome"], "cancelled");
        let cancel_notif = agent.read_rpc().await;
        assert_eq!(cancel_notif["method"], "session/cancel");
        agent.end_turn(&prompt["id"], "cancelled").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "do".into()).await.unwrap();
    let _ = wait_for_blocked(&mgr, orch_id).await;
    mgr.cancel(orch_id).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "cancelled"
    )));
}

#[tokio::test]
async fn unsupported_agent_request_returns_method_not_found() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-fs").await;
        let prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 55,
                "method": "fs/read_text_file",
                "params": { "path": "a.txt" }
            }))
            .await;
        let err_resp = agent.read_rpc().await;
        assert_eq!(err_resp["id"], 55);
        assert_eq!(err_resp["error"]["code"], -32601);
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "read".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;
}

#[tokio::test]
async fn tool_call_and_update_modify_same_item() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-tool").await;
        let prompt = agent.read_rpc().await;
        agent
            .send_update(json!({
                "sessionUpdate": "tool_call",
                "toolCallId": "tc-1",
                "title": "Read file",
                "kind": "read",
                "status": "in_progress"
            }))
            .await;
        agent
            .send_update(json!({
                "sessionUpdate": "tool_call_update",
                "toolCallId": "tc-1",
                "status": "completed",
                "content": [{ "type": "content", "content": { "type": "text", "text": "done" } }]
            }))
            .await;
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "read".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    let tools: Vec<_> = hist
        .items
        .iter()
        .filter(|i| matches!(i.kind, ItemKind::Tool { .. }))
        .collect();
    assert_eq!(tools.len(), 1);
    assert!(matches!(
        &tools[0].kind,
        ItemKind::Tool {
            tool_id,
            status: ToolStatus::Completed,
            detail: Some(d),
            ..
        } if tool_id == "tc-1" && d == "done"
    ));
}

#[tokio::test]
async fn send_with_client_id_emits_and_persists_client_message_id() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let mut rx = mgr.events.subscribe();
    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-cid").await;
        let p1 = agent.read_rpc().await;
        agent.end_turn(&p1["id"], "end_turn").await;
        let p2 = agent.read_rpc().await;
        agent.end_turn(&p2["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send_with_client_id(orch_id, "first".into(), Some("cid-1".into()))
        .await
        .unwrap();
    wait_for_idle(&mgr, orch_id).await;

    mgr.send_with_client_id(orch_id, "second".into(), None)
        .await
        .unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let mut emitted_users = Vec::new();
    while let Ok(ev) = rx.try_recv() {
        if ev.topic == crate::events::topics::SESSION_ITEM && ev.data["item"]["kind"] == "user" {
            emitted_users.push(ev.data["item"].clone());
        }
    }
    assert_eq!(emitted_users.len(), 2);
    assert_eq!(emitted_users[0]["client_message_id"], "cid-1");
    assert!(emitted_users[1].get("client_message_id").is_none());

    let hist = mgr.history(orch_id).await.unwrap();
    let users: Vec<_> = hist
        .items
        .iter()
        .filter(|i| matches!(i.kind, ItemKind::User { .. }))
        .collect();
    assert_eq!(users.len(), 2);
    assert!(matches!(
        &users[0].kind,
        ItemKind::User {
            text,
            client_message_id: Some(cid),
            ..
        } if text == "first" && cid == "cid-1"
    ));
    assert!(matches!(
        &users[1].kind,
        ItemKind::User {
            text,
            client_message_id: None,
            ..
        } if text == "second"
    ));
}
