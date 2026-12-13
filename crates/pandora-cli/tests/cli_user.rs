mod common;

use std::time::{Duration, Instant};

use common::CliHarness;

#[test]
fn status_and_agent_list() {
    let h = CliHarness::start("user-status");
    let status = h.ok_json(&["--json", "status"], &[]);
    assert!(status["pid"].as_u64().is_some());
    assert!(h.ok_text(&["status"], &[]).contains("pid="));

    let agents = h.ok_json(&["--json", "agent", "list"], &[]);
    let list = agents.as_array().unwrap();
    assert!(list.iter().any(|a| a["id"] == "claude"));
    assert!(list.iter().any(|a| a["id"] == "fake"));
}

#[test]
fn project_add_and_list() {
    let h = CliHarness::start("user-proj");
    let repo_str = h.repo.to_string_lossy().into_owned();
    let proj = h.ok_json(
        &["--json", "project", "add", &repo_str, "--name", "demo"],
        &[],
    );
    assert!(proj["id"].as_i64().is_some());
    assert_eq!(proj["name"], "demo");

    let projs = h.ok_json(&["--json", "project", "list"], &[]);
    assert_eq!(projs.as_array().unwrap().len(), 1);
}

#[test]
fn agent_start_and_pane_list_send_read() {
    let h = CliHarness::start("user-pane");
    let repo_str = h.repo.to_string_lossy().into_owned();
    let started = h.ok_json(
        &["--json", "agent", "start", "fake", "--cwd", &repo_str],
        &[],
    );
    let pane_id = started["pane_id"].as_u64().unwrap().to_string();

    let panes = h.ok_json(&["--json", "pane", "list"], &[]);
    assert!(!panes.as_array().unwrap().is_empty());

    h.ok_text(&["pane", "send", &pane_id, "CLI_PING_1", "--enter"], &[]);
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        let screen = h.ok_text(&["pane", "read", &pane_id], &[]);
        if screen.contains("CLI_PING_1") {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "screen did not contain CLI_PING_1: {screen}"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}
