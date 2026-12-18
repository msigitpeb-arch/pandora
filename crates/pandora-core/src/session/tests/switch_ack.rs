use serde_json::json;

use super::super::SessionManager;

#[tokio::test]
async fn switch_to_codex_requires_ack() {
    let (store, registry, events, orch_id) = super::setup_chat_env("agy");
    let mgr = SessionManager::new(store.clone(), registry, events);

    let err = mgr
        .switch_agent(orch_id, "codex", None, None)
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "Structured chat for Codex is not enabled. Turn it on in Settings > Agents."
    );

    store
        .set_setting("agent.structured_ack.codex", &json!(true))
        .unwrap();
    mgr.switch_agent(orch_id, "codex", None, None)
        .await
        .unwrap();
    assert_eq!(
        store.get_orchestrator(orch_id).unwrap().unwrap().agent,
        "codex"
    );
}
