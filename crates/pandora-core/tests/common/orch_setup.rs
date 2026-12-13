#![allow(dead_code)]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use pandora_core::agents::Registry;
use pandora_core::pty::PtyManager;
use pandora_core::server::{self, CoreState, Exit};
use pandora_core::store::Store;
use pandora_proto::{Event, Message, Request, Response};
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinHandle;
use tokio::time::Instant;

static SEQ: AtomicU64 = AtomicU64::new(1);

pub struct TempOrchEnv {
    pub root: PathBuf,
    pub repo: PathBuf,
    pub data_dir: PathBuf,
}

impl TempOrchEnv {
    pub fn new(label: &str) -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "pandora-orch-test-{label}-{}-{id}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let repo = root.join("repo");
        let data_dir = root.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&data_dir).unwrap();
        init_git_repo(&repo);
        write_fake_agent(&data_dir);
        Self {
            root,
            repo,
            data_dir,
        }
    }
}

impl Drop for TempOrchEnv {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn init_git_repo(repo: &Path) {
    let run = |args: &[&str]| {
        let out = Command::new("git")
            .current_dir(repo)
            .env("GIT_TERMINAL_PROMPT", "0")
            .args(args)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&out.stderr)
        );
    };
    run(&["init", "-b", "main"]);
    run(&["config", "user.name", "Test"]);
    run(&["config", "user.email", "test@example.com"]);
    std::fs::write(repo.join("README.md"), "init\n").unwrap();
    run(&["add", "README.md"]);
    run(&["commit", "-m", "initial"]);
}

