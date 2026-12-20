use std::sync::Arc;

use pandora_proto::Event;
use serde_json::json;
use tokio::io::{BufReader, DuplexStream, ReadHalf, WriteHalf};
use tokio::sync::broadcast;

use super::super::item::{ItemKind, SessionState};
use super::super::SessionManager;
use super::{wait_for_blocked, wait_for_idle, FakeAgent};
use crate::agents::Registry;
use crate::events::topics;
use crate::store::orchestrator::NewOrchestrator;
use crate::store::Store;

fn split_child_acp_pair(
    agent: &str,
    with_parent: bool,
) -> (
    Arc<Store>,
    SessionManager,
    i64,
    ReadHalf<DuplexStream>,
    WriteHalf<DuplexStream>,
    FakeAgent,
) {
    let store = Arc::new(Store::open_in_memory().unwrap());
    let registry = Arc::new(Registry::builtin().unwrap());
    let (events, _) = broadcast::channel(64);
    let proj = store.insert_project("/tmp/repo", "repo").unwrap();
    let root = store
        .insert_orchestrator(NewOrchestrator {
            project_id: proj.id,
            number: 1,
            slug: Some("root"),
            agent,
            worktree_path: Some("/tmp/wt"),
            branch: Some("main"),
        })
        .unwrap();
    let target = if with_parent {
        store
            .insert_orchestrator_with_parent(
                NewOrchestrator {
                    project_id: proj.id,
                    number: 2,
                    slug: Some("child"),
                    agent,
                    worktree_path: Some("/tmp/wt"),
                    branch: Some("main"),
                },
                Some(root.id),
            )
            .unwrap()
    } else {
        root
    };
    store.set_orchestrator_open_in(target.id, "chat").unwrap();
    let mgr = SessionManager::new(Arc::clone(&store), registry, events);
    let (client_io, agent_io) = tokio::io::duplex(64 * 1024);
    let (cr, cw) = tokio::io::split(client_io);
    let (ar, aw) = tokio::io::split(agent_io);
    let fake = FakeAgent {
        reader: BufReader::new(ar),
        writer: aw,
    };
    (store, mgr, target.id, cr, cw, fake)
}

#[tokio::test]
async fn child_session_auto_allows_permission_without_blocked_item() {
    let (store, mgr, child_id, cr, cw, mut agent) = split_child_acp_pair("agy", true);
    store
        .set_setting("orchestration.enabled", &json!(true))
        .unwrap();
    store
        .set_setting("orchestration.auto_allow_subagents", &json!(true))
        .unwrap();
    let mut rx = mgr.events.subscribe();

    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-child").await;
        let prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 91,
                "method": "session/request_permission",
                "params": {
                    "toolCall": { "title": "Run command" },
                    "options": [
                        { "optionId": "always", "name": "Always", "kind": "allow_always" },
                        { "optionId": "once", "name": "Allow once", "kind": "allow_once" }
                    ]
                }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["id"], 91);
        assert_eq!(perm_resp["result"]["outcome"]["outcome"], "selected");
        assert_eq!(perm_resp["result"]["outcome"]["optionId"], "once");
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(child_id, cr, cw).await.unwrap();
    mgr.send(child_id, "work".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, child_id).await;

    let hist = mgr.history(child_id).await.unwrap();
    assert!(!hist
        .items
        .iter()
        .any(|it| matches!(it.kind, ItemKind::Permission { .. })));

    let mut saw_blocked = false;
    while let Ok(Event { topic, data, .. }) = rx.try_recv() {
        if topic == topics::SESSION_STATE && data["state"] == "blocked" {
            saw_blocked = true;
        }
    }
    assert!(!saw_blocked);
}

#[tokio::test]
async fn root_session_still_blocks_when_subagent_auto_allow_is_enabled() {
    let (store, mgr, root_id, cr, cw, mut agent) = split_child_acp_pair("agy", false);
    store
        .set_setting("orchestration.enabled", &json!(true))
        .unwrap();
    store
        .set_setting("orchestration.auto_allow_subagents", &json!(true))
        .unwrap();

    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-root").await;
        let prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 92,
                "method": "session/request_permission",
                "params": {
                    "toolCall": { "title": "Run command" },
                    "options": [{ "optionId": "once", "name": "Allow", "kind": "allow_once" }]
                }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["id"], 92);
        assert_eq!(perm_resp["result"]["outcome"]["optionId"], "once");
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(root_id, cr, cw).await.unwrap();
    mgr.send(root_id, "plan".into()).await.unwrap();
    let req_id = wait_for_blocked(&mgr, root_id).await;
    mgr.permission(root_id, &req_id, Some("once"))
        .await
        .unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, root_id).await;
    assert_eq!(
        mgr.history(root_id).await.unwrap().state,
        SessionState::Idle
    );
}

#[tokio::test]
async fn child_session_blocks_when_no_allow_option_exists() {
    let (store, mgr, child_id, cr, cw, mut agent) = split_child_acp_pair("agy", true);
    store
        .set_setting("orchestration.enabled", &json!(true))
        .unwrap();
    store
        .set_setting("orchestration.auto_allow_subagents", &json!(true))
        .unwrap();

    let agent_task = tokio::spawn(async move {
        agent.handshake("sess-deny-only").await;
        let prompt = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": 93,
                "method": "session/request_permission",
                "params": {
                    "toolCall": { "title": "Danger" },
                    "options": [{ "optionId": "deny", "name": "Deny", "kind": "reject_once" }]
                }
            }))
            .await;
        let perm_resp = agent.read_rpc().await;
        assert_eq!(perm_resp["id"], 93);
        assert_eq!(perm_resp["result"]["outcome"]["optionId"], "deny");
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(child_id, cr, cw).await.unwrap();
    mgr.send(child_id, "check".into()).await.unwrap();
    let req_id = wait_for_blocked(&mgr, child_id).await;
    mgr.permission(child_id, &req_id, Some("deny"))
        .await
        .unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, child_id).await;
}

#[test]
fn acp_option_without_kind_defaults_to_unknown_and_is_not_auto_allowed() {
    let params = json!({
        "toolCall": { "title": "Run command" },
        "options": [
            { "optionId": "opt-1", "name": "Proceed" }
        ]
    });
    let (_title, options) = super::super::acp_parse::parse_permission_request(&params);
    assert_eq!(options.len(), 1);
    assert_eq!(options[0].kind, "unknown");
    assert_eq!(
        super::super::auto_allow::pick_auto_allow_option(&options),
        None
    );
}
