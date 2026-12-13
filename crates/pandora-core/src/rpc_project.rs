use std::path::{Path, PathBuf};
use std::sync::Arc;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::project::ProjectService;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct AddProjectParams {
    path: PathBuf,
    name: Option<String>,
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
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "project.add" => handle_add(store, data_dir, req).await,
        "project.list" => handle_list(store, data_dir, req).await,
        "project.remove" => handle_remove(store, data_dir, req).await,
        "orch.create" => handle_orch_create(store, data_dir, req).await,
        "orch.list" => handle_orch_list(store, data_dir, req).await,
        "orch.remove" => handle_orch_remove(store, data_dir, req).await,
        "worktree.files" => handle_worktree_files(store, data_dir, req).await,
        "worktree.diff" => handle_worktree_diff(store, data_dir, req).await,
        _ => return None,
    };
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
