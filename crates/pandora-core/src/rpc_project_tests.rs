use super::*;
use crate::project::git::git;
use std::sync::atomic::{AtomicU64, Ordering};

static SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("pandora-rpc-proj-{}-{id}", std::process::id()));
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
    git(&repo, &["branch", "fitur-a"]).unwrap();
    (repo, data)
}

async fn call(store: &Arc<Store>, data_dir: &Path, req: Request) -> Response {
    let (tx, mut rx) = mpsc::channel(1);
    let (events, _) = broadcast::channel(4);
    let handled = dispatch(store, data_dir, &events, &req, &tx).await;
    assert_eq!(handled, Some(true));
    match rx.recv().await.unwrap() {
        Message::Response(r) => r,
        _ => panic!("expected response"),
    }
}

#[tokio::test]
async fn project_branches_returns_branches_and_current() {
    let tmp = TempDir::new();
    let (repo, data) = init_repo(&tmp.0);
    let store = Arc::new(Store::open_in_memory().unwrap());
    let project = ProjectService::new(&store, &data)
        .add_project(&repo)
        .unwrap();

    let resp = call(
        &store,
        &data,
        Request::new(1, "project.branches", json!({ "project_id": project.id })),
    )
    .await;
    let val = resp.result.expect("expected ok response");
    assert_eq!(val["current"], "main");
    let branches: Vec<String> = serde_json::from_value(val["branches"].clone()).unwrap();
    assert!(branches.contains(&"main".to_owned()));
    assert!(branches.contains(&"fitur-a".to_owned()));
}

#[tokio::test]
async fn project_branches_unknown_id_returns_invalid_error() {
    let tmp = TempDir::new();
    let data = tmp.0.join("data");
    std::fs::create_dir_all(&data).unwrap();
    let store = Arc::new(Store::open_in_memory().unwrap());

    let resp = call(
        &store,
        &data,
        Request::new(2, "project.branches", json!({ "project_id": 999 })),
    )
    .await;
    let err = resp.error.expect("expected error response");
    assert_eq!(err.code, ErrorCode::InvalidMessage);
}
