use std::path::{Path, PathBuf};
use std::sync::Arc;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::Deserialize;
use tokio::sync::mpsc;

use crate::attach::add_attachment;
use crate::project::ProjectService;
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
struct AddAttachmentParams {
    orchestrator_id: i64,
    path: PathBuf,
    #[serde(default)]
    allow_sensitive: bool,
}

pub async fn dispatch(
    store: &Arc<Store>,
    data_dir: &Path,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "attachment.add" => handle_add(store, data_dir, req).await,
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_add(store: &Arc<Store>, data_dir: &Path, req: &Request) -> Response {
    let params: AddAttachmentParams = match serde_json::from_value(req.params.clone()) {
        Ok(p) => p,
        Err(err) => {
            return Response::err(
                req.id,
                ErrorBody::new(ErrorCode::InvalidMessage, format!("invalid params: {err}")),
            );
        }
    };
    let store = Arc::clone(store);
    let data_dir = data_dir.to_path_buf();
    let res = tokio::task::spawn_blocking(move || {
        let svc = ProjectService::new(&store, &data_dir);
        let worktree = svc.worktree_of(params.orchestrator_id)?;
        let info = add_attachment(&worktree, &params.path, params.allow_sensitive)?;
        serde_json::to_value(info).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await;
    match res {
        Ok(Ok(val)) => Response::ok(req.id, val),
        Ok(Err(err)) => map_core_error(req.id, err),
        Err(err) => Response::err(req.id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}
