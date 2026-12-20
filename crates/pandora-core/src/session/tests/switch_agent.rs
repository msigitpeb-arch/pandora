use serde_json::json;

use super::super::context::{speaker_label, MAX_CONTEXT_CHARS};
use super::super::item::{ItemKind, SessionItem, SessionState};
use super::super::SessionManager;
use super::{split_acp_pair, wait_for_idle, FakeAgent};

fn new_fake_pair() -> (
    tokio::io::ReadHalf<tokio::io::DuplexStream>,
    tokio::io::WriteHalf<tokio::io::DuplexStream>,
    FakeAgent,
) {
    let (client_io, agent_io) = tokio::io::duplex(64 * 1024);
    let (cr, cw) = tokio::io::split(client_io);
    let (ar, aw) = tokio::io::split(agent_io);
    let fake = FakeAgent {
        reader: tokio::io::BufReader::new(ar),
        writer: aw,
    };
    (cr, cw, fake)
}

async fn send_capture(
    mgr: &SessionManager,
    orch_id: i64,
    user_text: &str,
    model: Option<&str>,
) -> String {
    let (cr, cw, mut fake) = new_fake_pair();
    let model = model.map(str::to_owned);
    let task = tokio::spawn(async move {
        match &model {
            Some(m) => {
                handshake_with_models(&mut fake, "s-m", &[m], m).await;
                reply_set_model(&mut fake).await;
            }
            None => fake.handshake("s2").await,
        }
        let p = fake.read_rpc().await;
        let sent = p["params"]["prompt"][0]["text"]
            .as_str()
            .unwrap()
            .to_owned();
        fake.send_text_chunk("oke").await;
        fake.end_turn(&p["id"], "end_turn").await;
        sent
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, user_text.to_owned()).await.unwrap();
    let sent = task.await.unwrap();
    wait_for_idle(mgr, orch_id).await;
    sent
}

async fn reply_set_model(fake: &mut FakeAgent) {
    let set_req = fake.read_rpc().await;
    assert_eq!(set_req["method"], "session/set_model");
    fake.write_rpc(json!({ "jsonrpc": "2.0", "id": set_req["id"], "result": {} }))
        .await;
}

#[tokio::test]
async fn switch_agent_agy_to_opencode_preserves_context_and_original_user_item() {
    let (mgr, orch_id, cr1, cw1, mut fake1) = split_acp_pair("agy");
    let t1 = tokio::spawn(async move {
        fake1.handshake("s1").await;
        let p = fake1.read_rpc().await;
        fake1.send_text_chunk("hai user").await;
        fake1.end_turn(&p["id"], "end_turn").await;
    });
    mgr.attach_duplex(orch_id, cr1, cw1).await.unwrap();
    mgr.send(orch_id, "halo agy".into()).await.unwrap();
    t1.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    mgr.switch_agent(orch_id, "opencode", Some("gpt-5"), Some("high"))
        .await
        .unwrap();
    assert_eq!(
        mgr.store.get_orchestrator(orch_id).unwrap().unwrap().agent,
        "opencode"
    );
    assert_eq!(
        mgr.store
            .get_setting(&format!("orch.{orch_id}.pending_context"))
            .unwrap(),
        Some(json!("1"))
    );
    let hist = mgr.history(orch_id).await.unwrap();
    assert!(hist.items.iter().any(|i| matches!(
        &i.kind,
        ItemKind::AgentSwitch {
            from,
            to,
            to_model,
            ..
        }
            if from == "agy" && to == "opencode" && to_model.as_deref() == Some("gpt-5")
    )));

    let sent_prompt = send_capture(&mgr, orch_id, "lanjut ya", Some("gpt-5")).await;
    assert!(sent_prompt.starts_with("[Pandora: conversation so far]\n"));
    assert!(sent_prompt.contains(
        "You are now OpenCode (model gpt-5). Replies from other agents or models were not written by you"
    ));
    assert!(sent_prompt.contains("User: halo agy"));
    assert!(sent_prompt.contains("Antigravity: hai user"));
    assert!(sent_prompt
        .contains("\n[End of conversation so far]\n\nNew message from the user:\nlanjut ya"));
    assert_eq!(last_user_text(&mgr.store, orch_id), "lanjut ya");
    assert_eq!(
        mgr.store
            .get_setting(&format!("orch.{orch_id}.pending_context"))
            .unwrap(),
        None
    );
}

fn last_user_text(store: &crate::store::Store, orch_id: i64) -> String {
    store
        .list_chat_items(orch_id)
        .unwrap()
        .into_iter()
        .filter_map(|r| serde_json::from_value::<SessionItem>(r.data).ok())
        .filter_map(|it| match it.kind {
            ItemKind::User { text, .. } => Some(text),
            _ => None,
        })
        .next_back()
        .unwrap()
}

#[tokio::test]
async fn switch_to_claude_allowed_by_default_and_rejected_when_turned_off() {
    let (store, registry, events, orch_id) = super::setup_chat_env("agy");
    let mgr = SessionManager::new(store.clone(), registry, events);

    mgr.switch_agent(orch_id, "claude", None, None)
        .await
        .unwrap();
    assert_eq!(
        store.get_orchestrator(orch_id).unwrap().unwrap().agent,
        "claude"
    );

    store
        .set_setting("agent.structured_ack.claude", &json!(false))
        .unwrap();
    let err = mgr
        .switch_agent(orch_id, "claude", None, None)
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "Chat for Claude Code is turned off. Turn it on in Settings > Chat UI."
    );

    store
        .set_setting("agent.structured_ack.claude", &json!(true))
        .unwrap();
    mgr.switch_agent(orch_id, "claude", None, None)
        .await
        .unwrap();
    assert_eq!(
        store.get_orchestrator(orch_id).unwrap().unwrap().agent,
        "claude"
    );
}

