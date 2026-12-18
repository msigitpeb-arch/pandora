use serde_json::{json, Value};

use super::super::attachments::SendAttachment;
use super::super::item::{ItemKind, PermissionStatus, ToolStatus};
use super::{setup_chat_env, split_acp_pair, wait_for_blocked, wait_for_idle, FakeAgent};
use crate::session::SessionManager;

async fn codex_handshake(fake: &mut FakeAgent, thread_id: &str) {
    let init = fake.read_rpc().await;
    assert_eq!(init["method"], "initialize");
    assert_eq!(init["params"]["capabilities"]["experimentalApi"], false);
    assert_eq!(init["params"]["capabilities"]["requestAttestation"], false);
    fake.write_rpc(json!({ "id": init["id"], "result": {} }))
        .await;

    let initialized = fake.read_rpc().await;
    assert_eq!(initialized["method"], "initialized");

    let start = fake.read_rpc().await;
    assert_eq!(start["method"], "thread/start");
    assert_eq!(start["params"]["approvalPolicy"], "on-request");
    assert_eq!(start["params"]["sandbox"], "workspace-write");
    assert_eq!(start["params"]["approvalsReviewer"], "user");
    assert_ne!(start["params"]["sandbox"], "danger-full-access");
    fake.write_rpc(json!({
        "id": start["id"],
        "result": { "thread": { "id": thread_id } }
    }))
    .await;
}

async fn read_turn_start(fake: &mut FakeAgent, turn_id: &str) -> Value {
    let req = fake.read_rpc().await;
    assert_eq!(req["method"], "turn/start");
    fake.write_rpc(json!({ "id": req["id"], "result": { "turn": { "id": turn_id } } }))
        .await;
    req
}

async fn send_turn_completed(fake: &mut FakeAgent, thread_id: &str, turn_id: &str, status: &str) {
    fake.write_rpc(json!({
        "method": "turn/completed",
        "params": {
            "threadId": thread_id,
            "turn": { "id": turn_id, "status": status, "error": null }
        }
    }))
    .await;
}

#[tokio::test]
async fn codex_delta_merge_and_turn_completed() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("codex");
    let task = tokio::spawn(async move {
        codex_handshake(&mut agent, "thr-1").await;
        read_turn_start(&mut agent, "turn-1").await;
        agent
            .write_rpc(json!({ "method": "item/agentMessage/delta", "params": { "itemId": "m1", "delta": "Halo " } }))
            .await;
        agent
            .write_rpc(json!({ "method": "item/agentMessage/delta", "params": { "itemId": "m1", "delta": "Codex" } }))
            .await;
        agent
            .write_rpc(json!({ "method": "item/completed", "params": { "item": { "type": "agentMessage", "id": "m1", "text": "Halo Codex" } } }))
            .await;
        send_turn_completed(&mut agent, "thr-1", "turn-1", "completed").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "hi".into()).await.unwrap();
    task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    let agents: Vec<_> = hist
        .items
        .iter()
        .filter(|i| matches!(i.kind, ItemKind::Agent { .. }))
        .collect();
    assert_eq!(agents.len(), 1);
    assert!(matches!(&agents[0].kind, ItemKind::Agent { text } if text == "Halo Codex"));
}

#[tokio::test]
async fn codex_command_approval_accept_and_file_change_decline() {
    let (mgr, orch_id, cr, cw, agent) = split_acp_pair("codex");
    let task = tokio::spawn(approval_and_decline_script(agent));

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "run".into()).await.unwrap();
    let req1 = wait_for_blocked(&mgr, orch_id).await;
    mgr.permission(orch_id, &req1, Some("accept"))
        .await
        .unwrap();
    let req2 = wait_for_blocked(&mgr, orch_id).await;
    mgr.permission(orch_id, &req2, Some("decline"))
        .await
        .unwrap();
    task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist.items.iter().any(|it| matches!(
        &it.kind,
        ItemKind::Tool { tool_kind, title, status: ToolStatus::Failed, .. }
            if tool_kind == "edit" && title == "Edit: src/main.rs"
    )));
}

async fn approval_and_decline_script(mut agent: FakeAgent) {
    codex_handshake(&mut agent, "thr-2").await;
    read_turn_start(&mut agent, "turn-2").await;
    agent
        .write_rpc(json!({
            "id": 7,
            "method": "item/commandExecution/requestApproval",
            "params": { "threadId": "thr-2", "turnId": "turn-2", "itemId": "cmd-1", "command": "ls -la" }
        }))
        .await;
    let resp7 = agent.read_rpc().await;
    assert_eq!(resp7["id"], 7);
    assert_eq!(resp7["result"]["decision"], "accept");

    agent
        .write_rpc(json!({
            "method": "item/started",
            "params": { "item": { "type": "fileChange", "id": "fc-1", "changes": [{ "path": "src/main.rs", "kind": "update", "diff": "+x" }], "status": "inProgress" } }
        }))
        .await;
    agent
        .write_rpc(json!({
            "id": 8,
            "method": "item/fileChange/requestApproval",
            "params": { "threadId": "thr-2", "turnId": "turn-2", "itemId": "fc-1" }
        }))
        .await;
    let resp8 = agent.read_rpc().await;
    assert_eq!(resp8["id"], 8);
    assert_eq!(resp8["result"]["decision"], "decline");

    agent
        .write_rpc(json!({
            "method": "item/completed",
            "params": { "item": { "type": "fileChange", "id": "fc-1", "changes": [{ "path": "src/main.rs", "kind": "update", "diff": "+x" }], "status": "declined" } }
        }))
        .await;
    send_turn_completed(&mut agent, "thr-2", "turn-2", "completed").await;
}

