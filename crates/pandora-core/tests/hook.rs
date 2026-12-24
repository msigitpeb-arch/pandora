mod common;

use std::io::Write;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use common::{
    connect_retry, rpc, rpc_params, shell_cmd, shutdown_and_wait, start_core,
    wait_pane_output_contains, ChildGuard, TestEnv, CORE_START_TIMEOUT,
};
use pandora_proto::Message;
use serde_json::json;

fn run_relay_with_stdin(
    pane_id: Option<&str>,
    socket: &str,
    stdin_bytes: &[u8],
) -> std::process::Output {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_pandora-core"));
    cmd.args(["hook-relay", "claude"])
        .env("PANDORA_SOCKET", socket)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    match pane_id {
        Some(id) => {
            cmd.env("PANDORA_PANE_ID", id);
        }
        None => {
            cmd.env_remove("PANDORA_PANE_ID");
        }
    }
    let mut child = cmd.spawn().unwrap();
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(stdin_bytes);
    }
    child.wait_with_output().unwrap()
}

#[test]
fn relay_without_pane_id_exits_zero_with_no_output() {
    let out = run_relay_with_stdin(
        None,
        "pandora-nonexistent-socket",
        br#"{"session_id":"s1","hook_event_name":"Notification"}"#,
    );
    assert_eq!(out.status.code(), Some(0));
    assert!(out.stdout.is_empty());
    assert!(out.stderr.is_empty());
}

#[test]
fn relay_with_pane_id_and_dead_core_exits_zero_under_3s() {
    let start = Instant::now();
    let out = run_relay_with_stdin(
        Some("42"),
        "pandora-definitely-dead-socket-12345",
        br#"{"session_id":"s1","hook_event_name":"PreToolUse"}"#,
    );
    let elapsed = start.elapsed();
    assert_eq!(out.status.code(), Some(0));
    assert!(out.stdout.is_empty());
    assert!(out.stderr.is_empty());
    assert!(
        elapsed < Duration::from_secs(3),
        "relay took {elapsed:?} with dead core"
    );
}

#[tokio::test]
async fn relay_with_live_core_sets_blocked_and_emits_status_changed() {
    let (env, mut core, mut conn) = start_core("hook-relay-live").await;
    // Connecting can succeed before the core subscribes this connection to events; a reply cannot.
    let _ = rpc(&mut conn, 3, "ping").await;
    let endpoint = env.endpoint.clone();

    let out = tokio::task::spawn_blocking(move || {
        run_relay_with_stdin(
            Some("7"),
            &endpoint,
            br#"{"session_id":"sess-live","hook_event_name":"Notification","extra":"ignored"}"#,
        )
    })
    .await
    .unwrap();
    assert_eq!(out.status.code(), Some(0));
    assert!(out.stdout.is_empty());

    let deadline = Instant::now() + Duration::from_secs(3);
    let mut saw_event = false;
    while Instant::now() < deadline {
        if let Ok(Ok(Some(Message::Event(ev)))) =
            tokio::time::timeout(Duration::from_millis(200), conn.recv()).await
        {
            if ev.topic == "status_changed"
                && ev.data["pane_id"].as_u64() == Some(7)
                && ev.data["state"].as_str() == Some("blocked")
            {
                saw_event = true;
                break;
            }
        }
    }
    assert!(saw_event, "expected status_changed event for pane 7");

    let st = rpc_params(&mut conn, 1, "agent.status", json!({ "pane_id": 7 })).await;
    assert_eq!(st.result.unwrap()["state"].as_str(), Some("blocked"));

    shutdown_and_wait(conn, 2, &mut core).await;
}

#[tokio::test]
async fn hook_ipc_preview_install_status_uninstall() {
    let env = TestEnv::new("hook-ipc");
    let settings_path = env.home.join("claude-settings.json");
    std::fs::write(&settings_path, "{\n  \"userKey\": \"keep\"\n}\n").unwrap();

    let child = Command::new(env!("CARGO_BIN_EXE_pandora-core"))
        .env("PANDORA_HOME", &env.home)
        .env("PANDORA_SOCKET", &env.endpoint)
        .env("PANDORA_CLAUDE_SETTINGS", &settings_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut core = ChildGuard::new(child);
    let mut conn = connect_retry(&env.endpoint, CORE_START_TIMEOUT).await;

    let prev = rpc_params(&mut conn, 1, "hook.preview", json!({ "agent": "claude" })).await;
    let prev_val = prev.result.unwrap();
    let token = prev_val["token"].as_str().unwrap().to_owned();
    assert!(prev_val["after"]
        .as_str()
        .unwrap()
        .contains("hook-relay claude"));

    let inst = rpc_params(
        &mut conn,
        2,
        "hook.install",
        json!({ "agent": "claude", "token": token }),
    )
    .await;
    assert_eq!(inst.result.unwrap()["ok"].as_bool(), Some(true));

    let st = rpc_params(&mut conn, 3, "hook.status", json!({ "agent": "claude" })).await;
    let st_val = st.result.unwrap();
    assert_eq!(st_val["installed"].as_bool(), Some(true));
    assert_eq!(st_val["modified_since_install"].as_bool(), Some(false));

    let uninst = rpc_params(&mut conn, 4, "hook.uninstall", json!({ "agent": "claude" })).await;
    let uninst_val = uninst.result.unwrap();
    assert_eq!(uninst_val["uninstalled"].as_bool(), Some(true));
    assert_eq!(uninst_val["restored_exact"].as_bool(), Some(true));
    assert_eq!(
        std::fs::read_to_string(&settings_path).unwrap(),
        "{\n  \"userKey\": \"keep\"\n}\n"
    );

    shutdown_and_wait(conn, 5, &mut core).await;
}

#[tokio::test]
async fn agent_start_injects_pandora_pane_id_env() {
    let env = TestEnv::new("agent-pane-id-env");
    let agents_dir = env.home.join("agents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    std::fs::write(
        agents_dir.join("claude.toml"),
        format!(
            "id = \"claude\"\nname = \"Claude Shell\"\nbinary = \"{}\"\nversion_pattern = \".*\"\n",
            shell_cmd()
        ),
    )
    .unwrap();

    let mut core = ChildGuard::new(env.spawn_core());
    let mut conn = connect_retry(&env.endpoint, CORE_START_TIMEOUT).await;

    let start_resp = rpc_params(
        &mut conn,
        1,
        "agent.start",
        json!({ "agent": "claude", "cwd": env.home }),
    )
    .await;
    let pane_id = start_resp.result.unwrap()["pane_id"].as_u64().unwrap();

    let attach = rpc_params(&mut conn, 2, "pane.attach", json!({ "id": pane_id })).await;
    let b64 = attach.result.unwrap()["scrollback"]
        .as_str()
        .unwrap()
        .to_owned();
    let initial = STANDARD.decode(b64).unwrap();

    let cmd_str = if cfg!(windows) {
        "echo PANE=%PANDORA_PANE_ID%\r\n"
    } else {
        "echo PANE=$PANDORA_PANE_ID\n"
    };
    let wr = rpc_params(
        &mut conn,
        3,
        "pane.write",
        json!({ "id": pane_id, "data": cmd_str }),
    )
    .await;
    assert!(wr.result.is_some());

    let expected = format!("PANE={pane_id}");
    wait_pane_output_contains(&mut conn, pane_id, &expected, initial).await;

    let _ = rpc_params(&mut conn, 4, "pane.kill", json!({ "id": pane_id })).await;
    shutdown_and_wait(conn, 5, &mut core).await;
}
