use std::path::{Component, Path, PathBuf};

use super::service::validate_skill_name;
use crate::agents::AgentSpec;
use crate::CoreError;

pub(super) fn agent_skill_target(
    spec: &AgentSpec,
    skill: &str,
    home: &Path,
) -> Result<PathBuf, CoreError> {
    validate_skill_name(skill)?;
    let skills = spec.skills.as_ref().ok_or_else(|| {
        CoreError::Invalid(format!("agent '{}' does not support skills", spec.id))
    })?;
    let user_dir = expand_tilde(&skills.user_dir, home);
    let target = user_dir.join(skill);
    if target.components().any(|c| c == Component::ParentDir)
        || !target.starts_with(&user_dir)
        || target == user_dir
    {
        return Err(CoreError::Invalid(format!(
            "skill target escapes agent user_dir: {}",
            target.display()
        )));
    }
    Ok(target)
}

pub(super) fn list_skill_dirs(source_dir: &Path) -> Result<Vec<(String, PathBuf)>, CoreError> {
    if !source_dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut dirs = Vec::new();
    for entry in std::fs::read_dir(source_dir)? {
        let entry = entry?;
        let ft = entry.file_type()?;
        if ft.is_symlink() || !ft.is_dir() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let path = entry.path();
        if validate_skill_name(&name).is_err() || !is_valid_skill_dir(&path) {
            continue;
        }
        dirs.push((name, path));
    }
    dirs.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(dirs)
}

pub(super) fn is_valid_skill_dir(dir: &Path) -> bool {
    dir.is_dir() && dir.join("SKILL.md").is_file()
}

pub(super) fn copy_dir_no_symlinks(src: &Path, dst: &Path) -> Result<(), CoreError> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ft = entry.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        let to = dst.join(entry.file_name());
        if ft.is_dir() {
            copy_dir_no_symlinks(&entry.path(), &to)?;
        } else if ft.is_file() {
            std::fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

pub(super) fn remove_target_dir(target: &Path) -> Result<(), CoreError> {
    if target.exists() {
        std::fs::remove_dir_all(target)?;
    }
    Ok(())
}

fn expand_tilde(raw: &str, home: &Path) -> PathBuf {
    if raw == "~" {
        return home.to_path_buf();
    }
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        return home.join(rest);
    }
    PathBuf::from(raw)
}