#[tokio::test]
async fn switch_while_working_returns_error() {
    let (mgr, orch_id, cr, cw, mut fake) = split_acp_pair("agy");
    let _agent_task = tokio::spawn(async move {
        fake.handshake("s1").await;
        let _p = fake.read_rpc().await;
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "kerja".into()).await.unwrap();
    assert_eq!(
        mgr.history(orch_id).await.unwrap().state,
        SessionState::Working
    );

    let err = mgr
        .switch_agent(orch_id, "opencode", None, None)
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "The agent is still working. Wait for it to finish, then try again."
    );
}

#[tokio::test]
async fn switch_context_keeps_first_user_and_last_pair_and_truncates_long_messages() {
    let (mgr, orch_id, cr1, cw1, mut fake1) = split_acp_pair("agy");
    let first_msg = format!("FIRST_{}", "a".repeat(9_000));
    let mid_msg = format!("MID_{}", "m".repeat(5_000));
    let last_msg = format!("LAST_{}", "b".repeat(5_000));
    let t1 = tokio::spawn(async move {
        fake1.handshake("s1").await;
        let p1 = fake1.read_rpc().await;
        fake1.send_text_chunk("r1").await;
        fake1.end_turn(&p1["id"], "end_turn").await;
        let p2 = fake1.read_rpc().await;
        fake1.send_text_chunk("r2").await;
        fake1.end_turn(&p2["id"], "end_turn").await;
        let p3 = fake1.read_rpc().await;
        fake1.send_text_chunk("r3").await;
        fake1.end_turn(&p3["id"], "end_turn").await;
    });
    mgr.attach_duplex(orch_id, cr1, cw1).await.unwrap();
    mgr.send(orch_id, first_msg).await.unwrap();
    wait_for_idle(&mgr, orch_id).await;
    mgr.send(orch_id, mid_msg).await.unwrap();
    wait_for_idle(&mgr, orch_id).await;
    mgr.send(orch_id, last_msg).await.unwrap();
    t1.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    mgr.switch_agent(orch_id, "opencode", None, None)
        .await
        .unwrap();
    let sent_prompt = send_capture(&mgr, orch_id, "baru", None).await;
    assert!(sent_prompt.contains("FIRST_"));
    assert!(sent_prompt.contains("[…dipotong]"));
    assert!(!sent_prompt.contains("MID_"));
    assert!(sent_prompt.contains("LAST_"));
    assert!(sent_prompt.contains("Antigravity: r3"));
    assert!(sent_prompt.chars().count() < MAX_CONTEXT_CHARS + 200);
}

async fn handshake_with_models(
    fake: &mut FakeAgent,
    session_id: &str,
    models: &[&str],
    current: &str,
) {
    let init = fake.read_rpc().await;
    assert_eq!(init["method"], "initialize");
    fake.write_rpc(json!({
        "jsonrpc": "2.0",
        "id": init["id"],
        "result": { "protocolVersion": 1, "agentCapabilities": { "loadSession": true } }
    }))
    .await;
    let new_req = fake.read_rpc().await;
    assert_eq!(new_req["method"], "session/new");
    let available: Vec<_> = models
        .iter()
        .map(|m| json!({ "modelId": m, "name": m }))
        .collect();
    fake.write_rpc(json!({
        "jsonrpc": "2.0",
        "id": new_req["id"],
        "result": {
            "sessionId": session_id,
            "models": { "availableModels": available, "currentModelId": current }
        }
    }))
    .await;
}

