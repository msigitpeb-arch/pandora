use std::path::{Path, PathBuf};
use std::sync::Arc;

use pandora_proto::{ErrorBody, ErrorCode, Event, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc};

use crate::events::topics;
use crate::project::{CreateOrchOptions, ProjectService};
use crate::store::project::ProjectKind;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct AddProjectParams {
    path: PathBuf,
    name: Option<String>,
    #[serde(default)]
    kind: Option<String>,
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
    #[serde(default)]
    parent_id: Option<i64>,
    #[serde(default)]
    agent: Option<String>,
    #[serde(default)]
    title: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    branch: Option<String>,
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
        "project.avatar" => handle_avatar(store, data_dir, req).await,
        "project.discovered_worktrees" => handle_discovered_worktrees(store, data_dir, req).await,
        "orch.create" => handle_orch_create(store, data_dir, req).await,
        "orch.list" => handle_orch_list(store, data_dir, req).await,
        "orch.remove" => handle_orch_remove(store, data_dir, events, req).await,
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

async fn run_json<P, T, F>(store: &Arc<Store>, data_dir: &Path, req: &Request, f: F) -> Response
where
    P: DeserializeOwned + Send + 'static,
    T: serde::Serialize,
    F: FnOnce(&ProjectService<'_>, P) -> Result<T, CoreError> + Send + 'static,
{
    let params: P = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    run_service(store, data_dir, req.id, move |svc| {
        let val = f(svc, params)?;
        serde_json::to_value(val).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_add(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: AddProjectParams| {
        let kind = match p.kind.as_deref() {
            None => ProjectKind::Git,
            Some(raw) => ProjectKind::parse(raw)?,
        };
        svc.add_project_with_kind(&p.path, p.name.as_deref(), kind)
    })
    .await
}

async fn handle_clone(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: CloneProjectParams| {
        svc.clone_project(&p.url, &p.parent_dir, p.name.as_deref())
    })
    .await
}

async fn handle_create(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: CreateProjectParams| {
        svc.create_project(&p.parent_dir, &p.name)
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
    run_json(store, data_dir, req, |svc, p: IdParams| {
        svc.remove_project(p.id)?;
        Ok(json!({ "ok": true }))
    })
    .await
}

async fn handle_branches(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: ListOrchParams| {
        svc.list_branches(p.project_id)
    })
    .await
}

async fn handle_avatar(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: ListOrchParams| {
        Ok(json!({ "data_url": svc.project_avatar(p.project_id) }))
    })
    .await
}

async fn handle_discovered_worktrees(
    store: &Arc<Store>,
    data_dir: &Path,
    req: &Request,
) -> Response {
    run_json(store, data_dir, req, |svc, p: ListOrchParams| {
        svc.discovered_worktrees(p.project_id)
    })
    .await
}

async fn handle_orch_create(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: CreateOrchParams| {
        svc.create_orchestrator_with(CreateOrchOptions {
            project_id: p.project_id,
            parent_id: p.parent_id,
            agent: p.agent.as_deref(),
            title: &p.title,
            name: p.name.as_deref(),
            branch: p.branch.as_deref(),
            base: p.base.as_deref(),
        })
    })
    .await
}

async fn handle_orch_list(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: ListOrchParams| {
        svc.list_orchestrators(p.project_id)
    })
    .await
}

async fn handle_orch_remove(
    store: &Arc<Store>,
    data_dir: &Path,
    events: &broadcast::Sender<Event>,
    req: &Request,
) -> Response {
    let params: RemoveOrchParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let store = Arc::clone(store);
    let data_dir = data_dir.to_path_buf();
    let res = tokio::task::spawn_blocking(move || {
        ProjectService::new(&store, &data_dir)
            .remove_orchestrator_with_project(params.id, params.force)
    })
    .await;
    match res {
        Ok(Ok(project_id)) => {
            let _ = events.send(Event::new(
                topics::ORCH_REMOVED,
                json!({
                    "orchestrator_id": params.id,
                    "project_id": project_id,
                }),
            ));
            Response::ok(req.id, json!({ "ok": true }))
        }
        Ok(Err(err)) => map_core_error(req.id, err),
        Err(err) => Response::err(req.id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

async fn handle_worktree_files(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: OrchIdParams| {
        svc.worktree_files(p.orchestrator_id)
    })
    .await
}

async fn handle_worktree_diff(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    run_json(store, data_dir, req, |svc, p: OrchIdParams| {
        svc.worktree_diff(p.orchestrator_id)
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
#[path = "rpc_project_tests.rs"]
mod tests;
