use std::io::ErrorKind;
use std::path::Path;

use serde::Serialize;

use crate::fs_ops::guard::{guard_dir, guard_rel_in_root};
use crate::fs_ops::read::{is_binary_bytes, MAX_READ_BYTES};
use crate::project::git::git_raw;
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffResult {
    pub original_content: String,
    pub modified_content: String,
    pub is_binary: bool,
}

pub fn diff(
    store: &Store,
    worktree_path: &Path,
    file_path: &str,
    staged: bool,
    old_path: Option<&str>,
) -> Result<GitDiffResult, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let (guarded_file, file_rel) = guard_rel_in_root(store, &wt, file_path)?;
    let orig_rel = match old_path {
        Some(op) => guard_rel_in_root(store, &wt, op)?.1,
        None => file_rel.clone(),
    };

    let (orig_bytes, mod_bytes) = if staged {
        let orig = show_object(&wt.resolved, &format!("HEAD:{orig_rel}")).unwrap_or_default();
        let modi = show_object(&wt.resolved, &format!(":{file_rel}")).unwrap_or_default();
        (orig, modi)
    } else {
        let orig = show_object(&wt.resolved, &format!(":{file_rel}"))
            .or_else(|| show_object(&wt.resolved, &format!("HEAD:{orig_rel}")))
            .unwrap_or_default();
        let Some(modi) = read_disk_or_empty(&guarded_file.resolved)? else {
            return Ok(binary_result());
        };
        (orig, modi)
    };

    Ok(build_diff_result(orig_bytes, mod_bytes))
}

fn show_object(repo: &Path, spec: &str) -> Option<Vec<u8>> {
    let out = git_raw(repo, &["show", spec]).ok()?;
    if out.status.success() {
        Some(out.stdout)
    } else {
        None
    }
}

fn read_disk_or_empty(path: &Path) -> Result<Option<Vec<u8>>, CoreError> {
    match std::fs::metadata(path) {
        Ok(meta) => {
            if !meta.is_file() {
                return Ok(Some(Vec::new()));
            }
            if meta.len() > MAX_READ_BYTES {
                return Ok(None);
            }
            Ok(Some(std::fs::read(path)?))
        }
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(Some(Vec::new())),
        Err(err) => Err(err.into()),
    }
}

fn build_diff_result(orig: Vec<u8>, modi: Vec<u8>) -> GitDiffResult {
    if orig.len() as u64 > MAX_READ_BYTES
        || modi.len() as u64 > MAX_READ_BYTES
        || is_binary_bytes(&orig)
        || is_binary_bytes(&modi)
    {
        return binary_result();
    }
    let (Ok(original_content), Ok(modified_content)) =
        (String::from_utf8(orig), String::from_utf8(modi))
    else {
        return binary_result();
    };
    GitDiffResult {
        original_content,
        modified_content,
        is_binary: false,
    }
}

fn binary_result() -> GitDiffResult {
    GitDiffResult {
        original_content: String::new(),
        modified_content: String::new(),
        is_binary: true,
    }
}
