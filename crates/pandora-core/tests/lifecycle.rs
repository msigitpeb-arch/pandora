use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use pandora_core::watch;
use pandora_proto::{connect, Connection, Message, Request, Response};
use serde_json::json;
use tokio::sync::{broadcast, watch as tokio_watch};

static COUNTER: AtomicU64 = AtomicU64::new(1);

struct TestEnv {
    home: PathBuf,
    endpoint: String,
}

impl TestEnv {
    fn new(label: &str) -> Self {
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let home = std::env::temp_dir().join(format!("pandora-core-test-{label}-{pid}-{seq}"));
        let _ = std::fs::create_dir_all(&home);
        #[cfg(windows)]
        let endpoint = format!("pandora-test-{label}-{pid}-{seq}");
        #[cfg(not(windows))]
        let endpoint = home.join("core.sock").to_string_lossy().into_owned();
        Self { home, endpoint }
    }

    fn spawn_core(&self) -> Child {
        Command::new(env!("CARGO_BIN_EXE_pandora-core"))
            .env("PANDORA_HOME", &self.home)
            .env("PANDORA_SOCKET", &self.endpoint)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap()
    }
}

impl Drop for TestEnv {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.home);
    }
}

struct ChildGuard(Option<Child>);

impl ChildGuard {
    fn new(child: Child) -> Self {
        Self(Some(child))
    }

