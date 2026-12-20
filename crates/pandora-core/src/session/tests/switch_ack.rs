use serde_json::json;

use super::super::SessionManager;

#[tokio::test]
async fn switch_to_codex_allowed_by_default_and_rejected_when_turned_off() {
    let (store, registry, events, orch_id) = super::setup_chat_env("agy");
    let mgr = SessionManager::new(store.clone(), registry, events);

    mgr.switch_agent(orch_id, "codex", None, None)
        .await
        .unwrap();
    assert_eq!(
        store.get_orchestrator(orch_id).unwrap().unwrap().agent,
        "codex"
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
