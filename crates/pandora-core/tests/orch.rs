mod common;

use std::time::Duration;

use common::orch_setup::{drain_events, setup_orch, TestHarness};
use serde_json::json;

#[tokio::test]
async fn orchestration_end_to_end_with_fake_agent() {
    let mut h = TestHarness::new("e2e");
    let mut events_rx = h.events_tx.subscribe();
    let (orch_id, orch_pane_id) = setup_orch(&mut h).await;

    let task = h
        .ok(
            "task.create",
            json!({
                "orchestrator_id": orch_id,
                "title": "Implement feature",
                "spec": "SPEC_UNIK_123"
            }),
        )
        .await;
    let task_id = task["id"].as_i64().unwrap();
    assert_eq!(task["status"], "ready");

    let dispatched = h.ok("task.dispatch", json!({ "task_id": task_id })).await;
    let worker_id = dispatched["worker"]["id"].as_i64().unwrap();
    let worker_pane_id = dispatched["pane_id"].as_u64().unwrap();
    assert_eq!(dispatched["task"]["status"], "on_going");

    h.wait_screen_contains(worker_pane_id, "SPEC_UNIK_123", Duration::from_secs(10))
        .await;
    h.wait_screen_contains(
        worker_pane_id,
        &format!("WORKER_ID={worker_id}"),
        Duration::from_secs(10),
    )
    .await;

    let _ = drain_events(&mut events_rx);

    h.ok(
        "inbox.post",
        json!({ "worker_id": worker_id, "kind": "worker_done", "body": "selesai" }),
    )
    .await;

    let tasks = h
        .ok("task.list", json!({ "orchestrator_id": orch_id }))
        .await;
    assert_eq!(tasks[0]["status"], "review");

    let workers = h
        .ok("worker.list", json!({ "orchestrator_id": orch_id }))
        .await;
    assert_eq!(workers.as_array().unwrap().len(), 1);
    assert_eq!(workers[0]["id"], worker_id);
    assert_eq!(workers[0]["pane_id"], worker_pane_id);

    let unread = h
        .ok(
            "inbox.list",
            json!({ "orchestrator_id": orch_id, "unread_only": true }),
        )
        .await;
    assert_eq!(unread.as_array().unwrap().len(), 1);

    h.wait_screen_contains(
        orch_pane_id,
        "pesan baru dari worker",
        Duration::from_secs(10),
    )
    .await;

    let events = drain_events(&mut events_rx);
    assert!(events.iter().any(|e| e.topic == "inbox_message"));
    assert!(events.iter().any(|e| {
        e.topic == "task_changed" && e.data["task_id"] == task_id && e.data["status"] == "review"
    }));

    let done = h
        .ok(
            "task.set_status",
            json!({ "task_id": task_id, "status": "done" }),
        )
        .await;
    assert_eq!(done["status"], "done");

    let invalid = h
        .call(
            "task.set_status",
            json!({ "task_id": task_id, "status": "review" }),
        )
        .await;
    assert!(invalid.error.is_some());

    let _ = h.state.pty().kill_all();
}

#[tokio::test]
async fn escalation_question_and_invalid_kind() {
    let mut h = TestHarness::new("esc");
    let mut events_rx = h.events_tx.subscribe();
    let (orch_id, _) = setup_orch(&mut h).await;

    let task = h
        .ok(
            "task.create",
            json!({ "orchestrator_id": orch_id, "title": "Esc test", "spec": "SPEC_ESC" }),
        )
        .await;
    let task_id = task["id"].as_i64().unwrap();
    let dispatched = h.ok("task.dispatch", json!({ "task_id": task_id })).await;
    let worker_id = dispatched["worker"]["id"].as_i64().unwrap();

    let bad_kind = h
        .call(
            "inbox.post",
            json!({ "worker_id": worker_id, "kind": "unknown_kind", "body": "x" }),
        )
        .await;
    assert!(bad_kind.error.is_some());

    h.ok(
        "inbox.post",
        json!({ "worker_id": worker_id, "kind": "question", "body": "tanya?" }),
    )
    .await;
    let tasks = h
        .ok("task.list", json!({ "orchestrator_id": orch_id }))
        .await;
    assert_eq!(tasks[0]["status"], "on_going");

    let _ = drain_events(&mut events_rx);
    h.ok(
        "inbox.post",
        json!({ "worker_id": worker_id, "kind": "escalation", "body": "butuh user" }),
    )
    .await;
    let tasks = h
        .ok("task.list", json!({ "orchestrator_id": orch_id }))
        .await;
    assert_eq!(tasks[0]["status"], "needs_you");

    let events = drain_events(&mut events_rx);
    assert!(events.iter().any(|e| {
        e.topic == "task_changed" && e.data["task_id"] == task_id && e.data["status"] == "needs_you"
    }));

    let resumed = h
        .ok(
            "task.set_status",
            json!({ "task_id": task_id, "status": "on_going" }),
        )
        .await;
    assert_eq!(resumed["status"], "on_going");

    let failed = h
        .ok(
            "task.set_status",
            json!({ "task_id": task_id, "status": "failed" }),
        )
        .await;
    assert_eq!(failed["status"], "failed");

    let retried = h
        .ok(
            "task.set_status",
            json!({ "task_id": task_id, "status": "ready" }),
        )
        .await;
    assert_eq!(retried["status"], "ready");

    let _ = h.state.pty().kill_all();
}
