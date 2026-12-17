mod common;

use common::orch_setup::TestHarness;
use pandora_core::orch::chat_wake::{format_worker_report, is_wake_eligible_message};
use pandora_core::session::orchestrator_brief::{mark_prompt_sent, prepare_prompt};
use pandora_core::session::process::build_session_env;
use pandora_core::store::orchestrator::NewOrchestrator;
use serde_json::json;

async fn create_chat_root_in_project(
    h: &mut TestHarness,
    project_id: i64,
    is_orchestrator: bool,
) -> i64 {
    let orch = h
        .ok(
            "orch.create",
            json!({
                "project_id": project_id,
                "agent": "opencode",
                "title": "Root Chat",
                "open_in": "chat",
                "is_orchestrator": is_orchestrator
            }),
        )
        .await;
    orch["id"].as_i64().unwrap()
}

async fn setup_chat_root(h: &mut TestHarness, is_orchestrator: bool) -> (i64, i64) {
    let repo_str = h.env.repo.to_string_lossy().into_owned();
    let proj = h.ok("project.add", json!({ "path": repo_str })).await;
    let project_id = proj["id"].as_i64().unwrap();
    let orch_id = create_chat_root_in_project(h, project_id, is_orchestrator).await;
    (project_id, orch_id)
}

#[tokio::test]
async fn chat_dispatch_requires_orchestration_enabled_and_root_orchestrator() {
    let mut h = TestHarness::new("chat-dispatch-gates");
    let (project_id, root_id) = setup_chat_root(&mut h, true).await;

    let task = h
        .ok(
            "task.create",
            json!({ "orchestrator_id": root_id, "title": "Build X", "spec": "SPEC_X" }),
        )
        .await;
    let task_id = task["id"].as_i64().unwrap();

    let off_resp = h
        .call(
            "task.dispatch",
            json!({ "task_id": task_id, "open_in": "chat" }),
        )
        .await;
    let off_msg = off_resp.error.unwrap().message;
    assert_eq!(
        off_msg,
        "Orchestrator mode is off. Turn it on in Settings > Orchestration."
    );

    h.ok(
        "setting.set",
        json!({ "key": "orchestration.enabled", "value": true }),
    )
    .await;

    let non_orch_id = create_chat_root_in_project(&mut h, project_id, false).await;
    let task2 = h
        .ok(
            "task.create",
            json!({ "orchestrator_id": non_orch_id, "title": "Build Y", "spec": "SPEC_Y" }),
        )
        .await;
    let non_orch_resp = h
        .call(
            "task.dispatch",
            json!({ "task_id": task2["id"].as_i64().unwrap(), "open_in": "chat" }),
        )
        .await;
    assert_eq!(
        non_orch_resp.error.unwrap().message,
        "Only a workspace orchestrator can start sub-agents."
    );
}

#[tokio::test]
async fn chat_dispatch_creates_child_worker_env_and_enforces_max_workers() {
    let mut h = TestHarness::new("chat-dispatch-ok");
    let (project_id, root_id) = setup_chat_root(&mut h, true).await;
    h.ok(
        "setting.set",
        json!({ "key": "orchestration.enabled", "value": true }),
    )
    .await;
    h.ok(
        "setting.set",
        json!({ "key": "orchestration.max_workers", "value": 1 }),
    )
    .await;

    let t1 = h
        .ok(
            "task.create",
            json!({ "orchestrator_id": root_id, "title": "Child Task 1", "spec": "Spec 1" }),
        )
        .await;
    let t2 = h
        .ok(
            "task.create",
            json!({ "orchestrator_id": root_id, "title": "Child Task 2", "spec": "Spec 2" }),
        )
        .await;

    let dispatched = h
        .ok(
            "task.dispatch",
            json!({ "task_id": t1["id"].as_i64().unwrap(), "open_in": "chat" }),
        )
        .await;
    let child_id = dispatched["chat_orch_id"].as_i64().unwrap();
    let worker_id = dispatched["worker"]["id"].as_i64().unwrap();
    assert_eq!(dispatched["worker"]["chat_orch_id"], child_id);
    assert_eq!(dispatched["task"]["status"], "on_going");

    let orches = h.ok("orch.list", json!({ "project_id": project_id })).await;
    let child = orches
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"].as_i64() == Some(child_id))
        .unwrap();
    assert_eq!(child["parent_id"], root_id);
    assert_eq!(child["open_in"], "chat");
    assert_eq!(child["title"], "Child Task 1");

    let root_env = build_session_env(h.state.store(), root_id);
    assert_eq!(
        root_env.get("PANDORA_ORCH_ID").map(String::as_str),
        Some(root_id.to_string().as_str())
    );
    assert_eq!(
        root_env.get("PANDORA_ROLE").map(String::as_str),
        Some("orchestrator")
    );

    let child_env = build_session_env(h.state.store(), child_id);
    assert_eq!(
        child_env.get("PANDORA_ORCH_ID").map(String::as_str),
        Some(root_id.to_string().as_str())
    );
    assert_eq!(
        child_env.get("PANDORA_WORKER_ID").map(String::as_str),
        Some(worker_id.to_string().as_str())
    );
    assert_eq!(
        child_env.get("PANDORA_TASK_ID").map(String::as_str),
        Some(t1["id"].as_i64().unwrap().to_string().as_str())
    );
    assert_eq!(
        child_env.get("PANDORA_ROLE").map(String::as_str),
        Some("worker")
    );

    let limit_resp = h
        .call(
            "task.dispatch",
            json!({ "task_id": t2["id"].as_i64().unwrap(), "open_in": "chat" }),
        )
        .await;
    assert_eq!(
        limit_resp.error.unwrap().message,
        "1 sub-agents are already running. Wait for one to finish."
    );
}

