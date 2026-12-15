use std::collections::HashMap;
use std::path::PathBuf;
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
