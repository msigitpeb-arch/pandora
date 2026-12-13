mod common;

use std::time::{Duration, Instant};

use common::CliHarness;
use serde_json::Value;

#[test]
fn orch_new_list_and_start() {
    let h = CliHarness::start("orch-new");
    let repo_str = h.repo.to_string_lossy().into_owned();
    let proj = h.ok_json(&["--json", "project", "add", &repo_str], &[]);
    let pid_str = proj["id"].as_i64().unwrap().to_string();

    let orch = h.ok_json(
        &[
            "--json", "orch", "new", &pid_str, "--agent", "fake", "--slug", "fitur", "--start",
        ],
        &[],
    );
    assert!(orch["id"].as_i64().is_some());
    assert!(orch["pane_id"].as_u64().is_some());

    let orchs = h.ok_json(&["--json", "orch", "list", &pid_str], &[]);
    assert_eq!(orchs.as_array().unwrap().len(), 1);
}

#[test]
fn orch_switch_agent() {
    let h = CliHarness::start("orch-switch");
    let repo_str = h.repo.to_string_lossy().into_owned();
    let proj = h.ok_json(&["--json", "project", "add", &repo_str], &[]);
    let pid_str = proj["id"].as_i64().unwrap().to_string();
    let orch = h.ok_json(
        &[
            "--json", "orch", "new", &pid_str, "--agent", "fake", "--start",
        ],
        &[],
    );
    let orch_id = orch["id"].as_i64().unwrap().to_string();

    let sw = h.ok_json(&["--json", "orch", "switch-agent", &orch_id, "fake2"], &[]);
    assert_eq!(sw["state"], "started");

    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        let list = h.ok_json(&["--json", "orch", "list", &pid_str], &[]);
        if list[0]["agent"] == "fake2" {
            break;
        }
        assert!(Instant::now() < deadline, "agent did not switch to fake2");
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn core_restart_changes_pid() {
    let h = CliHarness::start("orch-restart");
    let before = h.ok_json(&["--json", "status"], &[]);
    let old_pid = before["pid"].as_u64().unwrap();
    h.ok_json(&["--json", "restart"], &[]);

    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        let out = h.run(&["--json", "status"], &[]);
        if out.status.success() {
            let val: Value = serde_json::from_slice(&out.stdout).unwrap();
            if val["pid"].as_u64() != Some(old_pid) {
                break;
            }
        }
        assert!(
            Instant::now() < deadline,
            "core did not restart with new pid"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}
