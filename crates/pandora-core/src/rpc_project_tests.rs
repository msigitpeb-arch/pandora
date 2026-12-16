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

#[tokio::test]
async fn project_avatar_returns_null_for_unknown_or_non_github_and_reads_cache() {
    use crate::project::avatar::{encode_data_url, write_cached_avatar, AvatarFormat};

    let tmp = TempDir::new();
    let (repo, data) = init_repo(&tmp.0);
    let store = Arc::new(Store::open_in_memory().unwrap());
    let project = ProjectService::new(&store, &data)
        .add_project(&repo)
        .unwrap();

    let missing_resp = call(
        &store,
        &data,
        Request::new(20, "project.avatar", json!({ "project_id": 999 })),
    )
    .await;
    assert_eq!(missing_resp.result.unwrap()["data_url"], Value::Null);

    git(
        &repo,
        &[
            "remote",
            "add",
            "origin",
            "https://gitlab.com/octocat/repo.git",
        ],
    )
    .unwrap();
    let non_gh_resp = call(
        &store,
        &data,
        Request::new(21, "project.avatar", json!({ "project_id": project.id })),
    )
    .await;
    assert_eq!(non_gh_resp.result.unwrap()["data_url"], Value::Null);

    git(
        &repo,
        &[
            "remote",
            "set-url",
            "origin",
            "git@github.com:octocat/Hello-World.git",
        ],
    )
    .unwrap();
    let png_bytes = [0x89, b'P', b'N', b'G', 1, 2, 3];
    write_cached_avatar(&data, "octocat", AvatarFormat::Png, &png_bytes).unwrap();

    let cached_resp = call(
        &store,
        &data,
        Request::new(22, "project.avatar", json!({ "project_id": project.id })),
    )
    .await;
    assert_eq!(
        cached_resp.result.unwrap()["data_url"],
        encode_data_url(AvatarFormat::Png, &png_bytes).unwrap()
    );
}

#[tokio::test]
async fn orch_remove_cleans_up_half_deleted_worktree_inside_data_dir() {
    let tmp = TempDir::new();
    let (repo, data) = init_repo(&tmp.0);
    let store = Arc::new(Store::open_in_memory().unwrap());
    let svc = ProjectService::new(&store, &data);
    let project = svc.add_project(&repo).unwrap();
    let orch = svc
        .create_orchestrator(project.id, "claude", "Half Deleted", None)
        .unwrap();
    let wt_path = PathBuf::from(orch.worktree_path.as_deref().unwrap());
    std::fs::remove_file(wt_path.join(".git")).unwrap();
    std::fs::write(wt_path.join("leftover.txt"), "lock").unwrap();

    let resp = call(
        &store,
        &data,
        Request::new(3, "orch.remove", json!({ "id": orch.id, "force": false })),
    )
    .await;
    assert!(resp.error.is_none(), "unexpected error: {:?}", resp.error);
    assert!(!wt_path.exists());
    assert!(store.get_orchestrator(orch.id).unwrap().is_none());
}

#[tokio::test]
async fn orch_remove_never_deletes_path_outside_worktrees_dir() {
    use crate::store::orchestrator::NewOrchestrator;

    let tmp = TempDir::new();
    let (repo, data) = init_repo(&tmp.0);
    std::fs::create_dir_all(data.join("worktrees")).unwrap();
    let outside = tmp.0.join("outside-user-dir");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("keep.txt"), "important").unwrap();
    let in_data_other = data.join("notes");
    std::fs::create_dir_all(&in_data_other).unwrap();
    std::fs::write(in_data_other.join("keep.txt"), "important").unwrap();
    let traversal = data.join("worktrees").join("..").join("notes");

    let store = Arc::new(Store::open_in_memory().unwrap());
    let project = ProjectService::new(&store, &data)
        .add_project(&repo)
        .unwrap();

    for (idx, bad_path) in [&outside, &in_data_other, &traversal]
        .into_iter()
        .enumerate()
    {
        let bad_str = bad_path.to_string_lossy().into_owned();
        let orch = store
            .insert_orchestrator(NewOrchestrator {
                project_id: project.id,
                number: (idx + 1) as i64,
                slug: Some("outside"),
                agent: "claude",
                worktree_path: Some(&bad_str),
                branch: None,
            })
            .unwrap();
        let resp = call(
            &store,
            &data,
            Request::new(
                10 + idx as u64,
                "orch.remove",
                json!({ "id": orch.id, "force": true }),
            ),
        )
        .await;
        assert!(resp.error.is_some());
        assert!(bad_path.exists());
        assert!(bad_path.join("keep.txt").exists());
    }
}

#[tokio::test]
async fn folder_project_add_list_and_git_only_rpcs() {
    let tmp = TempDir::new();
    let folder = tmp.0.join("plain-folder");
    let data = tmp.0.join("data");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::create_dir_all(&data).unwrap();
    let store = Arc::new(Store::open_in_memory().unwrap());

    let no_kind_resp = call(
        &store,
        &data,
        Request::new(30, "project.add", json!({ "path": folder })),
    )
    .await;
    let err = no_kind_resp.error.expect("expected git error");
    assert_eq!(err.code, ErrorCode::InvalidMessage);
    assert!(
        err.message.contains("Not a valid git repository"),
        "unexpected message: {}",
        err.message
    );

    let bad_kind_resp = call(
        &store,
        &data,
        Request::new(
            31,
            "project.add",
            json!({ "path": folder, "kind": "mercurial" }),
        ),
    )
    .await;
    assert_eq!(bad_kind_resp.error.unwrap().code, ErrorCode::InvalidMessage);

    let add_resp = call(
        &store,
        &data,
        Request::new(
            32,
            "project.add",
            json!({ "path": folder, "kind": "folder" }),
        ),
    )
    .await;
    let added = add_resp.result.expect("expected ok add");
    assert_eq!(added["kind"], "folder");
    let project_id = added["id"].as_i64().unwrap();

    let list_resp = call(&store, &data, Request::new(33, "project.list", json!({}))).await;
    let items = list_resp.result.unwrap();
    let arr = items.as_array().unwrap();
    assert_eq!(arr.len(), 1);
    assert_eq!(arr[0]["kind"], "folder");
    assert_eq!(arr[0]["branch"], "");
    assert_eq!(arr[0]["dirty"], false);
    assert_eq!(arr[0]["origin_url"], Value::Null);

    let branches_resp = call(
        &store,
        &data,
        Request::new(34, "project.branches", json!({ "project_id": project_id })),
    )
    .await;
    let branches_err = branches_resp.error.expect("expected invalid error");
    assert_eq!(branches_err.code, ErrorCode::InvalidMessage);
    assert!(branches_err
        .message
        .contains("project is a folder, not a git repository"));

    let orch_resp = call(
        &store,
        &data,
        Request::new(
            35,
            "orch.create",
            json!({ "project_id": project_id, "title": "test" }),
        ),
    )
    .await;
    let orch_err = orch_resp.error.expect("expected invalid error");
    assert_eq!(orch_err.code, ErrorCode::InvalidMessage);
    assert!(orch_err
        .message
        .contains("project is a folder, not a git repository"));

    let wt_resp = call(
        &store,
        &data,
        Request::new(
            36,
            "project.discovered_worktrees",
            json!({ "project_id": project_id }),
        ),
    )
    .await;
    assert_eq!(wt_resp.result.unwrap()["groups"], json!([]));
}
