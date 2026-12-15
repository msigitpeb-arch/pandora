use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaneStatus {
    Running,
    Exited { code: Option<i32> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PaneInfo {
    pub id: u64,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub cols: u16,
    pub rows: u16,
    pub status: PaneStatus,
}

pub(crate) fn path_in_dir(cwd: &std::path::Path, dir: &std::path::Path) -> bool {
    let cwd_norm = normalize_dir_key(cwd);
    let dir_norm = normalize_dir_key(dir);
    if cwd_norm.is_empty() || dir_norm.is_empty() {
        return false;
    }
    cwd_norm == dir_norm
        || cwd_norm
            .strip_prefix(&dir_norm)
            .is_some_and(|rest| rest.starts_with('/'))
}

fn normalize_dir_key(path: &std::path::Path) -> String {
    let raw = path.to_string_lossy();
    #[cfg(windows)]
    let trimmed = {
        let stripped = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
        stripped.replace('\\', "/")
    };
    #[cfg(not(windows))]
    let trimmed = raw.replace('\\', "/");
    let cleaned = trimmed.trim_end_matches('/');
    #[cfg(windows)]
    {
        cleaned.to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        cleaned.to_owned()
    }
}