#[tokio::test]
async fn wake_format_and_non_worker_filter() {
    let mut h = TestHarness::new("chat-wake-fmt");
    let (_project_id, root_id) = setup_chat_root(&mut h, true).await;
    h.ok(
        "setting.set",
        json!({ "key": "orchestration.enabled", "value": true }),
    )
    .await;

    let task = h
        .ok(
            "task.create",
            json!({ "orchestrator_id": root_id, "title": "Fix Auth", "spec": "S" }),
        )
        .await;
    let task_id = task["id"].as_i64().unwrap();
    let dispatched = h
        .ok(
            "task.dispatch",
            json!({ "task_id": task_id, "open_in": "chat" }),
        )
        .await;
    let worker_id = dispatched["worker"]["id"].as_i64().unwrap();

    h.ok(
        "inbox.post",
        json!({ "worker_id": worker_id, "kind": "worker_done", "body": "all tests pass" }),
    )
    .await;

    let msgs = h
        .state
        .store()
        .list_messages_filtered(root_id, true)
        .unwrap();
    assert_eq!(msgs.len(), 1);
    assert!(is_wake_eligible_message(&msgs[0]));
    let formatted = format_worker_report(h.state.store(), &msgs[0]).unwrap();
    assert_eq!(
        formatted,
        format!(
            "[Pandora] Sub-agent opencode on task #{task_id} \"Fix Auth\" reported: all tests pass"
        )
    );

    let non_worker = h
        .state
        .store()
        .insert_message(root_id, None, "worker_done", &json!("x"))
        .unwrap();
    assert!(!is_wake_eligible_message(&non_worker));
    assert!(format_worker_report(h.state.store(), &non_worker).is_none());
}

#[test]
fn orchestrator_brief_is_sent_only_once() {
    let store = pandora_core::store::Store::open_in_memory().unwrap();
    let proj = store.insert_project("/tmp/repo", "repo").unwrap();
    let orch = store
        .insert_orchestrator(NewOrchestrator {
            project_id: proj.id,
            number: 1,
            slug: Some("root"),
            agent: "codex",
            worktree_path: Some("/tmp/repo"),
            branch: Some("main"),
        })
        .unwrap();
    store.set_orchestrator_open_in(orch.id, "chat").unwrap();
    store
        .set_orchestrator_is_orchestrator(orch.id, true)
        .unwrap();
    store
        .set_setting("orchestration.enabled", &json!(true))
        .unwrap();
    store
        .set_setting("orchestration.max_workers", &json!(4))
        .unwrap();

    let orch = store.get_orchestrator(orch.id).unwrap().unwrap();
    let first = prepare_prompt(&store, &orch, "hello").unwrap();
    assert!(first.contains("[Workspace Orchestrator Context]"));
    assert!(first.contains("At most 4 sub-agents can run concurrently."));
    assert!(first.ends_with("hello"));

    mark_prompt_sent(&store, &orch);

    let second = prepare_prompt(&store, &orch, "next").unwrap();
    assert_eq!(second, "next");
}
