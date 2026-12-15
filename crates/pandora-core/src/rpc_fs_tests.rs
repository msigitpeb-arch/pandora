use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use pandora_proto::{ErrorCode, Message, Request, Response};
use serde_json::json;
use tokio::sync::{broadcast, mpsc, watch};

use crate::agents::Registry;
use crate::events::topics;
use crate::fs_ops::guard::canonical_path;
use crate::project::git::git;
use crate::project::ProjectService;
use crate::pty::PtyManager;
use crate::rpc_router::dispatch;
use crate::server::CoreState;
use crate::store::Store;

static SEQ: AtomicU64 = AtomicU64::new(1);

struct Harness {
    base: PathBuf,
    repo: PathBuf,
    state: CoreState,
    rx: broadcast::Receiver<pandora_proto::Event>,
}

impl Harness {
    fn new() -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!("pandora-rpc-fs-{}-{id}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let repo = base.join("repo");
        let data = base.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&data).unwrap();
        git(&repo, &["init", "-b", "main"]).unwrap();
        git(&repo, &["config", "user.name", "Test"]).unwrap();
        git(&repo, &["config", "user.email", "test@example.com"]).unwrap();
        std::fs::write(repo.join("README.md"), "init\n").unwrap();
        git(&repo, &["add", "README.md"]).unwrap();
        git(&repo, &["commit", "-m", "init"]).unwrap();

        let (events, rx) = broadcast::channel(32);
        let (shutdown, _) = watch::channel(None);
        let store = Arc::new(Store::open_in_memory().unwrap());
        let pty = PtyManager::new(events.clone());
        let registry = Arc::new(Registry::builtin().unwrap());
        ProjectService::new(&store, &data)
            .add_project(&repo)
            .unwrap();
        let state = CoreState::new(events, shutdown, pty, store, registry, data);
        Self {
            base,
            repo: canonical_path(&repo).unwrap(),
            state,
            rx,
        }
    }

    async fn call(&self, id: u64, method: &str, params: serde_json::Value) -> Response {
        let (tx, mut rx) = mpsc::channel(2);
        let mut attached = HashMap::new();
        let req = Request::new(id, method, params);
        assert!(dispatch(&self.state, &tx, &req, &mut attached).await);
        match rx.recv().await.unwrap() {
            Message::Response(r) => r,
            _ => panic!("expected response"),
        }
    }
}

impl Drop for Harness {
    fn drop(&mut self) {
        self.state.fs_watch.stop_all();
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

#[tokio::test]
async fn rpc_fs_and_git_roundtrip_and_events() {
    let mut h = Harness::new();
    let wt = h.repo.to_string_lossy().into_owned();
    let file = h.repo.join("app.txt").to_string_lossy().into_owned();

    let r = h.call(1, "fs.watch", json!({ "rootPath": wt })).await;
    assert!(r.error.is_none(), "{:?}", r.error);
    tokio::time::sleep(Duration::from_millis(80)).await;

    let r = h
        .call(2, "fs.create_file", json!({ "filePath": file }))
        .await;
    assert!(r.error.is_none());

    let w = h
        .call(
            3,
            "fs.write_file",
            json!({ "filePath": file, "content": "hello\n" }),
        )
        .await;
    let mtime = w.result.unwrap()["mtimeMs"].as_u64().unwrap();

    let conflict = h
        .call(
            4,
            "fs.write_file",
            json!({
                "filePath": file,
                "content": "stale\n",
                "expectedMtimeMs": mtime.saturating_sub(1000)
            }),
        )
        .await;
    assert_eq!(conflict.error.unwrap().code, ErrorCode::InvalidMessage);

    let fs_ev = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let ev = h.rx.recv().await.unwrap();
            if ev.topic == topics::FS_CHANGED {
                let paths = ev.data["paths"].as_array().unwrap();
                if paths.iter().any(|p| p == "app.txt") {
                    break ev;
                }
            }
        }
    })
    .await
    .expect("fs_changed timeout");
    assert_eq!(fs_ev.data["rootPath"], wt);

    let st = h
        .call(
            5,
            "git.stage",
            json!({ "worktreePath": wt, "paths": ["app.txt"] }),
        )
        .await;
    assert!(st.error.is_none(), "{:?}", st.error);
    let cm = h
        .call(
            6,
            "git.commit",
            json!({ "worktreePath": wt, "message": "add app" }),
        )
        .await;
    assert!(cm.result.unwrap()["sha"].as_str().is_some());

    let mut saw_git_changed = false;
    while let Ok(ev) = h.rx.try_recv() {
        if ev.topic == topics::GIT_CHANGED && ev.data["worktreePath"] == wt {
            saw_git_changed = true;
        }
    }
    assert!(saw_git_changed);

    let r = h.call(7, "fs.unwatch", json!({ "rootPath": wt })).await;
    assert!(r.error.is_none());
}

async fn wait_fs_changed(
    rx: &mut broadcast::Receiver<pandora_proto::Event>,
    root_path: &str,
    expected_file: &str,
    msg: &str,
) -> pandora_proto::Event {
    tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let ev = rx.recv().await.unwrap();
            if ev.topic == topics::FS_CHANGED && ev.data["rootPath"] == root_path {
                let paths = ev.data["paths"].as_array().unwrap();
                if paths.iter().any(|p| p == expected_file) {
                    break ev;
                }
            }
        }
    })
    .await
    .expect(msg)
}

