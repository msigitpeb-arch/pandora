use std::path::Path;

use serde::Serialize;

use crate::fs_ops::guard::{guard_dir, guard_path, guard_rel_in_root, GuardedPath};
use crate::fs_ops::write::delete;
use crate::project::git::{git, git_bytes, git_err, git_raw, git_raw_stdin};
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitResult {
    pub sha: String,
}

pub fn stage(store: &Store, worktree_path: &Path, paths: &[String]) -> Result<(), CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let rels = validate_paths(store, &wt, paths, true)?;
    if rels.is_empty() {
        return Ok(());
    }
    let mut args = vec!["add", "--"];
    args.extend(rels.iter().map(String::as_str));
    git_bytes(&wt.resolved, &args)?;
    Ok(())
}

pub fn unstage(store: &Store, worktree_path: &Path, paths: &[String]) -> Result<(), CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let rels = validate_paths(store, &wt, paths, true)?;
    if rels.is_empty() {
        return Ok(());
    }
    let has_head = git_raw(&wt.resolved, &["rev-parse", "--verify", "--quiet", "HEAD"])
        .is_ok_and(|o| o.status.success());
    if has_head {
        let mut args = vec!["restore", "--staged", "--"];
        args.extend(rels.iter().map(String::as_str));
        git_bytes(&wt.resolved, &args)?;
        return Ok(());
    }
    let mut reset_args = vec!["reset", "-q", "--"];
    reset_args.extend(rels.iter().map(String::as_str));
    if git_bytes(&wt.resolved, &reset_args).is_err() {
        let mut rm_args = vec!["rm", "--cached", "-q", "-r", "--ignore-unmatch", "--"];
        rm_args.extend(rels.iter().map(String::as_str));
        git_bytes(&wt.resolved, &rm_args)?;
    }
    Ok(())
}

pub fn discard(store: &Store, worktree_path: &Path, paths: &[String]) -> Result<(), CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let mut tracked = Vec::new();
    let mut untracked = Vec::new();
    for p in paths {
        let (guarded, rel) = guard_rel_in_root(store, &wt, p)?;
        let is_tracked = git_raw(
            &wt.resolved,
            &["ls-files", "--error-unmatch", "--", rel.as_str()],
        )
        .is_ok_and(|o| o.status.success());
        if is_tracked {
            tracked.push(rel);
        } else {
            untracked.push(guarded);
        }
    }
    if !tracked.is_empty() {
        let mut args = vec!["restore", "--"];
        args.extend(tracked.iter().map(String::as_str));
        git_bytes(&wt.resolved, &args)?;
    }
    for guarded in untracked {
        if std::fs::symlink_metadata(&guarded.exact).is_ok() {
            delete(store, &guarded.exact, true)?;
        }
    }
    Ok(())
}

pub fn commit(
    store: &Store,
    worktree_path: &Path,
    message: &str,
) -> Result<CommitResult, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    if message.trim().is_empty() {
        return Err(CoreError::Invalid(
            "commit message must not be empty".into(),
        ));
    }
    git_bytes(&wt.resolved, &["commit", "-m", message])?;
    let sha = git(&wt.resolved, &["rev-parse", "HEAD"])?;
    Ok(CommitResult { sha })
}

pub fn check_ignored(
    store: &Store,
    worktree_path: &Path,
    paths: &[String],
) -> Result<Vec<String>, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let rels = validate_paths(store, &wt, paths, false)?;
    if rels.is_empty() {
        return Ok(Vec::new());
    }
    let stdin_data = rels.join("\0").into_bytes();
    let args = &["check-ignore", "-z", "--stdin"];
    let out = git_raw_stdin(&wt.resolved, args, &stdin_data)?;
    let code = out.status.code().unwrap_or(-1);
    if code == 1 && out.stderr.is_empty() {
        return Ok(Vec::new());
    }
    if !out.status.success() {
        return Err(git_err(args, &out));
    }
    Ok(out
        .stdout
        .split(|&b| b == 0)
        .filter(|s| !s.is_empty())
        .map(|s| String::from_utf8_lossy(s).into_owned())
        .collect())
}

fn validate_paths(
    store: &Store,
    wt: &GuardedPath,
    paths: &[String],
    allow_dot: bool,
) -> Result<Vec<String>, CoreError> {
    let mut rels = Vec::with_capacity(paths.len());
    for p in paths {
        if allow_dot && p.trim() == "." {
            let _ = guard_path(store, &wt.resolved)?;
            rels.push(".".to_owned());
            continue;
        }
        let (_, rel) = guard_rel_in_root(store, wt, p)?;
        rels.push(rel);
    }
    Ok(rels)
}
