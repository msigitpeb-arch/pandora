use std::path::PathBuf;
use std::sync::Arc;

use pandora_proto::{ErrorBody, ErrorCode, Message, Request, Response};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::fs_ops::search::{self, SearchParams};
use crate::fs_ops::watch::FsWatchManager;
use crate::fs_ops::{read, write};
use crate::store::Store;
use crate::CoreError;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DirPathParams {
    dir_path: PathBuf,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FilePathParams {
    file_path: PathBuf,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WriteFileParams {
    file_path: PathBuf,
    content: String,
    expected_mtime_ms: Option<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExistsParams {
    paths: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenameParams {
    old_path: PathBuf,
    new_path: PathBuf,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteParams {
    target_path: PathBuf,
    #[serde(default)]
    recursive: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListFilesParams {
    root_path: PathBuf,
    query: Option<String>,
    max_results: Option<usize>,
    #[serde(default)]
    include_ignored: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchReqParams {
    root_path: PathBuf,
    query: String,
    #[serde(default)]
    is_regex: bool,
    #[serde(default)]
    case_sensitive: bool,
    max_results: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RootPathParams {
    root_path: PathBuf,
}

pub async fn dispatch(
    store: &Arc<Store>,
    fs_watch: &Arc<FsWatchManager>,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "fs.read_dir" | "fs.read_file" | "fs.stat" | "fs.exists" => dispatch_read(store, req).await,
        "fs.write_file" | "fs.create_file" | "fs.create_dir" | "fs.rename" | "fs.delete" => {
            dispatch_write(store, req).await
        }
        "fs.list_files" | "fs.search" => dispatch_search(store, req).await,
        "fs.watch" => handle_watch(store, fs_watch, req, true),
        "fs.unwatch" => handle_watch(store, fs_watch, req, false),
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn dispatch_read(store: &Arc<Store>, req: &Request) -> Response {
    match req.method.as_str() {
        "fs.read_dir" => {
            run_store_json(store, req, |s, p: DirPathParams| {
                read::read_dir(s, &p.dir_path)
            })
            .await
        }
        "fs.read_file" => {
            run_store_json(store, req, |s, p: FilePathParams| {
                read::read_file(s, &p.file_path)
            })
            .await
        }
        "fs.stat" => {
            run_store_json(store, req, |s, p: FilePathParams| {
                read::stat(s, &p.file_path)
            })
            .await
        }
        _ => run_store_json(store, req, |s, p: ExistsParams| read::exists(s, &p.paths)).await,
    }
}

async fn dispatch_write(store: &Arc<Store>, req: &Request) -> Response {
    match req.method.as_str() {
        "fs.write_file" => {
            run_store_json(store, req, |s, p: WriteFileParams| {
                write::write_file(s, &p.file_path, &p.content, p.expected_mtime_ms)
            })
            .await
        }
        "fs.create_file" => {
            run_store_json(store, req, |s, p: FilePathParams| {
                write::create_file(s, &p.file_path)?;
                Ok(json!({ "ok": true }))
            })
            .await
        }
        "fs.create_dir" => {
            run_store_json(store, req, |s, p: DirPathParams| {
                write::create_dir(s, &p.dir_path)?;
                Ok(json!({ "ok": true }))
            })
            .await
        }
        "fs.rename" => {
            run_store_json(store, req, |s, p: RenameParams| {
                write::rename(s, &p.old_path, &p.new_path)?;
                Ok(json!({ "ok": true }))
            })
            .await
        }
        _ => {
            run_store_json(store, req, |s, p: DeleteParams| {
                write::delete(s, &p.target_path, p.recursive)?;
                Ok(json!({ "ok": true }))
            })
            .await
        }
    }
}

async fn dispatch_search(store: &Arc<Store>, req: &Request) -> Response {
    if req.method == "fs.list_files" {
        return run_store_json(store, req, |s, p: ListFilesParams| {
            search::list_files(
                s,
                &p.root_path,
                p.query.as_deref(),
                p.max_results,
                p.include_ignored,
            )
        })
        .await;
    }
    run_store_json(store, req, |s, p: SearchReqParams| {
        search::search(
            s,
            SearchParams {
                root_path: &p.root_path,
                query: &p.query,
                is_regex: p.is_regex,
                case_sensitive: p.case_sensitive,
                max_results: p.max_results,
            },
        )
    })
    .await
}

fn handle_watch(store: &Store, fs_watch: &FsWatchManager, req: &Request, start: bool) -> Response {
    let params: RootPathParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let res = if start {
        fs_watch.watch(store, &params.root_path)
    } else {
        fs_watch.unwatch(store, &params.root_path)
    };
    match res {
        Ok(()) => Response::ok(req.id, json!({ "ok": true })),
        Err(err) => map_core_error(req.id, err),
    }
}

pub(crate) async fn run_store_json<P, T, F>(store: &Arc<Store>, req: &Request, f: F) -> Response
where
    P: DeserializeOwned + Send + 'static,
    T: serde::Serialize,
    F: FnOnce(&Store, P) -> Result<T, CoreError> + Send + 'static,
{
    let params: P = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let store = Arc::clone(store);
    let req_id = req.id;
    let res = tokio::task::spawn_blocking(move || -> Result<Value, CoreError> {
        let val = f(&store, params)?;
        serde_json::to_value(val).map_err(|e| CoreError::Invalid(e.to_string()))
    })
    .await;
    match res {
        Ok(Ok(val)) => Response::ok(req_id, val),
        Ok(Err(err)) => map_core_error(req_id, err),
        Err(err) => Response::err(req_id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

pub(crate) fn parse_params<T: DeserializeOwned>(req: &Request) -> Result<T, Response> {
    serde_json::from_value(req.params.clone()).map_err(|err| {
        Response::err(
            req.id,
            ErrorBody::new(ErrorCode::InvalidMessage, format!("invalid params: {err}")),
        )
    })
}

pub(crate) fn map_core_error(id: u64, err: CoreError) -> Response {
    let code = match err {
        CoreError::Invalid(_) | CoreError::Conflict(_) => ErrorCode::InvalidMessage,
        _ => ErrorCode::Internal,
    };
    Response::err(id, ErrorBody::new(code, err.to_string()))
}

#[cfg(test)]
#[path = "rpc_fs_tests.rs"]
mod tests;
