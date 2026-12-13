use std::path::{Path, PathBuf};
use std::sync::Arc;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::Deserialize;
use serde_json::Value;
use tokio::sync::mpsc;

use crate::agents::Registry;
use crate::skills;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct SkillAgentParams {
    skill: String,
    agents: Vec<String>,
    #[serde(default)]
    force: bool,
}

pub async fn dispatch(
    registry: &Arc<Registry>,
    store: &Arc<Store>,
    data_dir: &Path,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "skill.list" => handle_list(registry, store, data_dir, req).await,
        "skill.install" => handle_install(registry, store, data_dir, req).await,
        "skill.uninstall" => handle_uninstall(registry, store, req).await,
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_list(
    registry: &Arc<Registry>,
    store: &Arc<Store>,
    data_dir: &Path,
    req: &Request,
) -> Response {
    let data_dir = data_dir.to_path_buf();
    run_blocking(registry, store, req.id, move |reg, st| {
        let home = resolve_home()?;
        let source_dir = skills::resolve_source_dir(&st, &data_dir)?;
        let items = skills::list(&source_dir, &reg, &home, &st)?;
        serde_json::to_value(items).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_install(
    registry: &Arc<Registry>,
    store: &Arc<Store>,
    data_dir: &Path,
    req: &Request,
) -> Response {
    let params: SkillAgentParams = match serde_json::from_value(req.params.clone()) {
        Ok(p) => p,
        Err(err) => return invalid_resp(req.id, format!("invalid params: {err}")),
    };
    let data_dir = data_dir.to_path_buf();
    run_blocking(registry, store, req.id, move |reg, st| {
        let home = resolve_home()?;
        let source_dir = skills::resolve_source_dir(&st, &data_dir)?;
        let report = skills::install(
            &source_dir,
            &params.skill,
            &params.agents,
            params.force,
            &reg,
            &home,
            &st,
        )?;
        serde_json::to_value(report).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn handle_uninstall(registry: &Arc<Registry>, store: &Arc<Store>, req: &Request) -> Response {
    let params: SkillAgentParams = match serde_json::from_value(req.params.clone()) {
        Ok(p) => p,
        Err(err) => return invalid_resp(req.id, format!("invalid params: {err}")),
    };
    run_blocking(registry, store, req.id, move |reg, st| {
        let home = resolve_home()?;
        let report = skills::uninstall(
            &params.skill,
            &params.agents,
            params.force,
            &reg,
            &home,
            &st,
        )?;
        serde_json::to_value(report).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await
}

async fn run_blocking<F>(
    registry: &Arc<Registry>,
    store: &Arc<Store>,
    req_id: u64,
    f: F,
) -> Response
where
    F: FnOnce(Arc<Registry>, Arc<Store>) -> Result<Value, CoreError> + Send + 'static,
{
    let reg = Arc::clone(registry);
    let st = Arc::clone(store);
    match tokio::task::spawn_blocking(move || f(reg, st)).await {
        Ok(Ok(val)) => Response::ok(req_id, val),
        Ok(Err(err)) => map_core_error(req_id, err),
        Err(err) => Response::err(req_id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

fn resolve_home() -> Result<PathBuf, CoreError> {
    dirs::home_dir().ok_or_else(|| CoreError::Env("cannot determine home directory".into()))
}

fn invalid_resp(id: u64, msg: impl Into<String>) -> Response {
    Response::err(id, ErrorBody::new(ErrorCode::InvalidMessage, msg))
}

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}
