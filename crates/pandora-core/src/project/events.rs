use pandora_proto::{Event, Request, Response};
use serde_json::json;
use tokio::sync::broadcast;

use crate::events::topics;

pub fn emit_project_changed(events: &broadcast::Sender<Event>, project_id: i64, change: &str) {
    let _ = events.send(Event::new(
        topics::PROJECT_CHANGED,
        json!({
            "project_id": project_id,
            "change": change,
        }),
    ));
}

pub(crate) fn emit_for_rpc(events: &broadcast::Sender<Event>, req: &Request, resp: &Response) {
    if resp.error.is_some() {
        return;
    }
    match req.method.as_str() {
        "project.add" | "project.clone" | "project.create" => {
            if let Some(id) = resp
                .result
                .as_ref()
                .and_then(|v| v.get("id"))
                .and_then(|v| v.as_i64())
            {
                emit_project_changed(events, id, "added");
            }
        }
        "project.remove" => {
            if let Some(id) = req.params.get("id").and_then(|v| v.as_i64()) {
                emit_project_changed(events, id, "removed");
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;

    use pandora_proto::Message;
    use tokio::sync::{broadcast, mpsc};

    use super::*;
    use crate::project::git::git;
    use crate::rpc_project;
    use crate::store::Store;

    static SEQ: AtomicU64 = AtomicU64::new(1);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let id = SEQ.fetch_add(1, Ordering::Relaxed);
            let dir =
                std::env::temp_dir().join(format!("pandora-proj-ev-{}-{id}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn init_repo(root: &Path) -> (PathBuf, PathBuf) {
        let repo = root.join("repo");
        let data = root.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&data).unwrap();
        git(&repo, &["init", "-b", "main"]).unwrap();
        git(&repo, &["config", "user.name", "Test"]).unwrap();
        git(&repo, &["config", "user.email", "test@example.com"]).unwrap();
        std::fs::write(repo.join("README.md"), "init\n").unwrap();
        git(&repo, &["add", "README.md"]).unwrap();
        git(&repo, &["commit", "-m", "init"]).unwrap();
        (repo, data)
    }

    #[tokio::test]
    async fn subscriber_receives_project_changed_on_add_and_remove() {
        let tmp = TempDir::new();
        let (repo, data) = init_repo(&tmp.0);
        let store = Arc::new(Store::open_in_memory().unwrap());
        let (events_tx, _) = broadcast::channel(8);
        let mut rx = events_tx.subscribe();
        let (out_tx, mut out_rx) = mpsc::channel(4);

        let add_req = Request::new(1, "project.add", json!({ "path": repo }));
        assert_eq!(
            rpc_project::dispatch(&store, &data, &events_tx, &add_req, &out_tx).await,
            Some(true)
        );
        let project_id = match out_rx.recv().await.unwrap() {
            Message::Response(r) => r.result.unwrap()["id"].as_i64().unwrap(),
            _ => panic!("expected response"),
        };

        let ev = rx.recv().await.unwrap();
        assert_eq!(ev.topic, topics::PROJECT_CHANGED);
        assert_eq!(ev.data["project_id"], project_id);
        assert_eq!(ev.data["change"], "added");

        let rm_req = Request::new(2, "project.remove", json!({ "id": project_id }));
        assert_eq!(
            rpc_project::dispatch(&store, &data, &events_tx, &rm_req, &out_tx).await,
            Some(true)
        );
        let _ = out_rx.recv().await.unwrap();

        let ev = rx.recv().await.unwrap();
        assert_eq!(ev.topic, topics::PROJECT_CHANGED);
        assert_eq!(ev.data["project_id"], project_id);
        assert_eq!(ev.data["change"], "removed");
    }

    #[tokio::test]
    async fn subscriber_receives_orch_removed_on_orch_remove() {
        let tmp = TempDir::new();
        let (repo, data) = init_repo(&tmp.0);
        let store = Arc::new(Store::open_in_memory().unwrap());
        let (events_tx, _) = broadcast::channel(8);
        let mut rx = events_tx.subscribe();
        let (out_tx, mut out_rx) = mpsc::channel(4);

        let proj = crate::project::ProjectService::new(&store, &data)
            .add_project(&repo)
            .unwrap();
        let orch = crate::project::ProjectService::new(&store, &data)
            .create_orchestrator(proj.id, "claude", "To Remove", None)
            .unwrap();

        let rm_req = Request::new(1, "orch.remove", json!({ "id": orch.id }));
        assert_eq!(
            rpc_project::dispatch(&store, &data, &events_tx, &rm_req, &out_tx).await,
            Some(true)
        );
        let resp = match out_rx.recv().await.unwrap() {
            Message::Response(r) => r,
            _ => panic!("expected response"),
        };
        assert!(resp.error.is_none());

        let ev = rx.recv().await.unwrap();
        assert_eq!(ev.topic, topics::ORCH_REMOVED);
        assert_eq!(ev.data["orchestrator_id"], orch.id);
        assert_eq!(ev.data["project_id"], proj.id);
    }
}
