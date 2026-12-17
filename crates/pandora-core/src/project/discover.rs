use std::collections::{BTreeMap, HashSet};
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::service::ProjectService;
use crate::store::project::ProjectKind;
use crate::CoreError;

const GIT_TIMEOUT: Duration = Duration::from_secs(10);
const POLL_INTERVAL: Duration = Duration::from_millis(20);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiscoveredWorktree {
    pub path: String,
    pub branch: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorktreeGroup {
    pub root: String,
    pub worktrees: Vec<DiscoveredWorktree>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiscoveredWorktrees {
    pub groups: Vec<WorktreeGroup>,
}

impl ProjectService<'_> {
    pub fn discovered_worktrees(&self, project_id: i64) -> Result<DiscoveredWorktrees, CoreError> {
        let project = self.require_project(project_id)?;
        if project.kind == ProjectKind::Folder {
            return Ok(DiscoveredWorktrees { groups: Vec::new() });
        }
        let root = Path::new(&project.path);
        let output = git_worktree_porcelain(root)?;
        let known = self.store.list_all_orchestrator_worktrees()?;
        Ok(parse_worktree_porcelain(&output, root, &known))
    }
}

pub fn parse_worktree_porcelain(
    output: &str,
    main_root: &Path,
    known_paths: &[String],
) -> DiscoveredWorktrees {
    let mut excluded: HashSet<String> = known_paths.iter().map(|p| normalize_path(p)).collect();
    excluded.insert(normalize_path(&main_root.to_string_lossy()));

    let mut groups: BTreeMap<String, Vec<DiscoveredWorktree>> = BTreeMap::new();
    for (idx, block) in split_blocks(output).into_iter().enumerate() {
        if idx == 0 {
            continue;
        }
        let Some(entry) = parse_block(&block) else {
            continue;
        };
        if excluded.contains(&normalize_path(&entry.path)) {
            continue;
        }
        let parent = Path::new(&entry.path)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        groups.entry(parent).or_default().push(entry);
    }
    DiscoveredWorktrees {
        groups: groups
            .into_iter()
            .map(|(root, worktrees)| WorktreeGroup { root, worktrees })
            .collect(),
    }
}

fn split_blocks(output: &str) -> Vec<Vec<&str>> {
    let mut blocks = Vec::new();
    let mut current = Vec::new();
    for line in output.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            if !current.is_empty() {
                blocks.push(current);
                current = Vec::new();
            }
        } else {
            current.push(trimmed);
        }
    }
    if !current.is_empty() {
        blocks.push(current);
    }
    blocks
}

fn parse_block(lines: &[&str]) -> Option<DiscoveredWorktree> {
    let mut path: Option<String> = None;
    let mut branch: Option<String> = None;
    let mut detached = false;
    let mut bare = false;
    for line in lines {
        if let Some(p) = line.strip_prefix("worktree ") {
            path = Some(p.to_owned());
        } else if let Some(b) = line.strip_prefix("branch ") {
            let clean = b.strip_prefix("refs/heads/").unwrap_or(b);
            branch = Some(clean.to_owned());
        } else if *line == "detached" {
            detached = true;
        } else if *line == "bare" {
            bare = true;
        }
    }
    if bare {
        return None;
    }
    let path = path?;
    let branch = if detached {
        "(detached)".to_owned()
    } else {
        branch.unwrap_or_else(|| "(detached)".to_owned())
    };
    Some(DiscoveredWorktree { path, branch })
}

fn normalize_path(raw: &str) -> String {
    let stripped = raw.strip_prefix(r"\\?\").unwrap_or(raw);
    let unified = stripped.replace('/', "\\");
    let trimmed = unified.trim_end_matches('\\');
    if cfg!(windows) {
        trimmed.to_ascii_lowercase()
    } else {
        trimmed.to_owned()
    }
}

fn git_worktree_porcelain(dir: &Path) -> Result<String, CoreError> {
    let mut child = Command::new("git")
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(["worktree", "list", "--porcelain"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let out_handle = spawn_reader(child.stdout.take());
    let err_handle = spawn_reader(child.stderr.take());
    let status = wait_with_timeout(&mut child, GIT_TIMEOUT)?;
    let stdout = out_handle.join().unwrap_or_default();
    let stderr = err_handle.join().unwrap_or_default();
    if !status.success() {
        let msg = String::from_utf8_lossy(&stderr).trim().to_owned();
        return Err(CoreError::Git(if msg.is_empty() {
            format!("git worktree list failed with {status}")
        } else {
            msg
        }));
    }
    Ok(String::from_utf8_lossy(&stdout).into_owned())
}

fn spawn_reader<R: Read + Send + 'static>(pipe: Option<R>) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut reader) = pipe {
            let _ = reader.read_to_end(&mut buf);
        }
        buf
    })
}

fn wait_with_timeout(
    child: &mut std::process::Child,
    timeout: Duration,
) -> Result<std::process::ExitStatus, CoreError> {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait()? {
            Some(status) => return Ok(status),
            None if Instant::now() < deadline => std::thread::sleep(POLL_INTERVAL),
            None => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(CoreError::Git("git worktree list timed out".into()));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_porcelain_groups_excludes_main_and_known_and_marks_detached() {
        let porcelain = "\
worktree C:/repos/my-app
HEAD 1111111
branch refs/heads/main

worktree C:/wt-a/feat-one
HEAD 2222222
branch refs/heads/feat/one

worktree C:/wt-b/detached-one
HEAD 3333333
detached

worktree C:/wt-b/known-orch
HEAD 4444444
branch refs/heads/pandora/or1-known
";
        let known = vec![r"C:\wt-b\known-orch".to_owned()];
        let res = parse_worktree_porcelain(porcelain, Path::new(r"C:\repos\my-app"), &known);
        assert_eq!(
            res.groups,
            vec![
                WorktreeGroup {
                    root: "C:/wt-a".into(),
                    worktrees: vec![DiscoveredWorktree {
                        path: "C:/wt-a/feat-one".into(),
                        branch: "feat/one".into(),
                    }],
                },
                WorktreeGroup {
                    root: "C:/wt-b".into(),
                    worktrees: vec![DiscoveredWorktree {
                        path: "C:/wt-b/detached-one".into(),
                        branch: "(detached)".into(),
                    }],
                },
            ]
        );
    }
}
