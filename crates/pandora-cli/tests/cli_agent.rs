mod common;

use common::CliHarness;

fn setup_orch(h: &CliHarness) -> String {
    let repo_str = h.repo.to_string_lossy().into_owned();
    let proj = h.ok_json(&["--json", "project", "add", &repo_str], &[]);
    let pid_str = proj["id"].as_i64().unwrap().to_string();
    let orch = h.ok_json(
        &[
            "--json", "orch", "new", &pid_str, "--agent", "fake", "--start",
        ],
        &[],
    );
    orch["id"].as_i64().unwrap().to_string()
}

fn dispatch_worker(h: &CliHarness, task_id: i64) -> String {
    let d = h.ok_json(&["--json", "task", "dispatch", &task_id.to_string()], &[]);
    d["worker"]["id"].as_i64().unwrap().to_string()
}

#[test]
fn task_create_and_list() {
    let h = CliHarness::start("agent-tasks");
    let orch_id = setup_orch(&h);
    let orch_env = [("PANDORA_ORCH_ID", orch_id.as_str())];

    let spec_file = h.root.join("spec.txt");
    std::fs::write(&spec_file, "SPEC_FROM_FILE").unwrap();
    let spec_path = spec_file.to_string_lossy().into_owned();

    h.ok_json(
        &[
            "--json",
            "task",
            "create",
            "Task Satu",
            "--spec-file",
            &spec_path,
        ],
        &orch_env,
    );
    h.ok_json(
        &[
            "--json",
            "task",
            "create",
            "Task Dua",
            "--spec",
            "SPEC_INLINE",
        ],
        &orch_env,
    );

    let tasks = h.ok_json(&["--json", "task", "list"], &orch_env);
    assert_eq!(tasks.as_array().unwrap().len(), 2);
}

#[test]
fn worker_status_ask_done_and_escalate() {
    let h = CliHarness::start("agent-worker");
    let orch_id = setup_orch(&h);
    let orch_env = [("PANDORA_ORCH_ID", orch_id.as_str())];

    let t1 = h.ok_json(
        &["--json", "task", "create", "T1", "--spec", "S1"],
        &orch_env,
    );
    let t2 = h.ok_json(
        &["--json", "task", "create", "T2", "--spec", "S2"],
        &orch_env,
    );
    let w1 = dispatch_worker(&h, t1["id"].as_i64().unwrap());
    let w1_env = [("PANDORA_WORKER_ID", w1.as_str())];
    h.ok_json(&["--json", "worker", "status", "working"], &w1_env);
    h.ok_json(&["--json", "worker", "ask", "need info?"], &w1_env);
    h.ok_json(&["--json", "worker", "done", "all good"], &w1_env);

    let w2 = dispatch_worker(&h, t2["id"].as_i64().unwrap());
    let w2_env = [("PANDORA_WORKER_ID", w2.as_str())];
    h.ok_json(&["--json", "worker", "escalate", "blocked"], &w2_env);

    let tasks = h.ok_json(&["--json", "task", "list"], &orch_env);
    assert_eq!(tasks[0]["status"], "review");
    assert_eq!(tasks[1]["status"], "needs_you");
}

#[test]
fn inbox_check_marks_read_and_all_shows_history() {
    let h = CliHarness::start("agent-inbox");
    let orch_id = setup_orch(&h);
    let orch_env = [("PANDORA_ORCH_ID", orch_id.as_str())];

    let t1 = h.ok_json(
        &["--json", "task", "create", "T1", "--spec", "S1"],
        &orch_env,
    );
    let w1 = dispatch_worker(&h, t1["id"].as_i64().unwrap());
    let w1_env = [("PANDORA_WORKER_ID", w1.as_str())];
    h.ok_json(&["--json", "worker", "ask", "need info?"], &w1_env);
    h.ok_json(&["--json", "worker", "done", "all good"], &w1_env);

    let unread = h.ok_json(&["--json", "inbox", "check"], &orch_env);
    assert_eq!(unread.as_array().unwrap().len(), 2);
    let empty = h.ok_json(&["--json", "inbox", "check"], &orch_env);
    assert_eq!(empty.as_array().unwrap().len(), 0);
    let all = h.ok_json(&["--json", "inbox", "check", "--all"], &orch_env);
    assert_eq!(all.as_array().unwrap().len(), 2);
}

#[test]
fn handoff_done_without_active_handoff_exits_1() {
    let h = CliHarness::start("agent-handoff");
    let orch_id = setup_orch(&h);
    let orch_env = [("PANDORA_ORCH_ID", orch_id.as_str())];
    let no_handoff = h.run(&["handoff", "done"], &orch_env);
    assert_eq!(no_handoff.status.code(), Some(1));
}

#[test]
fn notifications_empty_then_after_worker_ask_and_read() {
    let h = CliHarness::start("agent-notifications");
    let empty = h.ok_json(&["--json", "notifications"], &[]);
    assert_eq!(empty.as_array().unwrap().len(), 0);

    let orch_id = setup_orch(&h);
    let orch_env = [("PANDORA_ORCH_ID", orch_id.as_str())];
    let t1 = h.ok_json(
        &["--json", "task", "create", "T1", "--spec", "S1"],
        &orch_env,
    );
    let w1 = dispatch_worker(&h, t1["id"].as_i64().unwrap());
    let w1_env = [("PANDORA_WORKER_ID", w1.as_str())];
    h.ok_json(&["--json", "worker", "ask", "need info?"], &w1_env);

    let mut items = Vec::new();
    for _ in 0..20 {
        let val = h.ok_json(&["--json", "notifications"], &[]);
        items = val.as_array().unwrap().clone();
        if !items.is_empty() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["kind"], "question");
    assert_eq!(items[0]["action"], "reply");

    let nid = items[0]["id"].as_i64().unwrap().to_string();
    let marked = h.ok_json(&["--json", "notifications", "read", &nid], &[]);
    assert_eq!(marked["updated"], 1);

    let after = h.ok_json(&["--json", "notifications"], &[]);
    assert_eq!(after.as_array().unwrap().len(), 0);
    let all = h.ok_json(&["--json", "notifications", "--all"], &[]);
    assert_eq!(all.as_array().unwrap().len(), 1);
}

#[test]
fn task_dispatch_open_in_chat_forwards_open_in_to_rpc() {
    let h = CliHarness::start("agent-dispatch-chat");
    let orch_id = setup_orch(&h);
    let orch_env = [("PANDORA_ORCH_ID", orch_id.as_str())];

    let t = h.ok_json(
        &["--json", "task", "create", "Chat Task", "--spec", "S"],
        &orch_env,
    );
    let tid = t["id"].as_i64().unwrap().to_string();
    let out = h.run(&["task", "dispatch", &tid, "--open-in", "chat"], &[]);
    assert_ne!(out.status.code(), Some(0));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(
        stderr.contains("Orchestrator mode is off"),
        "expected chat-mode gate error, got: {stderr}"
    );
}
