use serde_json::json;

use super::super::context::MAX_CONTEXT_CHARS;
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

async fn send_and_capture_prompt(mgr: &SessionManager, orch_id: i64, user_text: &str) -> String {
    let (cr, cw, mut fake) = new_fake_pair();
    let task = tokio::spawn(async move {
        fake.handshake("s2").await;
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
        ItemKind::AgentSwitch { from, to, to_model }
            if from == "agy" && to == "opencode" && to_model.as_deref() == Some("gpt-5")
    )));

    let sent_prompt = send_and_capture_prompt(&mgr, orch_id, "lanjut ya").await;
    assert!(sent_prompt.starts_with("[Konteks percakapan dari agent sebelumnya]\n"));
    assert!(sent_prompt.contains("User: halo agy"));
    assert!(sent_prompt.contains("Agent (agy): hai user"));
    assert!(
        sent_prompt.contains("\n[Akhir konteks percakapan sebelumnya]\n\nPesan baru:\nlanjut ya")
    );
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
            ItemKind::User { text } => Some(text),
            _ => None,
        })
        .next_back()
        .unwrap()
}

#[tokio::test]
async fn switch_to_claude_requires_ack() {
    let (store, registry, events, orch_id) = super::setup_chat_env("agy");
    let mgr = SessionManager::new(store.clone(), registry, events);

    let err = mgr
        .switch_agent(orch_id, "claude", None, None)
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "Chat terstruktur Claude belum diaktifkan di halaman Agent"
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
    let sent_prompt = send_and_capture_prompt(&mgr, orch_id, "baru").await;
    assert!(sent_prompt.contains("FIRST_"));
    assert!(sent_prompt.contains("[…dipotong]"));
    assert!(!sent_prompt.contains("MID_"));
    assert!(sent_prompt.contains("LAST_"));
    assert!(sent_prompt.contains("Agent (agy): r3"));
    assert!(sent_prompt.chars().count() < MAX_CONTEXT_CHARS + 200);
}