fn write_fake_agent(data_dir: &Path) {
    let agents_dir = data_dir.join("agents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    let (binary, default_args) = write_fake_script(&agents_dir);
    write_agent_toml(&agents_dir, "fake", "Fake Agent", binary, &default_args);
    let (h_bin, h_args) = write_fake_handoff_script(&agents_dir);
    write_agent_toml(
        &agents_dir,
        "fake_handoff",
        "Fake Handoff Agent",
        h_bin,
        &h_args,
    );
}

fn write_agent_toml(
    agents_dir: &Path,
    id: &str,
    name: &str,
    binary: &str,
    default_args: &[String],
) {
    let args_toml = default_args
        .iter()
        .map(|a| format!("{:?}", a))
        .collect::<Vec<_>>()
        .join(", ");
    let toml = format!(
        "id = {id:?}\nname = {name:?}\nbinary = {binary:?}\nversion_pattern = \".*\"\ndefault_args = [{args_toml}]\n\n[status]\nidle = [\"^> ?$\"]\n"
    );
    std::fs::write(agents_dir.join(format!("{id}.toml")), toml).unwrap();
}

#[cfg(windows)]
fn write_fake_script(agents_dir: &Path) -> (&'static str, Vec<String>) {
    let script = agents_dir.join("fake.cmd");
    std::fs::write(
        &script,
        "@echo off\r\nsetlocal enabledelayedexpansion\r\necho fake ready\r\nif defined PANDORA_WORKER_ID echo WORKER_ID=%PANDORA_WORKER_ID%\r\n:loop\r\nset \"line=\"\r\nset /p \"line=> \"\r\nif defined line echo !line!\r\ngoto loop\r\n",
    )
    .unwrap();
    (
        "cmd",
        vec![
            "/d".into(),
            "/q".into(),
            "/k".into(),
            script.to_string_lossy().into_owned(),
        ],
    )
}

#[cfg(not(windows))]
fn write_fake_script(agents_dir: &Path) -> (&'static str, Vec<String>) {
    let script = agents_dir.join("fake.sh");
    std::fs::write(
        &script,
        "#!/bin/sh\necho 'fake ready'\n[ -n \"$PANDORA_WORKER_ID\" ] && echo \"WORKER_ID=$PANDORA_WORKER_ID\"\nwhile printf '> '; IFS= read -r line; do printf '%s\\n' \"$line\"; done\n",
    )
    .unwrap();
    ("sh", vec![script.to_string_lossy().into_owned()])
}

#[cfg(windows)]
fn write_fake_handoff_script(agents_dir: &Path) -> (&'static str, Vec<String>) {
    let script = agents_dir.join("fake_handoff.cmd");
    std::fs::write(
        &script,
        "@echo off\r\nsetlocal enabledelayedexpansion\r\necho fake_handoff ready\r\nif defined PANDORA_WORKER_ID echo WORKER_ID=%PANDORA_WORKER_ID%\r\n:loop\r\nset \"line=\"\r\nset /p \"line=> \"\r\nif defined line (\r\n  echo !line!\r\n  echo !line! | findstr /i \"handoff\" >nul 2>&1\r\n  if not errorlevel 1 (\r\n    if not exist \".pandora\" mkdir \".pandora\"\r\n    (\r\n      echo # Handoff\r\n      echo Tujuan: lanjutkan pekerjaan\r\n      echo Status: task berjalan\r\n    ) > \".pandora\\handoff.md\"\r\n  )\r\n)\r\ngoto loop\r\n",
    )
    .unwrap();
    (
        "cmd",
        vec![
            "/d".into(),
            "/q".into(),
            "/k".into(),
            script.to_string_lossy().into_owned(),
        ],
    )
}

#[cfg(not(windows))]
fn write_fake_handoff_script(agents_dir: &Path) -> (&'static str, Vec<String>) {
    let script = agents_dir.join("fake_handoff.sh");
    std::fs::write(
        &script,
        "#!/bin/sh\necho 'fake_handoff ready'\n[ -n \"$PANDORA_WORKER_ID\" ] && echo \"WORKER_ID=$PANDORA_WORKER_ID\"\nwhile printf '> '; IFS= read -r line; do\n  printf '%s\\n' \"$line\"\n  case \"$line\" in\n    *handoff*)\n      mkdir -p .pandora\n      printf '# Handoff\\nTujuan: lanjutkan pekerjaan\\nStatus: task berjalan\\n' > .pandora/handoff.md\n      ;;\n  esac\ndone\n",
    )
    .unwrap();
    ("sh", vec![script.to_string_lossy().into_owned()])
}

pub struct TestHarness {
    pub env: TempOrchEnv,
    pub state: Arc<CoreState>,
    pub events_tx: broadcast::Sender<Event>,
    out_tx: mpsc::Sender<Message>,
    out_rx: mpsc::Receiver<Message>,
    attached: HashMap<u64, JoinHandle<()>>,
    next_id: u64,
}

impl TestHarness {
    pub fn new(label: &str) -> Self {
        let env = TempOrchEnv::new(label);
        let (events_tx, _) = broadcast::channel(128);
        let (shutdown_tx, _) = watch::channel(None::<Exit>);
        let store = Arc::new(Store::open(&env.data_dir.join("pandora.db")).unwrap());
        let pty = PtyManager::with_store(events_tx.clone(), Arc::clone(&store)).unwrap();
        let registry = Arc::new(Registry::load(&env.data_dir).unwrap());
        let state = Arc::new(CoreState::new(
            events_tx.clone(),
            shutdown_tx,
            pty,
            store,
            registry,
            env.data_dir.clone(),
        ));
        let (out_tx, out_rx) = mpsc::channel(64);
        Self {
            env,
            state,
            events_tx,
            out_tx,
            out_rx,
            attached: HashMap::new(),
            next_id: 1,
        }
    }

    pub async fn call(&mut self, method: &str, params: Value) -> Response {
        let id = self.next_id;
        self.next_id += 1;
        let req = Request::new(id, method, params);
        let keep = server::dispatch(&self.state, &self.out_tx, &req, &mut self.attached).await;
        assert!(keep);
        match self.out_rx.recv().await.unwrap() {
            Message::Response(resp) => resp,
            other => panic!("expected response, got {other:?}"),
        }
    }

    pub async fn ok(&mut self, method: &str, params: Value) -> Value {
        let resp = self.call(method, params).await;
        assert!(resp.error.is_none(), "{method} failed: {:?}", resp.error);
        resp.result.unwrap()
    }

    pub async fn wait_screen_contains(&mut self, pane_id: u64, needle: &str, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        loop {
            let res = self.ok("pane.screen", json!({ "id": pane_id })).await;
            let lines = res["lines"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|v| v.as_str())
                .collect::<Vec<_>>()
                .join("\n");
            if lines.contains(needle) {
                return;
            }
            assert!(
                Instant::now() < deadline,
                "timed out waiting for {needle:?} on pane {pane_id}; screen:\n{lines}"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    pub async fn wait_idle(&mut self, pane_id: u64, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        loop {
            let res = self.ok("agent.status", json!({ "pane_id": pane_id })).await;
            if res["state"].as_str() == Some("idle") {
                return;
            }
            assert!(
                Instant::now() < deadline,
                "timed out waiting for idle on pane {pane_id}; status: {res}"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

pub async fn setup_orch(h: &mut TestHarness) -> (i64, u64) {
    let repo_path = h.env.repo.clone();
    let proj = h.ok("project.add", json!({ "path": repo_path })).await;
    let project_id = proj["id"].as_i64().unwrap();
    let orch = h
        .ok(
            "orch.create",
            json!({ "project_id": project_id, "agent": "fake", "title": "Main" }),
        )
        .await;
    let orch_id = orch["id"].as_i64().unwrap();
    let started = h
        .ok("orch.start", json!({ "orchestrator_id": orch_id }))
        .await;
    let orch_pane_id = started["pane_id"].as_u64().unwrap();
    h.wait_idle(orch_pane_id, Duration::from_secs(10)).await;
    (orch_id, orch_pane_id)
}

pub fn drain_events(rx: &mut broadcast::Receiver<Event>) -> Vec<Event> {
    let mut out = Vec::new();
    while let Ok(ev) = rx.try_recv() {
        out.push(ev);
    }
    out
}
