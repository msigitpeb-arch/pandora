use std::path::Path;

use serde::Serialize;

use crate::fs_ops::guard::guard_dir;
use crate::project::git::git;
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteOpResult {
    pub ok: bool,
    pub output: String,
}

pub fn fetch(store: &Store, worktree_path: &Path) -> Result<RemoteOpResult, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let output = git(&wt.resolved, &["fetch"])?;
    Ok(RemoteOpResult { ok: true, output })
}

pub fn pull(store: &Store, worktree_path: &Path) -> Result<RemoteOpResult, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let output = git(&wt.resolved, &["pull", "--ff-only"])?;
    Ok(RemoteOpResult { ok: true, output })
}

pub fn push(store: &Store, worktree_path: &Path) -> Result<RemoteOpResult, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let output = git(&wt.resolved, &["push"])?;
    Ok(RemoteOpResult { ok: true, output })
}
