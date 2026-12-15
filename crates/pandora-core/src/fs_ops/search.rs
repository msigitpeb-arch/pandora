use std::path::Path;

use regex::RegexBuilder;
use serde::Serialize;

use super::guard::{guard_dir, is_symlink_or_reparse, to_slash};
use super::read::{is_binary_bytes, MAX_READ_BYTES};
use crate::project::git::{git_bytes, git_err, git_raw};
use crate::store::Store;
use crate::CoreError;

const DEFAULT_MAX_FILES: usize = 5000;
const DEFAULT_MAX_MATCHES: usize = 2000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatch {
    pub path: String,
    pub line: u32,
    pub column: u32,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub matches: Vec<SearchMatch>,
    pub truncated: bool,
}

pub struct SearchParams<'a> {
    pub root_path: &'a Path,
    pub query: &'a str,
    pub is_regex: bool,
    pub case_sensitive: bool,
    pub max_results: Option<usize>,
}

pub fn list_files(
    store: &Store,
    root_path: &Path,
    query: Option<&str>,
    max_results: Option<usize>,
    include_ignored: bool,
) -> Result<Vec<String>, CoreError> {
    let guarded = guard_dir(store, root_path)?;
    let max = max_results.unwrap_or(DEFAULT_MAX_FILES).min(20_000);
    let mut files = if is_git_repo(&guarded.resolved) {
        git_list_files(&guarded.resolved, include_ignored)?
    } else {
        walk_list_files(&guarded.resolved)?
    };
    if let Some(q) = query.map(str::trim).filter(|q| !q.is_empty()) {
        files.retain(|path| fuzzy_subsequence(path, q));
    }
    files.truncate(max);
    Ok(files)
}

pub fn search(store: &Store, params: SearchParams<'_>) -> Result<SearchResult, CoreError> {
    let guarded = guard_dir(store, params.root_path)?;
    let max = params
        .max_results
        .unwrap_or(DEFAULT_MAX_MATCHES)
        .min(10_000);
    if params.query.is_empty() || max == 0 {
        return Ok(SearchResult {
            matches: Vec::new(),
            truncated: false,
        });
    }
    if is_git_repo(&guarded.resolved) {
        git_search(&guarded.resolved, &params, max)
    } else {
        manual_search(&guarded.resolved, &params, max)
    }
}

fn is_git_repo(dir: &Path) -> bool {
    git_raw(dir, &["rev-parse", "--is-inside-work-tree"])
        .is_ok_and(|out| out.status.success() && out.stdout.trim_ascii() == b"true")
}

fn git_list_files(dir: &Path, include_ignored: bool) -> Result<Vec<String>, CoreError> {
    let args: &[&str] = if include_ignored {
        &["ls-files", "-z", "--cached", "--others"]
    } else {
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ]
    };
    let bytes = git_bytes(dir, args)?;
    Ok(bytes
        .split(|&b| b == 0)
        .filter(|slice| !slice.is_empty())
        .map(|slice| String::from_utf8_lossy(slice).into_owned())
        .collect())
}

fn walk_list_files(root: &Path) -> Result<Vec<String>, CoreError> {
    let mut out = Vec::new();
    collect_walk_files(root, root, &mut out)?;
    out.sort();
    Ok(out)
}

fn collect_walk_files(root: &Path, dir: &Path, out: &mut Vec<String>) -> Result<(), CoreError> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        if name
            .to_str()
            .is_some_and(|s| s.eq_ignore_ascii_case(".git"))
        {
            continue;
        }
        let path = entry.path();
        let meta = std::fs::symlink_metadata(&path)?;
        if is_symlink_or_reparse(&meta) {
            continue;
        }
        if meta.is_dir() {
            collect_walk_files(root, &path, out)?;
        } else if meta.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                out.push(to_slash(rel));
            }
        }
    }
    Ok(())
}

fn fuzzy_subsequence(haystack: &str, needle: &str) -> bool {
    let mut needle_chars = needle.chars().flat_map(char::to_lowercase);
    let Some(mut cur) = needle_chars.next() else {
        return true;
    };
    for h in haystack.chars().flat_map(char::to_lowercase) {
        if h == cur {
            match needle_chars.next() {
                Some(next) => cur = next,
                None => return true,
            }
        }
    }
    false
}

