mod common;

use std::path::Path;
use std::time::Duration;

use common::orch_setup::TestHarness;
use pandora_proto::Event;
use serde_json::json;
use tokio::sync::broadcast;
use tokio::time::Instant;

async fn wait_event<F>(
    rx: &mut broadcast::Receiver<Event>,
    timeout: Duration,
    label: &str,
    mut pred: F,
) -> Event
where
    F: FnMut(&Event) -> bool,
{
    let deadline = Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        assert!(!remaining.is_zero(), "timed out waiting for event {label}");
        match tokio::time::timeout(remaining, rx.recv()).await {
            Ok(Ok(ev)) if pred(&ev) => return ev,
            Ok(Ok(_)) | Ok(Err(broadcast::error::RecvError::Lagged(_))) => continue,
            Ok(Err(broadcast::error::RecvError::Closed)) => panic!("events channel closed"),
            Err(_) => panic!("timed out waiting for event {label}"),
        }
    }
}

async fn add_project(h: &mut TestHarness) -> i64 {
    let repo_path = h.env.repo.clone();
    h.ok("project.add", json!({ "path": repo_path })).await["id"]
        .as_i64()
        .unwrap()
}

async fn wait_orch_event(
    rx: &mut broadcast::Receiver<Event>,
    orch_id: i64,
    topic: &str,
    timeout: Duration,
) -> Event {
    wait_event(rx, timeout, topic, |e| {
        e.topic == topic && e.data["orchestrator_id"] == orch_id
    })
    .await
}

async fn create_started_orch(
    h: &mut TestHarness,
    project_id: i64,
    agent: &str,
    title: &str,
) -> (i64, u64, String) {
    let orch = h
        .ok(
            "orch.create",
            json!({ "project_id": project_id, "agent": agent, "title": title, "start": true }),
        )
        .await;
    let orch_id = orch["id"].as_i64().unwrap();
    let pane_id = orch["pane_id"].as_u64().unwrap();
    let wt = orch["worktree_path"].as_str().unwrap().to_owned();
    h.wait_idle(pane_id, Duration::from_secs(10)).await;
    (orch_id, pane_id, wt)
}

#[tokio::test]
async fn two_orchestrators_run_concurrently_with_distinct_panes() {
    let mut h = TestHarness::new("multi-orch");
    let repo_path = h.env.repo.clone();
    let proj = h.ok("project.add", json!({ "path": repo_path })).await;
    let project_id = proj["id"].as_i64().unwrap();

    let (o1_id, p1, wt1) = create_started_orch(&mut h, project_id, "fake", "First").await;
    let (o2_id, p2, wt2) = create_started_orch(&mut h, project_id, "fake", "Second").await;

    assert_ne!(o1_id, o2_id);
    assert_ne!(p1, p2);
    assert_ne!(wt1, wt2);

    h.ok("pane.write", json!({ "id": p1, "data": "PING_O1\r" }))
        .await;
    h.ok("pane.write", json!({ "id": p2, "data": "PING_O2\r" }))
        .await;
    h.wait_screen_contains(p1, "PING_O1", Duration::from_secs(5))
        .await;
    h.wait_screen_contains(p2, "PING_O2", Duration::from_secs(5))
        .await;

    let _ = h.state.pty().kill_all();
}

#[tokio::test]
async fn handoff_success_preserves_worker_and_archives_chat() {
    let mut h = TestHarness::new("handoff-ok");
    let mut events_rx = h.events_tx.subscribe();
    let repo_path = h.env.repo.clone();
    let proj = h.ok("project.add", json!({ "path": repo_path })).await;
    let project_id = proj["id"].as_i64().unwrap();

    let (orch_id, old_pane, wt) =
        create_started_orch(&mut h, project_id, "fake_handoff", "Main").await;
    h.ok(
        "pane.write",
        json!({ "id": old_pane, "data": "halo orch\r" }),
    )
    .await;
    h.wait_screen_contains(old_pane, "halo orch", Duration::from_secs(5))
        .await;

    let task = h
        .ok(
            "task.create",
            json!({ "orchestrator_id": orch_id, "title": "Work", "spec": "SPEC_W" }),
        )
        .await;
    let dispatched = h
        .ok("task.dispatch", json!({ "task_id": task["id"] }))
        .await;
    let worker_pane = dispatched["pane_id"].as_u64().unwrap();
    h.wait_screen_contains(worker_pane, "SPEC_W", Duration::from_secs(10))
        .await;

    let sw = h
        .ok(
            "orch.switch_agent",
            json!({ "orchestrator_id": orch_id, "agent": "fake" }),
        )
        .await;
    assert_eq!(sw["state"], "started");

    wait_event(
        &mut events_rx,
        Duration::from_secs(10),
        "handoff_started",
        |e| e.topic == "handoff_started" && e.data["orchestrator_id"] == orch_id,
    )
    .await;
    let done = wait_event(
        &mut events_rx,
        Duration::from_secs(15),
        "handoff_done",
        |e| e.topic == "handoff_done" && e.data["orchestrator_id"] == orch_id,
    )
    .await;
    assert_eq!(done.data["agent"], "fake");
    assert_eq!(done.data["direct"], false);

    assert!(h.state.pty().is_exited(old_pane).unwrap_or(true));
    assert!(!h.state.pty().is_exited(worker_pane).unwrap_or(true));

    let list = h.ok("orch.list", json!({ "project_id": project_id })).await;
    let orch_rec = list
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == orch_id)
        .unwrap();
    assert_eq!(orch_rec["agent"], "fake");
    let new_pane = orch_rec["pane_id"].as_u64().unwrap();
    assert_ne!(new_pane, old_pane);

    h.wait_screen_contains(new_pane, "handoff.md", Duration::from_secs(10))
        .await;

    let hist = h
        .ok("orch.history", json!({ "orchestrator_id": orch_id }))
        .await;
    let archives = hist.as_array().unwrap();
    assert_eq!(archives.len(), 1);
    assert_eq!(archives[0]["agent"], "fake_handoff");
    assert_eq!(archives[0]["mode"], "terminal");
    assert!(archives[0]["messages"]["screen"].is_array());
    assert!(Path::new(&wt).join(".pandora").join("handoff.md").exists());

    let _ = h.state.pty().kill_all();
}

