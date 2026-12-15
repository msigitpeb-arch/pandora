use std::path::PathBuf;
use std::sync::Arc;

use pandora_proto::{Event, Message, Request, Response};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::{broadcast, mpsc};

use crate::events::topics;
use crate::fs_ops::guard::canonical_path;
use crate::git_ops::{compare, diff, mutate, remote, status};
use crate::rpc_fs::run_store_json;
use crate::store::Store;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorktreeParams {
    worktree_path: PathBuf,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiffParams {
    worktree_path: PathBuf,
    file_path: String,
    #[serde(default)]
    staged: bool,
    old_path: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PathsParams {
    worktree_path: PathBuf,
    paths: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommitParams {
    worktree_path: PathBuf,
    message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BranchCompareParams {
    worktree_path: PathBuf,
    base_ref: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HistoryParams {
    worktree_path: PathBuf,
    limit: Option<usize>,
    skip: Option<usize>,
}

pub async fn dispatch(
    store: &Arc<Store>,
    events: &broadcast::Sender<Event>,
    req: &Request,
    out_tx: &mpsc::Sender<Message>,
) -> Option<bool> {
    let resp = match req.method.as_str() {
        "git.status" | "git.diff" | "git.check_ignored" | "git.upstream_status" => {
            dispatch_query(store, req).await
        }
        "git.stage" | "git.unstage" | "git.discard" | "git.commit" => {
            dispatch_mutate(store, req).await
        }
        "git.branch_compare" | "git.history" | "git.fetch" | "git.pull" | "git.push" => {
            dispatch_history_remote(store, req).await
        }
        _ => return None,
    };
    emit_if_mutated(events, req, &resp);
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn dispatch_query(store: &Arc<Store>, req: &Request) -> Response {
    match req.method.as_str() {
        "git.status" => {
            run_store_json(store, req, |s, p: WorktreeParams| {
                status::status(s, &p.worktree_path)
            })
            .await
        }
        "git.diff" => {
            run_store_json(store, req, |s, p: DiffParams| {
                diff::diff(
                    s,
                    &p.worktree_path,
                    &p.file_path,
                    p.staged,
                    p.old_path.as_deref(),
                )
            })
            .await
        }
        "git.check_ignored" => {
            run_store_json(store, req, |s, p: PathsParams| {
                mutate::check_ignored(s, &p.worktree_path, &p.paths)
            })
            .await
        }
        _ => {
            run_store_json(store, req, |s, p: WorktreeParams| {
                status::upstream_status(s, &p.worktree_path)
            })
            .await
        }
    }
}

async fn dispatch_mutate(store: &Arc<Store>, req: &Request) -> Response {
    match req.method.as_str() {
        "git.stage" => {
            run_store_json(store, req, |s, p: PathsParams| {
                mutate::stage(s, &p.worktree_path, &p.paths)?;
                Ok(json!({ "ok": true }))
            })
            .await
        }
        "git.unstage" => {
            run_store_json(store, req, |s, p: PathsParams| {
                mutate::unstage(s, &p.worktree_path, &p.paths)?;
                Ok(json!({ "ok": true }))
            })
            .await
        }
        "git.discard" => {
            run_store_json(store, req, |s, p: PathsParams| {
                mutate::discard(s, &p.worktree_path, &p.paths)?;
                Ok(json!({ "ok": true }))
            })
            .await
        }
        _ => {
            run_store_json(store, req, |s, p: CommitParams| {
                mutate::commit(s, &p.worktree_path, &p.message)
            })
            .await
        }
    }
}

async fn dispatch_history_remote(store: &Arc<Store>, req: &Request) -> Response {
    match req.method.as_str() {
        "git.branch_compare" => {
            run_store_json(store, req, |s, p: BranchCompareParams| {
                compare::branch_compare(s, &p.worktree_path, &p.base_ref)
            })
            .await
        }
        "git.history" => {
            run_store_json(store, req, |s, p: HistoryParams| {
                compare::history(s, &p.worktree_path, p.limit, p.skip)
            })
            .await
        }
        "git.fetch" => {
            run_store_json(store, req, |s, p: WorktreeParams| {
                remote::fetch(s, &p.worktree_path)
            })
            .await
        }
        "git.pull" => {
            run_store_json(store, req, |s, p: WorktreeParams| {
                remote::pull(s, &p.worktree_path)
            })
            .await
        }
        _ => {
            run_store_json(store, req, |s, p: WorktreeParams| {
                remote::push(s, &p.worktree_path)
            })
            .await
        }
    }
}

fn emit_if_mutated(events: &broadcast::Sender<Event>, req: &Request, resp: &Response) {
    if resp.error.is_some() {
        return;
    }
    if !matches!(
        req.method.as_str(),
        "git.stage" | "git.unstage" | "git.discard" | "git.commit" | "git.pull"
    ) {
        return;
    }
    let Some(raw_wt) = req.params.get("worktreePath").and_then(|v| v.as_str()) else {
        return;
    };
    let wt_str = canonical_path(std::path::Path::new(raw_wt))
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| raw_wt.to_owned());
    let _ = events.send(Event::new(
        topics::GIT_CHANGED,
        json!({ "worktreePath": wt_str }),
    ));
}
