use std::path::{Path, PathBuf};

use super::git::git;
use crate::CoreError;

pub fn ensure_pandora_excluded(worktree: &Path) -> Result<(), CoreError> {
    // Folder projects are not git checkouts, so there is nothing to exclude from.
    if !worktree.join(".git").exists() {
        return Ok(());
    }
    let raw = git(worktree, &["rev-parse", "--git-path", "info/exclude"])?;
    let exclude_path = if Path::new(&raw).is_absolute() {
        PathBuf::from(raw)
    } else {
        worktree.join(raw)
    };
    if let Some(parent) = exclude_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut content = if exclude_path.exists() {
        std::fs::read_to_string(&exclude_path)?
    } else {
        String::new()
    };
    if content.lines().any(|line| line.trim() == ".pandora/") {
        return Ok(());
    }
    if !content.is_empty() && !content.ends_with('\n') {
        content.push('\n');
    }
    content.push_str(".pandora/\n");
    std::fs::write(&exclude_path, content)?;
    Ok(())
}