    fn wait_exit(&mut self, timeout: Duration) -> Option<i32> {
        let child = self.0.as_mut()?;
        let deadline = Instant::now() + timeout;
        loop {
            if let Some(status) = child.try_wait().unwrap() {
                return status.code();
            }
            if Instant::now() >= deadline {
                return None;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

impl Drop for ChildGuard {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            if child.try_wait().ok().flatten().is_none() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

async fn connect_retry(endpoint: &str, timeout: Duration) -> Connection {
    let deadline = Instant::now() + timeout;
    loop {
        match connect(endpoint).await {
            Ok(conn) => return conn,
            Err(_) if Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            Err(err) => panic!("failed to connect to {endpoint}: {err}"),
        }
    }
}

async fn rpc(conn: &mut Connection, id: u64, method: &str) -> Response {
    conn.send(&Message::Request(Request::new(id, method, json!({}))))
        .await
        .unwrap();
    loop {
        match conn.recv().await.unwrap() {
            Some(Message::Response(resp)) if resp.id == id => return resp,
            Some(Message::Event(_)) => continue,
            other => panic!("unexpected message: {other:?}"),
        }
    }
}

#[tokio::test]
async fn single_instance_ping_and_shutdown() {
    let env = TestEnv::new("shutdown");
    let mut first = ChildGuard::new(env.spawn_core());

    let mut conn = connect_retry(&env.endpoint, Duration::from_secs(5)).await;
    let ping = rpc(&mut conn, 1, "ping").await;
    assert_eq!(ping.result, Some(json!({ "pong": true })));

    let mut second = ChildGuard::new(env.spawn_core());
    let second_code = second.wait_exit(Duration::from_secs(5));
    assert_eq!(second_code, Some(3));

    let shutdown = rpc(&mut conn, 2, "shutdown").await;
    assert_eq!(shutdown.result, Some(json!({ "ok": true })));
    drop(conn);

    let first_code = first.wait_exit(Duration::from_secs(5));
    assert_eq!(first_code, Some(0));
}

#[tokio::test]
async fn restart_changes_pid_and_keeps_serving() {
    let env = TestEnv::new("restart");
    let mut first = ChildGuard::new(env.spawn_core());

    let mut conn = connect_retry(&env.endpoint, Duration::from_secs(5)).await;
    let status1 = rpc(&mut conn, 1, "status").await.result.unwrap();
    let pid1 = status1["pid"].as_u64().unwrap();

    let restart = rpc(&mut conn, 2, "restart").await;
    assert_eq!(restart.result, Some(json!({ "ok": true })));
    drop(conn);

    let first_code = first.wait_exit(Duration::from_secs(5));
    assert_eq!(first_code, Some(0));

    let deadline = Instant::now() + Duration::from_secs(10);
    let mut conn2 = loop {
        if let Ok(mut c) = connect(&env.endpoint).await {
            if c.send(&Message::Request(Request::new(3, "ping", json!({}))))
                .await
                .is_ok()
            {
                if let Ok(Some(Message::Response(r))) = c.recv().await {
                    if r.result == Some(json!({ "pong": true })) {
                        break c;
                    }
                }
            }
        }
        assert!(Instant::now() < deadline, "restarted core did not respond");
        tokio::time::sleep(Duration::from_millis(100)).await;
    };

    let status2 = rpc(&mut conn2, 4, "status").await.result.unwrap();
    let pid2 = status2["pid"].as_u64().unwrap();
    assert_ne!(pid1, pid2);

    let shutdown = rpc(&mut conn2, 5, "shutdown").await;
    assert_eq!(shutdown.result, Some(json!({ "ok": true })));
}

#[tokio::test]
async fn env_watcher_emits_changed_keys_only() {
    let initial = BTreeMap::from([("KEEP".into(), "1".into()), ("VAR_A".into(), "old".into())]);
    let (events_tx, mut events_rx) = broadcast::channel(8);
    let (shutdown_tx, shutdown_rx) = tokio_watch::channel(None);

    let handle = tokio::spawn(watch::run_with_provider(
        initial,
        Duration::from_millis(30),
        events_tx,
        shutdown_rx,
        || {
            Ok(BTreeMap::from([
                ("KEEP".into(), "1".into()),
                ("VAR_A".into(), "new".into()),
                ("VAR_B".into(), "added".into()),
            ]))
        },
    ));

    let ev = tokio::time::timeout(Duration::from_secs(2), events_rx.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(ev.topic, "env_changed");
    assert_eq!(ev.data, json!({ "keys": ["VAR_A", "VAR_B"] }));

    let _ = shutdown_tx.send(Some(pandora_core::Exit::Shutdown));
    let _ = handle.await;
}

async fn rpc_params(
    conn: &mut Connection,
    id: u64,
    method: &str,
    params: serde_json::Value,
) -> Response {
    conn.send(&Message::Request(Request::new(id, method, params)))
        .await
        .unwrap();
    loop {
        match conn.recv().await.unwrap() {
            Some(Message::Response(resp)) if resp.id == id => return resp,
            Some(Message::Event(_)) => continue,
            other => panic!("unexpected message: {other:?}"),
        }
    }
}

#[tokio::test]
async fn pane_ipc_spawn_attach_list_and_unknown_id() {
    let env = TestEnv::new("pane-ipc");
    let mut core = ChildGuard::new(env.spawn_core());
    let mut conn = connect_retry(&env.endpoint, Duration::from_secs(5)).await;

    let (cmd, args) = if cfg!(windows) {
        ("cmd.exe", vec!["/c", "echo", "hello"])
    } else {
        ("sh", vec!["-c", "echo hello"])
    };
    let spawn = rpc_params(
        &mut conn,
        1,
        "pane.spawn",
        json!({ "command": cmd, "args": args }),
    )
    .await;
    let pane_id = spawn.result.unwrap()["id"].as_u64().unwrap();

    let list = rpc_params(&mut conn, 2, "pane.list", json!({})).await;
    let panes = list.result.unwrap();
    assert!(panes
        .as_array()
        .unwrap()
        .iter()
        .any(|p| p["id"].as_u64() == Some(pane_id)));

    let attach = rpc_params(&mut conn, 3, "pane.attach", json!({ "id": pane_id })).await;
    let scrollback_b64 = attach.result.unwrap()["scrollback"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut collected = STANDARD.decode(scrollback_b64).unwrap();

    let deadline = Instant::now() + Duration::from_secs(10);
    let mut exit_ev = None;
    while !String::from_utf8_lossy(&collected).contains("hello") {
        let Some(rem) = deadline.checked_duration_since(Instant::now()) else {
            panic!(
                "timed out waiting for hello over IPC; exit={exit_ev:?}; collected={:?}",
                String::from_utf8_lossy(&collected)
            );
        };
        match tokio::time::timeout(rem, conn.recv()).await {
            Ok(Ok(Some(Message::Event(ev)))) if ev.topic == "pane_output" => {
                if ev.data["id"].as_u64() == Some(pane_id) {
                    let b64 = ev.data["data"].as_str().unwrap();
                    collected.extend_from_slice(&STANDARD.decode(b64).unwrap());
                }
            }
            Ok(Ok(Some(Message::Event(ev)))) if ev.topic == "pane_exited" => {
                exit_ev = Some(ev.data);
            }
            Ok(Ok(Some(_))) => continue,
            Err(_) => {
                panic!(
                    "elapsed waiting for hello over IPC; exit={exit_ev:?}; collected={:?}",
                    String::from_utf8_lossy(&collected)
                );
            }
            other => panic!("unexpected recv while waiting for pane_output: {other:?}"),
        }
    }

    let missing = rpc_params(&mut conn, 4, "pane.kill", json!({ "id": 999_999 })).await;
    assert!(missing.error.is_some());

    let shutdown = rpc(&mut conn, 5, "shutdown").await;
    assert_eq!(shutdown.result, Some(json!({ "ok": true })));
    drop(conn);
    assert_eq!(core.wait_exit(Duration::from_secs(5)), Some(0));
}

async fn connect_after_restart(endpoint: &str, timeout: Duration) -> Connection {
    let deadline = Instant::now() + timeout;
    loop {
        if let Ok(mut c) = connect(endpoint).await {
            if c.send(&Message::Request(Request::new(900, "ping", json!({}))))
                .await
                .is_ok()
            {
                if let Ok(Some(Message::Response(r))) = c.recv().await {
                    if r.result == Some(json!({ "pong": true })) {
                        return c;
                    }
                }
            }
        }
        assert!(Instant::now() < deadline, "restarted core did not respond");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

#[tokio::test]
async fn restart_persists_layout_and_exited_panes() {
    let env = TestEnv::new("persist");
    let mut first = ChildGuard::new(env.spawn_core());
    let mut conn = connect_retry(&env.endpoint, Duration::from_secs(5)).await;

    let shell = if cfg!(windows) { "cmd.exe" } else { "sh" };
    let spawn1 = rpc_params(
        &mut conn,
        1,
        "pane.spawn",
        json!({ "command": shell, "args": [] }),
    )
    .await;
    let old_id = spawn1.result.unwrap()["id"].as_u64().unwrap();

    let layout_data = json!({ "panes": [old_id] });
    let set_layout = rpc_params(
        &mut conn,
        2,
        "layout.set",
        json!({ "name": "main", "data": layout_data }),
    )
    .await;
    assert_eq!(set_layout.result, Some(json!({ "ok": true })));

    let set_setting = rpc_params(
        &mut conn,
        3,
        "setting.set",
        json!({ "key": "theme", "value": "dark" }),
    )
    .await;
    assert_eq!(set_setting.result, Some(json!({ "ok": true })));

    let restart = rpc(&mut conn, 4, "restart").await;
    assert_eq!(restart.result, Some(json!({ "ok": true })));
    drop(conn);
    assert_eq!(first.wait_exit(Duration::from_secs(5)), Some(0));

    let mut conn2 = connect_after_restart(&env.endpoint, Duration::from_secs(10)).await;

    let get_layout = rpc_params(&mut conn2, 5, "layout.get", json!({ "name": "main" })).await;
    assert_eq!(get_layout.result, Some(json!({ "data": layout_data })));

    let get_setting = rpc_params(&mut conn2, 6, "setting.get", json!({ "key": "theme" })).await;
    assert_eq!(get_setting.result, Some(json!({ "value": "dark" })));

    let list = rpc(&mut conn2, 7, "pane.list").await.result.unwrap();
    let panes = list.as_array().unwrap();
    let old_pane = panes
        .iter()
        .find(|p| p["id"].as_u64() == Some(old_id))
        .expect("old pane missing after restart");
    assert!(old_pane["status"].get("exited").is_some());

    let spawn2 = rpc_params(
        &mut conn2,
        8,
        "pane.spawn",
        json!({ "command": shell, "args": [] }),
    )
    .await;
    let new_id = spawn2.result.unwrap()["id"].as_u64().unwrap();
    assert!(new_id > old_id);

    let shutdown = rpc(&mut conn2, 9, "shutdown").await;
    assert_eq!(shutdown.result, Some(json!({ "ok": true })));
}