fn init_git_repo(dir: &Path) {
    std::fs::create_dir_all(dir).unwrap();
    git(dir, &["init", "-b", "main"]).unwrap();
    git(dir, &["config", "user.name", "Test"]).unwrap();
    git(dir, &["config", "user.email", "test@example.com"]).unwrap();
    std::fs::write(dir.join("README.md"), "parent\n").unwrap();
    git(dir, &["add", "README.md"]).unwrap();
    git(dir, &["commit", "-m", "init"]).unwrap();
}

#[tokio::test]
async fn rpc_fs_watch_on_orch_worktree_and_nested_project_emits_fs_changed() {
    let h = Harness::new();
    let extra_parent = h.base.join("parent-proj");
    let nested_data = extra_parent.join("live-home");
    init_git_repo(&extra_parent);
    std::fs::create_dir_all(&nested_data).unwrap();

    let (events, rx) = broadcast::channel(64);
    let (shutdown, _) = watch::channel(None);
    let store = Arc::new(Store::open_in_memory().unwrap());
    let svc = ProjectService::new(&store, &nested_data);
    svc.add_project(&extra_parent).unwrap();
    let proj = svc.add_project(&h.repo).unwrap();
    svc.create_orchestrator(proj.id, "claude", "probe41c", None)
        .unwrap();
    let pty = PtyManager::new(events.clone());
    let registry = Arc::new(Registry::builtin().unwrap());
    let state = CoreState::new(events, shutdown, pty, store, registry, nested_data);
    let mut h_nested = Harness {
        base: h.base.join("unused"),
        repo: canonical_path(&extra_parent).unwrap(),
        state,
        rx,
    };

    let projects = h_nested
        .call(1, "project.list", json!({}))
        .await
        .result
        .unwrap();
    let repo_id = projects
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "repo")
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    let orches = h_nested
        .call(2, "orch.list", json!({ "project_id": repo_id }))
        .await
        .result
        .unwrap();
    let wt_str = orches[0]["worktree_path"].as_str().unwrap().to_owned();

    assert!(h_nested
        .call(3, "fs.watch", json!({ "rootPath": h_nested.repo }))
        .await
        .error
        .is_none());
    assert!(h_nested
        .call(4, "fs.watch", json!({ "rootPath": wt_str }))
        .await
        .error
        .is_none());
    tokio::time::sleep(Duration::from_millis(120)).await;

    std::fs::write(PathBuf::from(&wt_str).join("hello.txt"), "hi\n").unwrap();
    let ev1 = wait_fs_changed(&mut h_nested.rx, &wt_str, "hello.txt", "external write").await;
    assert_eq!(ev1.data["rootPath"], wt_str);

    let rpc_file = PathBuf::from(&wt_str)
        .join("via-rpc.txt")
        .to_string_lossy()
        .into_owned();
    let w = h_nested
        .call(
            5,
            "fs.write_file",
            json!({ "filePath": rpc_file, "content": "rpc\n" }),
        )
        .await;
    assert!(w.error.is_none(), "{:?}", w.error);
    let ev2 = wait_fs_changed(&mut h_nested.rx, &wt_str, "via-rpc.txt", "fs.write_file").await;
    assert_eq!(ev2.data["rootPath"], wt_str);
}

#[tokio::test]
async fn rpc_fs_watch_recreated_orch_worktree_after_remove_still_emits_fs_changed() {
    let mut h = Harness::new();
    let proj = h.call(1, "project.list", json!({})).await.result.unwrap();
    let project_id = proj[0]["id"].as_i64().unwrap();

    let created1 = h
        .call(
            2,
            "orch.create",
            json!({ "project_id": project_id, "name": "probe41c", "start": false }),
        )
        .await
        .result
        .unwrap();
    let orch1_id = created1["id"].as_i64().unwrap();
    let wt1 = created1["worktree_path"].as_str().unwrap().to_owned();
    assert!(h
        .call(3, "fs.watch", json!({ "rootPath": wt1 }))
        .await
        .error
        .is_none());

    let rm = h
        .call(4, "orch.remove", json!({ "id": orch1_id, "force": true }))
        .await;
    assert!(rm.error.is_none(), "{:?}", rm.error);
    git(&h.repo, &["branch", "-D", "pandora/or1-probe41c"]).unwrap();
    let _ = h.call(5, "fs.unwatch", json!({ "rootPath": wt1 })).await;

    let created2 = h
        .call(
            6,
            "orch.create",
            json!({ "project_id": project_id, "name": "probe41c", "start": false }),
        )
        .await
        .result
        .unwrap();
    let wt2 = created2["worktree_path"].as_str().unwrap().to_owned();
    assert_eq!(wt1, wt2);
    assert!(h
        .call(7, "fs.watch", json!({ "rootPath": wt2 }))
        .await
        .error
        .is_none());
    tokio::time::sleep(Duration::from_millis(120)).await;

    std::fs::write(PathBuf::from(&wt2).join("hello.txt"), "after recreate\n").unwrap();
    let ev = wait_fs_changed(&mut h.rx, &wt2, "hello.txt", "worktree recreate").await;
    assert_eq!(ev.data["rootPath"], wt2);
}
