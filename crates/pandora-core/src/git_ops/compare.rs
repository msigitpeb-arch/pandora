use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;

use crate::fs_ops::guard::guard_dir;
use crate::project::git::{git, git_bytes, git_raw};
use crate::project::repo::validate_base_ref;
use crate::store::Store;
use crate::CoreError;

const DEFAULT_HISTORY_LIMIT: usize = 50;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareFileEntry {
    pub path: String,
    pub status: char,
    pub add: u64,
    pub del: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchCompareResult {
    pub base_ref: String,
    pub merge_base: String,
    pub ahead: u64,
    pub behind: u64,
    pub files: Vec<CompareFileEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub sha: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub subject: String,
}

pub fn branch_compare(
    store: &Store,
    worktree_path: &Path,
    base_ref: &str,
) -> Result<BranchCompareResult, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    validate_base_ref(&wt.resolved, base_ref)?;
    let merge_base = git(&wt.resolved, &["merge-base", base_ref, "HEAD"])?;
    let range = format!("{base_ref}...HEAD");
    let counts = git(
        &wt.resolved,
        &["rev-list", "--left-right", "--count", &range],
    )?;
    let (behind, ahead) = parse_counts(&counts);

    let ns_bytes = git_bytes(
        &wt.resolved,
        &["diff", "--name-status", "-z", &merge_base, "HEAD"],
    )?;
    let num_bytes = git_bytes(
        &wt.resolved,
        &["diff", "--numstat", "-z", &merge_base, "HEAD"],
    )?;
    let stats = parse_numstat_z(&num_bytes);
    let files = parse_name_status_z(&ns_bytes, &stats);
    Ok(BranchCompareResult {
        base_ref: base_ref.to_owned(),
        merge_base,
        ahead,
        behind,
        files,
    })
}

pub fn history(
    store: &Store,
    worktree_path: &Path,
    limit: Option<usize>,
    skip: Option<usize>,
) -> Result<Vec<HistoryEntry>, CoreError> {
    let wt = guard_dir(store, worktree_path)?;
    let has_head = git_raw(&wt.resolved, &["rev-parse", "--verify", "--quiet", "HEAD"])
        .is_ok_and(|o| o.status.success());
    if !has_head {
        return Ok(Vec::new());
    }
    let count_arg = format!("-n{}", limit.unwrap_or(DEFAULT_HISTORY_LIMIT).min(1000));
    let skip_arg = format!("--skip={}", skip.unwrap_or(0));
    let stdout = git_bytes(
        &wt.resolved,
        &[
            "log",
            &count_arg,
            &skip_arg,
            "--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1e",
        ],
    )?;
    Ok(parse_history(&stdout))
}

fn parse_counts(s: &str) -> (u64, u64) {
    let mut parts = s.trim().split('\t');
    let left = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let right = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    (left, right)
}

fn parse_numstat_z(stdout: &[u8]) -> HashMap<String, (u64, u64)> {
    let mut map = HashMap::new();
    let mut tokens = stdout.split(|&b| b == 0);
    while let Some(raw) = tokens.next() {
        if raw.is_empty() {
            continue;
        }
        let line = String::from_utf8_lossy(raw);
        let mut parts = line.splitn(3, '\t');
        let (Some(add_s), Some(del_s), Some(rest)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let add = add_s.parse::<u64>().unwrap_or(0);
        let del = del_s.parse::<u64>().unwrap_or(0);
        let path = if rest.is_empty() {
            let _old = tokens.next();
            tokens
                .next()
                .map(|b| String::from_utf8_lossy(b).into_owned())
                .unwrap_or_default()
        } else {
            rest.to_owned()
        };
        if !path.is_empty() {
            map.insert(path, (add, del));
        }
    }
    map
}

fn parse_name_status_z(
    stdout: &[u8],
    stats: &HashMap<String, (u64, u64)>,
) -> Vec<CompareFileEntry> {
    let mut files = Vec::new();
    let mut tokens = stdout.split(|&b| b == 0);
    while let Some(raw) = tokens.next() {
        if raw.is_empty() {
            continue;
        }
        let code_str = String::from_utf8_lossy(raw);
        let status = code_str.chars().next().unwrap_or('M');
        let path_bytes = if status == 'R' || status == 'C' {
            let _old = tokens.next();
            tokens.next()
        } else {
            tokens.next()
        };
        let Some(path) = path_bytes.map(|b| String::from_utf8_lossy(b).into_owned()) else {
            continue;
        };
        if path.is_empty() {
            continue;
        }
        let (add, del) = stats.get(&path).copied().unwrap_or((0, 0));
        files.push(CompareFileEntry {
            path,
            status,
            add,
            del,
        });
    }
    files
}

fn parse_history(stdout: &[u8]) -> Vec<HistoryEntry> {
    let mut out = Vec::new();
    for rec in stdout.split(|&b| b == 0x1e) {
        let rec_str = String::from_utf8_lossy(rec);
        let trimmed = rec_str.trim_matches(['\r', '\n']);
        if trimmed.is_empty() {
            continue;
        }
        let mut fields = trimmed.splitn(6, '\x1f');
        let (Some(sha), Some(parents_s), Some(author), Some(email), Some(ts_s), Some(subject)) = (
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
        ) else {
            continue;
        };
        let parents = parents_s
            .split_whitespace()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect();
        let timestamp = ts_s.trim().parse::<i64>().unwrap_or(0);
        out.push(HistoryEntry {
            sha: sha.to_owned(),
            parents,
            author: author.to_owned(),
            email: email.to_owned(),
            timestamp,
            subject: subject.to_owned(),
        });
    }
    out
}
