use std::path::{Path, PathBuf};

use super::git::git;
use crate::CoreError;

pub fn repo_root(path: &Path) -> Result<PathBuf, CoreError> {
    if !path.is_dir() {
        return Err(CoreError::Invalid("path is not a directory".into()));
    }
    let out = git(path, &["rev-parse", "--show-toplevel"]).map_err(|_| {
        CoreError::Invalid(format!("Not a valid git repository: {}", path.display()))
    })?;
    if out.is_empty() {
        return Err(CoreError::Invalid(format!(
            "Not a valid git repository: {}",
            path.display()
        )));
    }
    Ok(PathBuf::from(out))
}

pub fn current_branch(root: &Path) -> Result<String, CoreError> {
    git(root, &["rev-parse", "--abbrev-ref", "HEAD"])
}

pub fn origin_url(root: &Path) -> Option<String> {
    let out = git(root, &["remote", "get-url", "origin"]).ok()?;
    let trimmed = out.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_owned())
    }
}

pub fn list_branches(root: &Path) -> Result<Vec<String>, CoreError> {
    let out = git(
        root,
        &["for-each-ref", "--format=%(refname:short)", "refs/heads"],
    )?;
    Ok(out
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(str::to_owned)
        .collect())
}

pub fn is_dirty(root: &Path) -> Result<bool, CoreError> {
    Ok(!git(root, &["status", "--porcelain"])?.is_empty())
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DiffEntry {
    pub file: String,
    pub add: u64,
    pub del: u64,
    pub untracked: bool,
}

pub fn list_files(root: &Path, limit: usize) -> Result<Vec<String>, CoreError> {
    let out = git(
        root,
        &["ls-files", "--cached", "--others", "--exclude-standard"],
    )?;
    Ok(out
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .take(limit)
        .map(str::to_owned)
        .collect())
}

pub fn diff_summary(root: &Path) -> Result<Vec<DiffEntry>, CoreError> {
    let numstat = git(root, &["diff", "--numstat", "HEAD"])?;
    let mut entries: Vec<DiffEntry> = numstat.lines().filter_map(parse_numstat_line).collect();
    let untracked = git(root, &["ls-files", "--others", "--exclude-standard"])?;
    for file in untracked.lines().map(str::trim).filter(|l| !l.is_empty()) {
        entries.push(DiffEntry {
            file: file.to_owned(),
            add: 0,
            del: 0,
            untracked: true,
        });
    }
    Ok(entries)
}

fn parse_numstat_line(line: &str) -> Option<DiffEntry> {
    let mut parts = line.splitn(3, '\t');
    let add = parts.next()?.parse::<u64>().unwrap_or(0);
    let del = parts.next()?.parse::<u64>().unwrap_or(0);
    let file = parts.next()?.trim();
    if file.is_empty() {
        return None;
    }
    Some(DiffEntry {
        file: file.to_owned(),
        add,
        del,
        untracked: false,
    })
}

pub fn default_branch(root: &Path) -> Result<String, CoreError> {
    if let Ok(sym) = git(
        root,
        &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
    ) {
        if let Some(branch) = sym.strip_prefix("origin/") {
            if !branch.is_empty() {
                return Ok(branch.to_owned());
            }
        } else if !sym.is_empty() {
            return Ok(sym);
        }
    }
    for candidate in ["main", "master"] {
        let ref_name = format!("refs/heads/{candidate}");
        if git(root, &["rev-parse", "--verify", "--quiet", &ref_name]).is_ok() {
            return Ok(candidate.to_owned());
        }
    }
    current_branch(root)
}

pub fn slugify(s: &str) -> String {
    let mut out = String::with_capacity(s.len().min(40));
    let mut prev_dash = true;
    for ch in s.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_lowercase() || lower.is_ascii_digit() {
            if out.len() >= 40 {
                break;
            }
            out.push(lower);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            if out.len() >= 40 {
                break;
            }
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.is_empty() {
        "orch".to_owned()
    } else {
        out
    }
}

pub fn validate_base_ref(root: &Path, base: &str) -> Result<(), CoreError> {
    if base.is_empty()
        || base.starts_with('-')
        || base.contains(char::is_whitespace)
        || base.contains("..")
    {
        return Err(CoreError::Invalid(format!("invalid base ref: {base}")));
    }
    let spec = format!("{base}^{{commit}}");
    git(root, &["rev-parse", "--verify", "--quiet", &spec])
        .map_err(|_| CoreError::Invalid(format!("base ref not found: {base}")))?;
    Ok(())
}

pub fn validate_branch_name(root: &Path, branch: &str) -> Result<(), CoreError> {
    if branch.is_empty()
        || branch.starts_with('-')
        || branch.contains(char::is_whitespace)
        || branch.contains("..")
        || branch.chars().any(char::is_control)
    {
        return Err(CoreError::Invalid(format!("invalid branch name: {branch}")));
    }
    git(root, &["check-ref-format", "--branch", branch])
        .map_err(|_| CoreError::Invalid(format!("invalid branch name: {branch}")))?;
    Ok(())
}

pub fn branch_exists(root: &Path, branch: &str) -> Result<bool, CoreError> {
    let ref_name = format!("refs/heads/{branch}");
    Ok(git(root, &["rev-parse", "--verify", "--quiet", &ref_name]).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEQ: AtomicU64 = AtomicU64::new(1);

    struct TempRepo(PathBuf);

    impl TempRepo {
        fn new() -> Self {
            let id = SEQ.fetch_add(1, Ordering::Relaxed);
            let dir =
                std::env::temp_dir().join(format!("pandora-repo-unit-{}-{id}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            run_git(&dir, &["init", "-b", "main"]);
            run_git(&dir, &["config", "user.name", "Test"]);
            run_git(&dir, &["config", "user.email", "test@example.com"]);
            std::fs::write(dir.join("README.md"), "hello\n").unwrap();
            run_git(&dir, &["add", "README.md"]);
            run_git(&dir, &["commit", "-m", "init"]);
            Self(dir)
        }
    }

    impl Drop for TempRepo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn run_git(dir: &Path, args: &[&str]) {
        let status = Command::new("git")
            .current_dir(dir)
            .env("GIT_TERMINAL_PROMPT", "0")
            .args(args)
            .status()
            .unwrap();
        assert!(status.success(), "git {args:?} failed");
    }

    #[test]
    fn slugify_handles_variants() {
        assert_eq!(slugify("Fitur ABC"), "fitur-abc");
        assert_eq!(slugify("  Hello___World!!  "), "hello-world");
        assert_eq!(slugify("../x"), "x");
        assert_eq!(slugify(""), "orch");
        assert_eq!(slugify("---"), "orch");
        let long = "a".repeat(50);
        assert_eq!(slugify(&long), "a".repeat(40));
        let edge = format!("{}-tail", "a".repeat(39));
        assert_eq!(slugify(&edge), "a".repeat(39));
    }

    #[test]
    fn validate_base_ref_rejects_bad_and_missing_refs() {
        let repo = TempRepo::new();
        assert!(validate_base_ref(&repo.0, "main").is_ok());
        assert!(validate_base_ref(&repo.0, "-x").is_err());
        assert!(validate_base_ref(&repo.0, "a..b").is_err());
        assert!(validate_base_ref(&repo.0, "a b").is_err());
        assert!(validate_base_ref(&repo.0, "").is_err());
        assert!(validate_base_ref(&repo.0, "does-not-exist").is_err());
    }

    #[test]
    fn list_branches_returns_local_branches() {
        let repo = TempRepo::new();
        run_git(&repo.0, &["branch", "fitur-a"]);
        let branches = list_branches(&repo.0).unwrap();
        assert!(branches.contains(&"main".to_owned()));
        assert!(branches.contains(&"fitur-a".to_owned()));
    }
}