fn git_search(
    dir: &Path,
    params: &SearchParams<'_>,
    max: usize,
) -> Result<SearchResult, CoreError> {
    let mut args = vec![
        "grep",
        "-z",
        "-n",
        "--column",
        "-I",
        "--untracked",
        "--no-color",
    ];
    if !params.case_sensitive {
        args.push("-i");
    }
    args.push(if params.is_regex { "-E" } else { "-F" });
    args.push("-e");
    args.push(params.query);

    let output = git_raw(dir, &args)?;
    let code = output.status.code().unwrap_or(-1);
    if code == 1 && output.stderr.is_empty() {
        return Ok(SearchResult {
            matches: Vec::new(),
            truncated: false,
        });
    }
    if !output.status.success() {
        return Err(git_err(&args, &output));
    }
    parse_git_grep(&output.stdout, max)
}

fn parse_git_grep(stdout: &[u8], max: usize) -> Result<SearchResult, CoreError> {
    let mut matches = Vec::new();
    let mut truncated = false;
    for raw_line in stdout.split(|&b| b == b'\n') {
        if raw_line.is_empty() {
            continue;
        }
        let Some(parsed) = parse_grep_record(raw_line) else {
            continue;
        };
        if matches.len() >= max {
            truncated = true;
            break;
        }
        matches.push(parsed);
    }
    Ok(SearchResult { matches, truncated })
}

fn parse_grep_record(raw_line: &[u8]) -> Option<SearchMatch> {
    let mut nul_parts = raw_line.splitn(4, |&b| b == 0);
    let path_b = nul_parts.next()?;
    let second_b = nul_parts.next()?;
    let path = String::from_utf8_lossy(path_b).into_owned();
    let (line_s, col_s, text_s) = match (nul_parts.next(), nul_parts.next()) {
        (Some(col_b), Some(text_b)) => (
            String::from_utf8_lossy(second_b).into_owned(),
            String::from_utf8_lossy(col_b).into_owned(),
            String::from_utf8_lossy(text_b).into_owned(),
        ),
        _ => {
            let rest = String::from_utf8_lossy(second_b);
            let mut colon = rest.splitn(3, ':');
            (
                colon.next()?.to_owned(),
                colon.next()?.to_owned(),
                colon.next()?.to_owned(),
            )
        }
    };
    let line = line_s.parse::<u32>().ok()?;
    let column = col_s.parse::<u32>().ok()?;
    Some(SearchMatch {
        path,
        line,
        column,
        text: text_s.trim_end_matches('\r').to_owned(),
    })
}

fn manual_search(
    root: &Path,
    params: &SearchParams<'_>,
    max: usize,
) -> Result<SearchResult, CoreError> {
    let pattern = if params.is_regex {
        params.query.to_owned()
    } else {
        regex::escape(params.query)
    };
    let re = RegexBuilder::new(&pattern)
        .case_insensitive(!params.case_sensitive)
        .build()
        .map_err(|err| CoreError::Invalid(format!("invalid search pattern: {err}")))?;

    let files = walk_list_files(root)?;
    let mut matches = Vec::new();
    let mut truncated = false;
    for rel in files {
        if scan_file_matches(&root.join(&rel), &rel, &re, max, &mut matches) {
            truncated = true;
            break;
        }
    }
    Ok(SearchResult { matches, truncated })
}

fn scan_file_matches(
    abs: &Path,
    rel: &str,
    re: &regex::Regex,
    max: usize,
    out: &mut Vec<SearchMatch>,
) -> bool {
    let Ok(meta) = std::fs::metadata(abs) else {
        return false;
    };
    if meta.len() > MAX_READ_BYTES {
        return false;
    }
    let Ok(bytes) = std::fs::read(abs) else {
        return false;
    };
    if is_binary_bytes(&bytes) {
        return false;
    }
    let Ok(text) = std::str::from_utf8(&bytes) else {
        return false;
    };
    for (idx, line) in text.lines().enumerate() {
        if let Some(m) = re.find(line) {
            if out.len() >= max {
                return true;
            }
            out.push(SearchMatch {
                path: rel.to_owned(),
                line: (idx + 1) as u32,
                column: (m.start() + 1) as u32,
                text: line.to_owned(),
            });
        }
    }
    false
}
