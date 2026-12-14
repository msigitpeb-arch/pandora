use std::path::{Path, PathBuf};
use std::sync::Arc;

use pandora_proto::{ErrorBody, ErrorCode, Event, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc};

use crate::project::ProjectService;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct AddProjectParams {
    path: PathBuf,
    name: Option<String>,
}

#[derive(Deserialize)]
struct CloneProjectParams {
    url: String,
    parent_dir: PathBuf,
    name: Option<String>,
}

#[derive(Deserialize)]
struct CreateProjectParams {
    parent_dir: PathBuf,
    name: String,
}

#[derive(Deserialize)]
struct IdParams {
    id: i64,
}

#[derive(Deserialize)]
struct CreateOrchParams {
    project_id: i64,
    agent: String,
    title: String,
    base: Option<String>,
}

#[derive(Deserialize)]
struct ListOrchParams {
    project_id: i64,
}

#[derive(Deserialize)]
struct RemoveOrchParams {
    id: i64,
    #[serde(default)]
    force: bool,
}

#[derive(Deserialize)]
struct OrchIdParams {
    orchestrator_id: i64,
}

pub async fn dispatch(
    store: &Arc<Store>,
    data_dir: &Path,
    events: &broadcast::Sender<Event>,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "project.add" => handle_add(store, data_dir, req).await,
        "project.clone" => handle_clone(store, data_dir, req).await,
        "project.create" => handle_create(store, data_dir, req).await,
        "project.list" => handle_list(store, data_dir, req).await,
        "project.remove" => handle_remove(store, data_dir, req).await,
        "project.branches" => handle_branches(store, data_dir, req).await,
        "project.discovered_worktrees" => handle_discovered_worktrees(store, data_dir, req).await,
        "orch.create" => handle_orch_create(store, data_dir, req).await,
        "orch.list" => handle_orch_list(store, data_dir, req).await,
        "orch.remove" => handle_orch_remove(store, data_dir, req).await,
        "worktree.files" => handle_worktree_files(store, data_dir, req).await,
        "worktree.diff" => handle_worktree_diff(store, data_dir, req).await,
        _ => return None,
    };
    crate::project::events::emit_for_rpc(events, req, &resp);
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn run_service<F>(store: &Arc<Store>, data_dir: &Path, req_id: u64, f: F) -> Response
where
    F: FnOnce(&ProjectService<'_>) -> Result<Value, CoreError> + Send + 'static,
{
    let store = Arc::clone(store);
    let data_dir = data_dir.to_path_buf();
    let res = tokio::task::spawn_blocking(move || {
        let svc = ProjectService::new(&store, &data_dir);
        f(&svc)
    })
    .await;
    match res {
        Ok(Ok(val)) => Response::ok(req_id, val),
        Ok(Err(err)) => map_core_error(req_id, err),
        Err(err) => Response::err(req_id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

async fn handle_add(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: AddProjectParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let project = svc.add_project_with_name(&params.path, params.name.as_deref())?;
        serde_json::to_value(project).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_clone(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: CloneProjectParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let project = svc.clone_project(&params.url, &params.parent_dir, params.name.as_deref())?;
        serde_json::to_value(project).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_create(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: CreateProjectParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let project = svc.create_project(&params.parent_dir, &params.name)?;
        serde_json::to_value(project).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_list(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_service(store, data_dir, req.id, |svc| {
        let projects = svc.list_projects()?;
        serde_json::to_value(projects).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_remove(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: IdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        svc.remove_project(params.id)?;
        Ok(json!({ "ok": true }))
    })
    .await
}

async fn handle_branches(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: ListOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let result = svc.list_branches(params.project_id)?;
        serde_json::to_value(result).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_discovered_worktrees(
    store: &Arc<Store>,
    data_dir: &Path,
    req: &Request,
) -> Response {
    let params: ListOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let result = svc.discovered_worktrees(params.project_id)?;
        serde_json::to_value(result).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_orch_create(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: CreateOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let orch = svc.create_orchestrator(
            params.project_id,
            &params.agent,
            &params.title,
            params.base.as_deref(),
        )?;
        serde_json::to_value(orch).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_orch_list(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: ListOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let orchs = svc.list_orchestrators(params.project_id)?;
        serde_json::to_value(orchs).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_orch_remove(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: RemoveOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        svc.remove_orchestrator(params.id, params.force)?;
        Ok(json!({ "ok": true }))
    })
    .await
}

async fn handle_worktree_files(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: OrchIdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let files = svc.worktree_files(params.orchestrator_id)?;
        serde_json::to_value(files).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_worktree_diff(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: OrchIdParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let entries = svc.worktree_diff(params.orchestrator_id)?;
        serde_json::to_value(entries).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone()).map_err(|err| {
        Response::err(
            req.id,
            ErrorBody::new(ErrorCode::InvalidMessage, format!("invalid params: {err}")),
        )
    })
}

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}

#[cfg(test)]
mod tests {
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
}
