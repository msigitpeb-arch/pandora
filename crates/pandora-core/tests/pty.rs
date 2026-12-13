use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use pandora_core::pty::{PaneStatus, PtyManager, SpawnSpec};
use tokio::sync::broadcast;

fn test_cwd() -> PathBuf {
    std::env::temp_dir()
}

fn shell_cmd() -> &'static str {
    if cfg!(windows) {
        "cmd.exe"
    } else {
        "sh"
    }
}

fn echo_args(msg: &str) -> Vec<String> {
    if cfg!(windows) {
        vec!["/c".into(), "echo".into(), msg.into()]
    } else {
        vec!["-c".into(), format!("echo {msg}")]
    }
}

fn line_cmd(cmd: &str) -> String {
    if cfg!(windows) {
        format!("{cmd}\r\n")
    } else {
        format!("{cmd}\n")
    }
}

fn make_spec(
    command: &str,
    args: Vec<String>,
    env_overrides: BTreeMap<String, String>,
) -> SpawnSpec {
    SpawnSpec {
        command: command.into(),
        args,
        cwd: test_cwd(),
        cols: 80,
        rows: 24,
        env_overrides,
    }
}

async fn wait_for_output(mgr: &PtyManager, id: u64, needle: &str, timeout: Duration) -> Vec<u8> {
    let (mut buf, mut rx) = mgr.attach(id).unwrap();
    let deadline = Instant::now() + timeout;
    loop {
        if String::from_utf8_lossy(&buf).contains(needle) {
            return buf;
        }
        let Some(rem) = deadline.checked_duration_since(Instant::now()) else {
            panic!(
                "timed out waiting for {needle:?} in pane {id}; got: {:?}",
                String::from_utf8_lossy(&buf)
            );
        };
        match tokio::time::timeout(rem, rx.recv()).await {
            Ok(Ok(chunk)) => buf.extend_from_slice(&chunk),
            Ok(Err(broadcast::error::RecvError::Lagged(_))) => {
                (buf, rx) = mgr.attach(id).unwrap();
            }
            Ok(Err(broadcast::error::RecvError::Closed)) => {
                (buf, _) = mgr.attach(id).unwrap();
                if String::from_utf8_lossy(&buf).contains(needle) {
                    return buf;
                }
                panic!("pane {id} output channel closed before {needle:?}");
            }
            Err(_) => {}
        }
    }
}

async fn wait_for_exit(mgr: &PtyManager, id: u64, timeout: Duration) -> Option<i32> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(info) = mgr.list().unwrap().into_iter().find(|p| p.id == id) {
            if let PaneStatus::Exited { code } = info.status {
                return code;
            }
        }
        assert!(Instant::now() < deadline, "pane {id} did not exit in time");
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

#[tokio::test]
async fn spawn_echo_outputs_hello_and_exits() {
    let (events_tx, _) = broadcast::channel(32);
    let mgr = PtyManager::new(events_tx);
    let id = mgr
        .spawn(make_spec(shell_cmd(), echo_args("hello"), BTreeMap::new()))
        .unwrap();

    let out = wait_for_output(&mgr, id, "hello", Duration::from_secs(10)).await;
    assert!(String::from_utf8_lossy(&out).contains("hello"));
    wait_for_exit(&mgr, id, Duration::from_secs(10)).await;
}

#[tokio::test]
async fn spawn_interactive_shell_and_write() {
    let (events_tx, _) = broadcast::channel(32);
    let mgr = PtyManager::new(events_tx);
    let id = mgr
        .spawn(make_spec(shell_cmd(), vec![], BTreeMap::new()))
        .unwrap();

    mgr.write(id, line_cmd("echo pandora-xyz").as_bytes())
        .unwrap();
    let out = wait_for_output(&mgr, id, "pandora-xyz", Duration::from_secs(10)).await;
    assert!(String::from_utf8_lossy(&out).contains("pandora-xyz"));

    mgr.kill(id).unwrap();
}

#[tokio::test]
async fn resize_updates_list_dimensions() {
    let (events_tx, _) = broadcast::channel(32);
    let mgr = PtyManager::new(events_tx);
    let id = mgr
        .spawn(make_spec(shell_cmd(), vec![], BTreeMap::new()))
        .unwrap();

    mgr.write(id, line_cmd("echo ready").as_bytes()).unwrap();
    wait_for_output(&mgr, id, "ready", Duration::from_secs(10)).await;
    mgr.resize(id, 100, 30).unwrap();
    let panes = mgr.list().unwrap();
    let pane = panes.into_iter().find(|p| p.id == id).unwrap();
    assert_eq!((pane.cols, pane.rows), (100, 30));

    let _ = mgr.kill(id);
}

#[tokio::test]
async fn kill_transitions_pane_to_exited() {
    let (events_tx, _) = broadcast::channel(32);
    let mgr = PtyManager::new(events_tx);
    let id = mgr
        .spawn(make_spec(shell_cmd(), vec![], BTreeMap::new()))
        .unwrap();

    mgr.kill(id).unwrap();
    wait_for_exit(&mgr, id, Duration::from_secs(5)).await;
}

#[tokio::test]
async fn attach_after_output_returns_scrollback() {
    let (events_tx, _) = broadcast::channel(32);
    let mgr = PtyManager::new(events_tx);
    let id = mgr
        .spawn(make_spec(shell_cmd(), echo_args("hello"), BTreeMap::new()))
        .unwrap();

    wait_for_exit(&mgr, id, Duration::from_secs(10)).await;
    wait_for_output(&mgr, id, "hello", Duration::from_secs(5)).await;
    let (scrollback, _) = mgr.attach(id).unwrap();
    assert!(String::from_utf8_lossy(&scrollback).contains("hello"));
}

#[tokio::test]
async fn spawn_applies_env_overrides() {
    let (events_tx, _) = broadcast::channel(32);
    let mgr = PtyManager::new(events_tx);
    let env = BTreeMap::from([("PANDORA_PANE_TEST".into(), "ok".into())]);
    let id = mgr.spawn(make_spec(shell_cmd(), vec![], env)).unwrap();

    let cmd = if cfg!(windows) {
        "echo %PANDORA_PANE_TEST%"
    } else {
        "echo $PANDORA_PANE_TEST"
    };
    mgr.write(id, line_cmd(cmd).as_bytes()).unwrap();
    let out = wait_for_output(&mgr, id, "ok", Duration::from_secs(10)).await;
    assert!(String::from_utf8_lossy(&out).contains("ok"));

    let _ = mgr.kill(id);
}

#[tokio::test]
async fn ten_concurrent_panes_isolated_output() {
    let (events_tx, _) = broadcast::channel(64);
    let mgr = PtyManager::new(events_tx);
    let mut ids = Vec::with_capacity(10);

    for i in 0..10 {
        let id = mgr
            .spawn(make_spec(shell_cmd(), vec![], BTreeMap::new()))
            .unwrap();
        let marker = format!("pane-marker-{i}");
        mgr.write(id, line_cmd(&format!("echo {marker}")).as_bytes())
            .unwrap();
        ids.push((id, marker));
    }

    for (id, marker) in ids {
        let out = wait_for_output(&mgr, id, &marker, Duration::from_secs(10)).await;
        assert!(String::from_utf8_lossy(&out).contains(&marker));
        let _ = mgr.kill(id);
    }
}
