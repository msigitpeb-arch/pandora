#![allow(dead_code)]

pub mod orch_setup;

use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use pandora_proto::{connect, Connection, Message, Request, Response};
use serde_json::json;

static COUNTER: AtomicU64 = AtomicU64::new(1);

pub struct TestEnv {
    pub home: PathBuf,
    pub endpoint: String,
}

impl TestEnv {
    pub fn new(label: &str) -> Self {
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let home = std::env::temp_dir().join(format!("pandora-core-test-{label}-{pid}-{seq}"));
        let _ = std::fs::create_dir_all(&home);
        #[cfg(windows)]
        let endpoint = format!("pandora-test-{label}-{pid}-{seq}");
        // macOS TMPDIR is long enough to overflow sun_path (104 bytes).
        #[cfg(not(windows))]
        let endpoint = format!("/tmp/pandora-t-{pid}-{seq}.sock");
        Self { home, endpoint }
    }

    pub fn spawn_core(&self) -> Child {
        Command::new(env!("CARGO_BIN_EXE_pandora-core"))
            .env("PANDORA_HOME", &self.home)
            .env("PANDORA_SOCKET", &self.endpoint)
            .env("PANDORA_MODEL_SYNC", "off")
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

pub struct ChildGuard(Option<Child>);

impl ChildGuard {
    pub fn new(child: Child) -> Self {
        Self(Some(child))
    }

    pub fn wait_exit(&mut self, timeout: Duration) -> Option<i32> {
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

/// Generous because busy CI runners can take several seconds to start the core.
pub const CORE_START_TIMEOUT: Duration = Duration::from_secs(15);

pub async fn start_core(label: &str) -> (TestEnv, ChildGuard, Connection) {
    let env = TestEnv::new(label);
    let guard = ChildGuard::new(env.spawn_core());
    let conn = connect_retry(&env.endpoint, CORE_START_TIMEOUT).await;
    (env, guard, conn)
}

pub async fn connect_retry(endpoint: &str, timeout: Duration) -> Connection {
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

pub async fn connect_after_restart(endpoint: &str, timeout: Duration) -> Connection {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(conn) = try_ping_connect(endpoint).await {
            return conn;
        }
        assert!(Instant::now() < deadline, "restarted core did not respond");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

async fn try_ping_connect(endpoint: &str) -> Option<Connection> {
    let mut c = connect(endpoint).await.ok()?;
    c.send(&Message::Request(Request::new(900, "ping", json!({}))))
        .await
        .ok()?;
    match c.recv().await {
        Ok(Some(Message::Response(r))) if r.result == Some(json!({ "pong": true })) => Some(c),
        _ => None,
    }
}

pub async fn rpc(conn: &mut Connection, id: u64, method: &str) -> Response {
    rpc_params(conn, id, method, json!({})).await
}

pub async fn rpc_params(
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

pub async fn shutdown_and_wait(mut conn: Connection, id: u64, guard: &mut ChildGuard) {
    let shutdown = rpc(&mut conn, id, "shutdown").await;
    assert_eq!(shutdown.result, Some(json!({ "ok": true })));
    drop(conn);
    assert_eq!(guard.wait_exit(Duration::from_secs(5)), Some(0));
}

pub async fn restart_and_reconnect(
    mut conn: Connection,
    id: u64,
    guard: &mut ChildGuard,
    endpoint: &str,
) -> Connection {
    let restart = rpc(&mut conn, id, "restart").await;
    assert_eq!(restart.result, Some(json!({ "ok": true })));
    drop(conn);
    assert_eq!(guard.wait_exit(Duration::from_secs(5)), Some(0));
    connect_after_restart(endpoint, Duration::from_secs(10)).await
}

pub async fn wait_pane_output_contains(
    conn: &mut Connection,
    pane_id: u64,
    needle: &str,
    mut collected: Vec<u8>,
) {
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut exit_ev = None;
    while !String::from_utf8_lossy(&collected).contains(needle) {
        let rem = deadline
            .checked_duration_since(Instant::now())
            .unwrap_or_else(|| {
                panic!(
                    "timed out waiting for {needle} over IPC; exit={exit_ev:?}; collected={:?}",
                    String::from_utf8_lossy(&collected)
                )
            });
        read_pane_event(conn, pane_id, rem, &mut collected, &mut exit_ev, needle).await;
    }
}

async fn read_pane_event(
    conn: &mut Connection,
    pane_id: u64,
    timeout: Duration,
    collected: &mut Vec<u8>,
    exit_ev: &mut Option<serde_json::Value>,
    needle: &str,
) {
    match tokio::time::timeout(timeout, conn.recv()).await {
        Ok(Ok(Some(Message::Event(ev)))) if ev.topic == "pane_output" => {
            if ev.data["id"].as_u64() == Some(pane_id) {
                let b64 = ev.data["data"].as_str().unwrap();
                collected.extend_from_slice(&STANDARD.decode(b64).unwrap());
            }
        }
        Ok(Ok(Some(Message::Event(ev)))) if ev.topic == "pane_exited" => {
            *exit_ev = Some(ev.data);
        }
        Ok(Ok(Some(_))) => {}
        Err(_) => panic!(
            "elapsed waiting for {needle} over IPC; exit={exit_ev:?}; collected={:?}",
            String::from_utf8_lossy(collected)
        ),
        other => panic!("unexpected recv while waiting for pane_output: {other:?}"),
    }
}

pub fn shell_cmd() -> &'static str {
    if cfg!(windows) {
        "cmd.exe"
    } else {
        "sh"
    }
}
