use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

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
