use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use pandora_proto::{ErrorCode, Message, Request, Response};
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinHandle;

use crate::agents::Registry;
use crate::pty::PtyManager;
use crate::rpc_router::dispatch;
use crate::server::CoreState;
use crate::store::Store;

static NEXT_ID: AtomicU64 = AtomicU64::new(0);

struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn unique_temp_dir(prefix: &str) -> TempDirGuard {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let seq = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!("{prefix}-{}-{nanos}-{seq}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    TempDirGuard(dir)
}

fn run_git(repo: &Path, args: &[&str]) {
    let ok = std::process::Command::new("git")
        .args(args)
        .current_dir(repo)
        .status()
        .unwrap()
        .success();
    assert!(ok, "git {args:?} failed");
}

fn init_git_repo(repo: &Path) {
    std::fs::create_dir_all(repo).unwrap();
    run_git(repo, &["init", "-b", "main"]);
    run_git(repo, &["config", "user.name", "Test"]);
    run_git(repo, &["config", "user.email", "test@example.com"]);
    std::fs::write(repo.join("README.md"), "init\n").unwrap();
    run_git(repo, &["add", "."]);
    run_git(repo, &["commit", "-m", "init"]);
}

struct TestHarness {
    state: CoreState,
    tx: mpsc::Sender<Message>,
    rx: mpsc::Receiver<Message>,
    attached: HashMap<u64, JoinHandle<()>>,
    next_req_id: u64,
}

impl TestHarness {
    fn new(data_dir: PathBuf) -> Self {
        let (events, _) = broadcast::channel(8);
        let (shutdown, _) = watch::channel(None);
        let pty = PtyManager::new(events.clone());
        let store = Arc::new(Store::open_in_memory().unwrap());
        let registry = Arc::new(Registry::builtin().unwrap());
        let (tx, rx) = mpsc::channel(8);
        Self {
            state: CoreState::new(events, shutdown, pty, store, registry, data_dir),
            tx,
            rx,
            attached: HashMap::new(),
            next_req_id: 1,
        }
    }

    async fn call(&mut self, method: &str, params: Value) -> Response {
        let id = self.next_req_id;
        self.next_req_id += 1;
        let req = Request::new(id, method, params);
        assert!(dispatch(&self.state, &self.tx, &req, &mut self.attached).await);
        let Some(Message::Response(resp)) = self.rx.recv().await else {
            panic!("expected response for {method}");
        };
        resp
    }
}

async fn assert_structured_ack_default_on_and_opt_out(agent: &str, name: &str) {
    let base = unique_temp_dir(&format!("pandora-sess-{agent}-ack"));
    let mut h = TestHarness::new(base.0.join("data"));
    let repo = base.0.join("repo");
    init_git_repo(&repo);
    let project_id = h
        .call("project.add", json!({ "path": repo }))
        .await
        .result
        .unwrap()["id"]
        .as_i64()
        .unwrap();

    let default_ok = h
        .call(
            "orch.create",
            json!({ "project_id": project_id, "agent": agent, "title": format!("{agent}-default"), "open_in": "chat", "start": true }),
        )
        .await
        .result
        .unwrap();
    assert_eq!(default_ok["open_in"], "chat");
    assert!(default_ok["pane_id"].is_null());

    h.state
        .store
        .set_setting(&format!("agent.structured_ack.{agent}"), &json!(false))
        .unwrap();
    let turned_off = h
        .call(
            "orch.create",
            json!({ "project_id": project_id, "agent": agent, "title": format!("{agent}-off"), "open_in": "chat" }),
        )
        .await;
    let err = turned_off.error.unwrap();
    assert_eq!(err.code, ErrorCode::InvalidMessage);
    assert_eq!(
        err.message,
        format!("Chat for {name} is turned off. Turn it on in Settings > Chat UI.")
    );

    h.state
        .store
        .set_setting(&format!("agent.structured_ack.{agent}"), &json!(true))
        .unwrap();
    let ok = h
        .call(
            "orch.create",
            json!({ "project_id": project_id, "agent": agent, "title": format!("{agent}-ack"), "open_in": "chat", "start": true }),
        )
        .await
        .result
        .unwrap();
    assert_eq!(ok["open_in"], "chat");
    assert!(ok["pane_id"].is_null());
}

#[tokio::test]
async fn orch_create_claude_allows_chat_by_default_and_respects_false() {
    assert_structured_ack_default_on_and_opt_out("claude", "Claude Code").await;
}

#[tokio::test]
async fn orch_create_codex_allows_chat_by_default_and_respects_false() {
    assert_structured_ack_default_on_and_opt_out("codex", "Codex").await;
}

#[tokio::test]
async fn orch_create_open_in_chat_validation_and_no_pty() {
    let base = unique_temp_dir("pandora-sess-orch");
    let mut h = TestHarness::new(base.0.join("data"));

    let bad = h
        .call(
            "orch.create",
            json!({ "project_id": 1, "agent": "gemini", "title": "t", "open_in": "chat" }),
        )
        .await;
    assert_eq!(bad.error.unwrap().code, ErrorCode::InvalidMessage);

    let repo = base.0.join("repo");
    init_git_repo(&repo);
    let project_id = h
        .call("project.add", json!({ "path": repo }))
        .await
        .result
        .unwrap()["id"]
        .as_i64()
        .unwrap();

    let created = h
        .call(
            "orch.create",
            json!({ "project_id": project_id, "agent": "agy", "title": "chat-orch", "open_in": "chat", "start": true }),
        )
        .await
        .result
        .unwrap();
    assert_eq!(created["open_in"], "chat");
    assert!(created["pane_id"].is_null());
    assert!(h.state.pty.list().unwrap().is_empty());

    let orch_id = created["id"].as_i64().unwrap();
    let started = h
        .call("orch.start", json!({ "orchestrator_id": orch_id }))
        .await
        .result
        .unwrap();
    assert!(started["pane_id"].is_null());
    assert!(h.state.pty.list().unwrap().is_empty());
}
