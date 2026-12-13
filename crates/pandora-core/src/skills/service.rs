use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::fs_ops::{
    agent_skill_target, copy_dir_no_symlinks, is_valid_skill_dir, list_skill_dirs,
    remove_target_dir,
};
use super::hash::hash_dir;
use super::manifest;
use crate::agents::Registry;
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SkillState {
    NotInstalled,
    Installed,
    Outdated,
    Modified,
    Foreign,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SkillInfo {
    pub name: String,
    pub hash: String,
    pub agents: BTreeMap<String, SkillState>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SkillConflict {
    pub agent: String,
    pub state: SkillState,
    pub target: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstallReport {
    pub installed: Vec<String>,
    pub conflicts: Vec<SkillConflict>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UninstallReport {
    pub uninstalled: Vec<String>,
    pub conflicts: Vec<SkillConflict>,
}

pub fn validate_skill_name(name: &str) -> Result<(), CoreError> {
    if name.is_empty() || name.starts_with('.') {
        return Err(CoreError::Invalid(format!("invalid skill name: '{name}'")));
    }
    let valid = name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if !valid {
        return Err(CoreError::Invalid(format!("invalid skill name: '{name}'")));
    }
    Ok(())
}

pub fn resolve_source_dir(store: &Store, data_dir: &Path) -> Result<PathBuf, CoreError> {
    if let Some(Value::String(s)) = store.get_setting("skills.source_dir")? {
        if !s.trim().is_empty() {
            return Ok(PathBuf::from(s));
        }
    }
    Ok(data_dir.join("skills"))
}

pub fn list(
    source_dir: &Path,
    registry: &Registry,
    home: &Path,
    store: &Store,
) -> Result<Vec<SkillInfo>, CoreError> {
    let mut skills = Vec::new();
    for (name, path) in list_skill_dirs(source_dir)? {
        let hash = hash_dir(&path)?;
        let agents = collect_agent_states(&name, &hash, registry, home, store)?;
        skills.push(SkillInfo { name, hash, agents });
    }
    Ok(skills)
}

pub fn install(
    source_dir: &Path,
    skill: &str,
    agent_ids: &[String],
    force: bool,
    registry: &Registry,
    home: &Path,
    store: &Store,
) -> Result<InstallReport, CoreError> {
    validate_skill_name(skill)?;
    let src = source_dir.join(skill);
    if !is_valid_skill_dir(&src) {
        return Err(CoreError::Invalid(format!("skill '{skill}' not found")));
    }
    let targets = resolve_targets(skill, agent_ids, registry, home)?;
    let src_hash = hash_dir(&src)?;
    let mut report = InstallReport {
        installed: Vec::new(),
        conflicts: Vec::new(),
    };
    for (agent, target) in targets {
        match install_one(&src, &src_hash, skill, &agent, &target, force, store)? {
            Some(conflict) => report.conflicts.push(conflict),
            None => report.installed.push(agent),
        }
    }
    Ok(report)
}

pub fn uninstall(
    skill: &str,
    agent_ids: &[String],
    force: bool,
    registry: &Registry,
    home: &Path,
    store: &Store,
) -> Result<UninstallReport, CoreError> {
    validate_skill_name(skill)?;
    let targets = resolve_targets(skill, agent_ids, registry, home)?;
    let mut report = UninstallReport {
        uninstalled: Vec::new(),
        conflicts: Vec::new(),
    };
    for (agent, target) in targets {
        match uninstall_one(skill, &agent, &target, force, store)? {
            Some(conflict) => report.conflicts.push(conflict),
            None => report.uninstalled.push(agent),
        }
    }
    Ok(report)
}

fn collect_agent_states(
    skill: &str,
    source_hash: &str,
    registry: &Registry,
    home: &Path,
    store: &Store,
) -> Result<BTreeMap<String, SkillState>, CoreError> {
    let mut states = BTreeMap::new();
    for spec in registry.list() {
        if spec.skills.is_none() {
            continue;
        }
        let target = agent_skill_target(spec, skill, home)?;
        let state = compute_state(skill, &spec.id, source_hash, &target, store)?;
        states.insert(spec.id.clone(), state);
    }
    Ok(states)
}

fn resolve_targets(
    skill: &str,
    agent_ids: &[String],
    registry: &Registry,
    home: &Path,
) -> Result<Vec<(String, PathBuf)>, CoreError> {
    let mut targets = Vec::with_capacity(agent_ids.len());
    for id in agent_ids {
        let spec = registry
            .get(id)
            .ok_or_else(|| CoreError::Invalid(format!("unknown agent: '{id}'")))?;
        let target = agent_skill_target(spec, skill, home)?;
        targets.push((id.clone(), target));
    }
    Ok(targets)
}

fn install_one(
    src: &Path,
    src_hash: &str,
    skill: &str,
    agent: &str,
    target: &Path,
    force: bool,
    store: &Store,
) -> Result<Option<SkillConflict>, CoreError> {
    let state = compute_state(skill, agent, src_hash, target, store)?;
    match state {
        SkillState::Modified | SkillState::Foreign if !force => {
            return Ok(Some(SkillConflict {
                agent: agent.to_owned(),
                state,
                target: target.to_path_buf(),
            }));
        }
        SkillState::NotInstalled => {}
        _ => remove_target_dir(target)?,
    }
    copy_dir_no_symlinks(src, target)?;
    manifest::put(store, skill, agent, &target.to_string_lossy(), src_hash)?;
    Ok(None)
}

fn uninstall_one(
    skill: &str,
    agent: &str,
    target: &Path,
    force: bool,
    store: &Store,
) -> Result<Option<SkillConflict>, CoreError> {
    if !target.exists() {
        manifest::delete(store, skill, agent)?;
        return Ok(None);
    }
    let conflict_state = match manifest::get(store, skill, agent)? {
        Some(m) if hash_dir(target)? == m.hash => None,
        Some(_) => Some(SkillState::Modified),
        None => Some(SkillState::Foreign),
    };
    if let Some(state) = conflict_state {
        if !force {
            return Ok(Some(SkillConflict {
                agent: agent.to_owned(),
                state,
                target: target.to_path_buf(),
            }));
        }
    }
    remove_target_dir(target)?;
    manifest::delete(store, skill, agent)?;
    Ok(None)
}

fn compute_state(
    skill: &str,
    agent: &str,
    source_hash: &str,
    target: &Path,
    store: &Store,
) -> Result<SkillState, CoreError> {
    if !target.exists() {
        return Ok(SkillState::NotInstalled);
    }
    let Some(record) = manifest::get(store, skill, agent)? else {
        return Ok(SkillState::Foreign);
    };
    let target_hash = hash_dir(target)?;
    if target_hash != record.hash {
        Ok(SkillState::Modified)
    } else if record.hash == source_hash {
        Ok(SkillState::Installed)
    } else {
        Ok(SkillState::Outdated)
    }
}