#[tokio::test]
async fn double_switch_labels_each_agent_and_model() {
    let (store, registry, events, orch_id) = super::setup_chat_env("agy");
    store
        .set_setting("agent.structured_ack.claude", &json!(true))
        .unwrap();
    let mgr = SessionManager::new(store, registry, events);
    mgr.set_model(orch_id, Some("model-a"), None).await.unwrap();
    send_capture(&mgr, orch_id, "halo 1", Some("model-a")).await;

    mgr.switch_agent(orch_id, "opencode", Some("model-b"), None)
        .await
        .unwrap();
    send_capture(&mgr, orch_id, "halo 2", Some("model-b")).await;

    mgr.switch_agent(orch_id, "claude", Some("model-c"), None)
        .await
        .unwrap();
    let (cr, cw, mut fake) = new_fake_pair();
    let task = tokio::spawn(async move {
        let msg = fake.read_rpc().await;
        let sent = msg["message"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .to_owned();
        let res = json!({
            "type": "result", "subtype": "success",
            "session_id": "c1", "is_error": false, "duration_ms": 1
        });
        fake.write_rpc(res).await;
        sent
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "halo 3".into()).await.unwrap();
    let sent_prompt = task.await.unwrap();

    assert!(sent_prompt.contains("You are now Claude (model model-c)"));
    assert!(sent_prompt.contains("were not written by you"));
    assert!(sent_prompt.contains("User: halo 1"));
    assert!(sent_prompt.contains("Antigravity (model model-a): oke"));
    assert!(sent_prompt.contains("User: halo 2"));
    assert!(sent_prompt.contains("OpenCode (model model-b): oke"));
}

#[tokio::test]
async fn set_model_adds_one_time_note_on_next_send() {
    let (mgr, orch_id, cr, cw, mut fake) = split_acp_pair("agy");
    let task = tokio::spawn(async move {
        handshake_with_models(&mut fake, "s1", &["model-a", "model-b"], "model-a").await;
        let p1 = fake.read_rpc().await;
        fake.send_text_chunk("r1").await;
        fake.end_turn(&p1["id"], "end_turn").await;

        reply_set_model(&mut fake).await;

        let p2_rpc = fake.read_rpc().await;
        let p2 = p2_rpc["params"]["prompt"][0]["text"]
            .as_str()
            .unwrap()
            .to_owned();
        fake.send_text_chunk("r2").await;
        fake.end_turn(&p2_rpc["id"], "end_turn").await;

        let p3_rpc = fake.read_rpc().await;
        let p3 = p3_rpc["params"]["prompt"][0]["text"]
            .as_str()
            .unwrap()
            .to_owned();
        fake.send_text_chunk("r3").await;
        fake.end_turn(&p3_rpc["id"], "end_turn").await;
        (p2, p3)
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "turn 1".into()).await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    mgr.set_model(orch_id, Some("model-b"), None).await.unwrap();
    mgr.send(orch_id, "turn 2".into()).await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    mgr.send(orch_id, "turn 3".into()).await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let (p2, p3) = task.await.unwrap();
    assert!(p2.starts_with(
        "[Pandora: the user switched this chat's model. Replies before this message were written by model model-a. You are now Antigravity (model model-b)."
    ));
    assert!(p2.ends_with("\n\nturn 2"));
    assert_eq!(p3, "turn 3");
}

#[tokio::test]
async fn set_model_roundtrip_before_send_clears_note() {
    let (store, registry, events, orch_id) = super::setup_chat_env("agy");
    let mgr = SessionManager::new(store, registry, events);
    mgr.set_model(orch_id, Some("model-a"), None).await.unwrap();
    mgr.set_model(orch_id, Some("model-b"), None).await.unwrap();
    mgr.set_model(orch_id, Some("model-a"), None).await.unwrap();

    let sent = send_capture(&mgr, orch_id, "halo", Some("model-a")).await;
    assert_eq!(sent, "halo");
}

#[tokio::test]
async fn switch_agent_after_set_model_uses_switch_context_only() {
    let (mgr, orch_id, cr1, cw1, mut fake1) = split_acp_pair("agy");
    let t1 = tokio::spawn(async move {
        handshake_with_models(&mut fake1, "s1", &["model-a", "model-b"], "model-a").await;
        let p1 = fake1.read_rpc().await;
        fake1.send_text_chunk("r1").await;
        fake1.end_turn(&p1["id"], "end_turn").await;
        reply_set_model(&mut fake1).await;
    });

    mgr.attach_duplex(orch_id, cr1, cw1).await.unwrap();
    mgr.send(orch_id, "turn 1".into()).await.unwrap();
    wait_for_idle(&mgr, orch_id).await;
    mgr.set_model(orch_id, Some("model-b"), None).await.unwrap();
    t1.await.unwrap();

    mgr.switch_agent(orch_id, "opencode", Some("model-c"), None)
        .await
        .unwrap();
    let sent = send_capture(&mgr, orch_id, "turn 2", Some("model-c")).await;
    assert!(sent.starts_with("[Pandora: conversation so far]\n"));
    assert!(!sent.contains("the user switched this chat's model"));
}

#[test]
fn speaker_label_formats_known_and_unknown_agents() {
    assert_eq!(
        speaker_label("agy", Some("gemini-4-neon")),
        "Antigravity (model gemini-4-neon)"
    );
    assert_eq!(speaker_label("opencode", None), "OpenCode");
    assert_eq!(speaker_label("claude", Some("")), "Claude");
    assert_eq!(
        speaker_label("custom-agent", Some("m1")),
        "custom-agent (model m1)"
    );
    assert_eq!(speaker_label("custom-agent", None), "custom-agent");
}
