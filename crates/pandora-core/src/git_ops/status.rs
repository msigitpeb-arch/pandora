use std::path::Path;

use serde::Serialize;

use crate::fs_ops::guard::guard_dir;
use crate::project::git::{git_bytes, git_raw};
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusEntry {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
    pub index: char,
    pub worktree: char,
    pub conflicted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusResult {
    pub branch: String,
    pub head: String,
    pub upstream: Option<String>,
    pub ahead: u64,
    pub behind: u64,
    pub entries: Vec<GitStatusEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpstreamStatusResult {
    pub upstream: Option<String>,
    pub ahead: u64,
    pub behind: u64,
}

pub fn status(store: &Store, worktree_path: &Path) -> Result<GitStatusResult, CoreError> {
    let guarded = guard_dir(store, worktree_path)?;
    let stdout = git_bytes(
        &guarded.resolved,
        &[
            "status",
            "--porcelain=v2",
            "-z",
            "--branch",
            "--untracked-files=all",
        ],
    )?;
    Ok(parse_porcelain_v2(&stdout))
}

pub fn upstream_status(
    store: &Store,
    worktree_path: &Path,
) -> Result<UpstreamStatusResult, CoreError> {
    let guarded = guard_dir(store, worktree_path)?;
    let out = git_raw(
        &guarded.resolved,
        &[
            "rev-parse",
            "--abbrev-ref",
            "--symbolic-full-name",
            "@{upstream}",
        ],
    )?;
    if !out.status.success() {
        return Ok(UpstreamStatusResult {
            upstream: None,
            ahead: 0,
            behind: 0,
        });
    }
    let upstream = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    let counts = git_bytes(
        &guarded.resolved,
        &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
    )?;
    let (ahead, behind) = parse_ab_tab(&String::from_utf8_lossy(&counts));
    Ok(UpstreamStatusResult {
        upstream: Some(upstream),
        ahead,
        behind,
    })
}

fn parse_porcelain_v2(stdout: &[u8]) -> GitStatusResult {
    let mut res = GitStatusResult {
        branch: String::new(),
        head: String::new(),
        upstream: None,
        ahead: 0,
        behind: 0,
        entries: Vec::new(),
    };
    let mut tokens = stdout.split(|&b| b == 0);
    while let Some(raw) = tokens.next() {
        if raw.is_empty() {
            continue;
        }
        let line = String::from_utf8_lossy(raw);
        if let Some(rest) = line.strip_prefix("# ") {
            parse_branch_header(rest, &mut res);
        } else if line.starts_with("1 ") {
            if let Some(entry) = parse_ordinary(&line) {
                res.entries.push(entry);
            }
        } else if line.starts_with("2 ") {
            let old_path = tokens
                .next()
                .filter(|b| !b.is_empty())
                .map(|b| String::from_utf8_lossy(b).into_owned());
            if let Some(entry) = parse_renamed(&line, old_path) {
                res.entries.push(entry);
            }
        } else if line.starts_with("u ") {
            if let Some(entry) = parse_unmerged(&line) {
                res.entries.push(entry);
            }
        } else if let Some(path) = line.strip_prefix("? ") {
            res.entries.push(GitStatusEntry {
                path: path.to_owned(),
                old_path: None,
                index: '.',
                worktree: '?',
                conflicted: false,
            });
        }
    }
    res
}

fn parse_branch_header(rest: &str, res: &mut GitStatusResult) {
    if let Some(oid) = rest.strip_prefix("branch.oid ") {
        res.head = if oid == "(initial)" {
            String::new()
        } else {
            oid.to_owned()
        };
    } else if let Some(head) = rest.strip_prefix("branch.head ") {
        res.branch = head.to_owned();
    } else if let Some(up) = rest.strip_prefix("branch.upstream ") {
        res.upstream = Some(up.to_owned());
    } else if let Some(ab) = rest.strip_prefix("branch.ab ") {
        for part in ab.split_whitespace() {
            if let Some(a) = part.strip_prefix('+') {
                res.ahead = a.parse().unwrap_or(0);
            } else if let Some(b) = part.strip_prefix('-') {
                res.behind = b.parse().unwrap_or(0);
            }
        }
    }
}

fn parse_ordinary(line: &str) -> Option<GitStatusEntry> {
    let mut parts = line.splitn(9, ' ');
    parts.next()?;
    let xy = parts.next()?;
    for _ in 0..6 {
        parts.next()?;
    }
    let path = parts.next()?.to_owned();
    let (index, worktree) = parse_xy(xy);
    Some(GitStatusEntry {
        path,
        old_path: None,
        index,
        worktree,
        conflicted: false,
    })
}

fn parse_renamed(line: &str, old_path: Option<String>) -> Option<GitStatusEntry> {
    let mut parts = line.splitn(10, ' ');
    parts.next()?;
    let xy = parts.next()?;
    for _ in 0..7 {
        parts.next()?;
    }
    let path = parts.next()?.to_owned();
    let (index, worktree) = parse_xy(xy);
    Some(GitStatusEntry {
        path,
        old_path,
        index,
        worktree,
        conflicted: false,
    })
}

fn parse_unmerged(line: &str) -> Option<GitStatusEntry> {
    let mut parts = line.splitn(11, ' ');
    parts.next()?;
    let xy = parts.next()?;
    for _ in 0..8 {
        parts.next()?;
    }
    let path = parts.next()?.to_owned();
    let (index, worktree) = parse_xy(xy);
    Some(GitStatusEntry {
        path,
        old_path: None,
        index,
        worktree,
        conflicted: true,
    })
}

fn parse_xy(xy: &str) -> (char, char) {
    let mut chars = xy.chars();
    (chars.next().unwrap_or('.'), chars.next().unwrap_or('.'))
}

fn parse_ab_tab(s: &str) -> (u64, u64) {
    let mut parts = s.trim().split('\t');
    let ahead = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let behind = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    (ahead, behind)
}