#[tokio::test]
async fn codex_cancel_interrupts_turn_and_cancels_pending_approval() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("codex");
    let task = tokio::spawn(async move {
        codex_handshake(&mut agent, "thr-3").await;
        read_turn_start(&mut agent, "turn-3").await;
        agent
            .write_rpc(json!({
                "id": 9,
                "method": "item/commandExecution/requestApproval",
                "params": { "threadId": "thr-3", "turnId": "turn-3", "itemId": "cmd-9", "command": "sleep 99" }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["id"], 9);
        assert_eq!(perm_resp["result"]["decision"], "cancel");

        let interrupt = agent.read_rpc().await;
        assert_eq!(interrupt["method"], "turn/interrupt");
        assert_eq!(interrupt["params"]["threadId"], "thr-3");
        assert_eq!(interrupt["params"]["turnId"], "turn-3");
        fake_ok(&mut agent, &interrupt["id"], json!({})).await;
        send_turn_completed(&mut agent, "thr-3", "turn-3", "interrupted").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "wait".into()).await.unwrap();
    wait_for_blocked(&mgr, orch_id).await;
    mgr.cancel(orch_id).await.unwrap();
    task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist.items.iter().any(|i| matches!(
        &i.kind,
        ItemKind::Permission {
            status: PermissionStatus::Cancelled,
            ..
        }
    )));
    assert!(hist.items.iter().any(
        |i| matches!(&i.kind, ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "cancelled")
    ));
}

#[tokio::test]
async fn codex_resume_and_dynamic_model_effort_and_image_attachment() {
    let (store, registry, events, orch_id) = setup_chat_env("codex");
    store
        .set_orchestrator_agent_session_id(orch_id, Some("thr-saved"))
        .unwrap();
    let mgr = SessionManager::new(store, registry, events);
    let (cr, cw, mut agent) = duplex_pair();

    let task = tokio::spawn(async move {
        let init = agent.read_rpc().await;
        assert_eq!(init["method"], "initialize");
        fake_ok(&mut agent, &init["id"], json!({})).await;
        let _ = agent.read_rpc().await;
        let resume = agent.read_rpc().await;
        assert_eq!(resume["method"], "thread/resume");
        assert_eq!(resume["params"]["threadId"], "thr-saved");
        fake_ok(
            &mut agent,
            &resume["id"],
            json!({ "thread": { "id": "thr-saved" } }),
        )
        .await;

        let turn = read_turn_start(&mut agent, "turn-4").await;
        assert_eq!(turn["params"]["model"], "gpt-5.3-codex");
        assert_eq!(turn["params"]["effort"], "high");
        assert_eq!(turn["params"]["input"][0]["type"], "text");
        assert_eq!(turn["params"]["input"][1]["type"], "localImage");
        assert_eq!(turn["params"]["input"][1]["path"], "/tmp/pic.png");
        send_turn_completed(&mut agent, "thr-saved", "turn-4", "completed").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.set_model(orch_id, Some("gpt-5.3-codex"), Some("high"))
        .await
        .unwrap();
    mgr.send_with_attachments(
        orch_id,
        "lihat".into(),
        None,
        vec![SendAttachment {
            path: "/tmp/pic.png".into(),
            mime: None,
        }],
    )
    .await
    .unwrap();
    task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;
}

#[tokio::test]
async fn codex_rejects_auth_attestation_and_handles_eof_and_bypass() {
    let (store, registry, events, orch_id) = setup_chat_env("codex");
    store
        .set_setting("agent.bypass.codex", &json!(true))
        .unwrap();
    let mgr = SessionManager::new(store, registry, events);
    let (cr, cw, mut agent) = duplex_pair();

    let task = tokio::spawn(async move {
        let init = agent.read_rpc().await;
        fake_ok(&mut agent, &init["id"], json!({})).await;
        let _ = agent.read_rpc().await;
        let start = agent.read_rpc().await;
        assert_eq!(start["params"]["approvalPolicy"], "never");
        assert_eq!(start["params"]["sandbox"], "danger-full-access");
        assert_eq!(start["params"]["approvalsReviewer"], "user");
        fake_ok(
            &mut agent,
            &start["id"],
            json!({ "thread": { "id": "thr-bp" } }),
        )
        .await;

        read_turn_start(&mut agent, "turn-5").await;
        agent
            .write_rpc(
                json!({ "id": 21, "method": "account/chatgptAuthTokens/refresh", "params": {} }),
            )
            .await;
        let e1 = agent.read_rpc().await;
        assert_eq!(e1["id"], 21);
        assert_eq!(e1["error"]["code"], -32601);

        agent
            .write_rpc(json!({ "id": 22, "method": "attestation/generate", "params": {} }))
            .await;
        let e2 = agent.read_rpc().await;
        assert_eq!(e2["id"], 22);
        assert_eq!(e2["error"]["code"], -32601);
        drop(agent);
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "hi".into()).await.unwrap();
    task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;
    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist
        .items
        .iter()
        .any(|i| matches!(i.kind, ItemKind::Error { .. })));
}

async fn fake_ok(fake: &mut FakeAgent, id: &Value, result: Value) {
    fake.write_rpc(json!({ "id": id, "result": result })).await;
}

fn duplex_pair() -> (
    tokio::io::ReadHalf<tokio::io::DuplexStream>,
    tokio::io::WriteHalf<tokio::io::DuplexStream>,
    FakeAgent,
) {
    let (client_io, agent_io) = tokio::io::duplex(64 * 1024);
    let (cr, cw) = tokio::io::split(client_io);
    let (ar, aw) = tokio::io::split(agent_io);
    let agent = FakeAgent {
        reader: tokio::io::BufReader::new(ar),
        writer: aw,
    };
    (cr, cw, agent)
}