#[tokio::test]
async fn handoff_timeout_keeps_old_agent_alive() {
    let mut h = TestHarness::new("handoff-timeout");
    let mut events_rx = h.events_tx.subscribe();
    let repo_path = h.env.repo.clone();
    let proj = h.ok("project.add", json!({ "path": repo_path })).await;
    let project_id = proj["id"].as_i64().unwrap();

    let (orch_id, old_pane, _) = create_started_orch(&mut h, project_id, "fake", "Timeout").await;
    h.ok(
        "pane.write",
        json!({ "id": old_pane, "data": "non empty\r" }),
    )
    .await;
    h.wait_screen_contains(old_pane, "non empty", Duration::from_secs(5))
        .await;

    let sw = h
        .ok(
            "orch.switch_agent",
            json!({ "orchestrator_id": orch_id, "agent": "fake_handoff", "timeout_secs": 2 }),
        )
        .await;
    assert_eq!(sw["state"], "started");

    let failed = wait_event(
        &mut events_rx,
        Duration::from_secs(10),
        "handoff_failed",
        |e| e.topic == "handoff_failed" && e.data["orchestrator_id"] == orch_id,
    )
    .await;
    assert_eq!(failed.data["reason"], "timeout");
    assert!(!h.state.pty().is_exited(old_pane).unwrap_or(true));

    let list = h.ok("orch.list", json!({ "project_id": project_id })).await;
    assert_eq!(list[0]["agent"], "fake");

    let _ = h.state.pty().kill_all();
}

#[tokio::test]
async fn handoff_empty_chat_switches_directly_under_5s() {
    let mut h = TestHarness::new("handoff-empty");
    let mut events_rx = h.events_tx.subscribe();
    let project_id = add_project(&mut h).await;
    let (orch_id, old_pane, wt) =
        create_started_orch(&mut h, project_id, "fake_handoff", "Empty").await;
    let start = Instant::now();
    let sw = h
        .ok(
            "orch.switch_agent",
            json!({ "orchestrator_id": orch_id, "agent": "fake" }),
        )
        .await;
    assert_eq!(sw["state"], "started");

    let done = wait_orch_event(
        &mut events_rx,
        orch_id,
        "handoff_done",
        Duration::from_secs(5),
    )
    .await;
    assert!(start.elapsed() < Duration::from_secs(5));
    assert_eq!(done.data["direct"], true);
    assert!(!Path::new(&wt).join(".pandora").join("handoff.md").exists());
    assert!(h.state.pty().is_exited(old_pane).unwrap_or(true));
    let _ = h.state.pty().kill_all();
}

#[tokio::test]
async fn handoff_cancel_and_concurrent_switch_rejected() {
    let mut h = TestHarness::new("handoff-cancel");
    let mut events_rx = h.events_tx.subscribe();
    let repo_path = h.env.repo.clone();
    let proj = h.ok("project.add", json!({ "path": repo_path })).await;
    let project_id = proj["id"].as_i64().unwrap();

    let (orch_id, old_pane, _) = create_started_orch(&mut h, project_id, "fake", "Cancel").await;
    h.ok("pane.write", json!({ "id": old_pane, "data": "hello\r" }))
        .await;
    h.wait_screen_contains(old_pane, "hello", Duration::from_secs(5))
        .await;

    let sw = h
        .ok(
            "orch.switch_agent",
            json!({ "orchestrator_id": orch_id, "agent": "fake_handoff", "timeout_secs": 30 }),
        )
        .await;
    assert_eq!(sw["state"], "started");

    let second = h
        .call(
            "orch.switch_agent",
            json!({ "orchestrator_id": orch_id, "agent": "fake_handoff" }),
        )
        .await;
    assert!(second.error.is_some());

    wait_event(
        &mut events_rx,
        Duration::from_secs(5),
        "handoff_started",
        |e| e.topic == "handoff_started" && e.data["orchestrator_id"] == orch_id,
    )
    .await;

    h.ok("orch.switch_cancel", json!({ "orchestrator_id": orch_id }))
        .await;

    let failed = wait_event(
        &mut events_rx,
        Duration::from_secs(5),
        "handoff_failed",
        |e| e.topic == "handoff_failed" && e.data["orchestrator_id"] == orch_id,
    )
    .await;
    assert_eq!(failed.data["reason"], "cancelled");
    assert!(!h.state.pty().is_exited(old_pane).unwrap_or(true));

    let no_handoff = h
        .call("orch.handoff_ready", json!({ "orchestrator_id": orch_id }))
        .await;
    assert!(no_handoff.error.is_some());

    let _ = h.state.pty().kill_all();
}
