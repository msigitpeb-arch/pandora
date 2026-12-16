use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::git::git;
pub use super::orch_create::CreateOrchOptions;
use super::repo;
use crate::fs_ops::guard::{canonical_path, is_symlink_or_reparse};
use crate::store::orchestrator::Orchestrator;
use crate::store::project::{Project, ProjectKind};
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectInfo {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub kind: ProjectKind,
    pub created_at: i64,
    pub branch: String,
    pub dirty: bool,
    pub origin_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectBranches {
    pub branches: Vec<String>,
    pub current: String,
}

pub struct ProjectService<'a> {
    pub(super) store: &'a Store,
    pub(super) data_dir: &'a Path,
}

impl<'a> ProjectService<'a> {
    pub fn new(store: &'a Store, data_dir: &'a Path) -> Self {
        Self { store, data_dir }
    }

    pub fn add_project(&self, path: &Path) -> Result<Project, CoreError> {
        self.add_project_with_name(path, None)
    }

    pub fn add_project_with_name(
        &self,
        path: &Path,
        name: Option<&str>,
    ) -> Result<Project, CoreError> {
        self.add_project_with_kind(path, name, ProjectKind::Git)
    }

    pub fn add_project_with_kind(
        &self,
        path: &Path,
        name: Option<&str>,
        kind: ProjectKind,
    ) -> Result<Project, CoreError> {
        let target = match kind {
            ProjectKind::Git => repo::repo_root(path)?,
            ProjectKind::Folder => {
                if !path.is_dir() {
                    return Err(CoreError::Invalid("path is not a directory".into()));
                }
                path.to_path_buf()
            }
        };
        let canon = canonical_path(&target)?;
        let path_str = path_to_str(&canon)?;
        if self.store.get_project_by_path(path_str)?.is_some() {
            return Err(CoreError::Invalid("project already registered".into()));
        }
        let resolved_name = resolve_project_name(&canon, name)?;
        self.store
            .insert_project_with_kind(path_str, &resolved_name, kind)
    }

    pub fn list_projects(&self) -> Result<Vec<ProjectInfo>, CoreError> {
        let projects = self.store.list_projects()?;
        let mut out = Vec::with_capacity(projects.len());
        for p in projects {
            let (branch, dirty, origin_url) = match p.kind {
                ProjectKind::Folder => (String::new(), false, None),
                ProjectKind::Git => {
                    let root = Path::new(&p.path);
                    (
                        repo::current_branch(root)?,
                        repo::is_dirty(root)?,
                        repo::origin_url(root),
                    )
                }
            };
            out.push(ProjectInfo {
                id: p.id,
                path: p.path,
                name: p.name,
                kind: p.kind,
                created_at: p.created_at,
                branch,
                dirty,
                origin_url,
            });
        }
        Ok(out)
    }

    pub fn remove_project(&self, id: i64) -> Result<(), CoreError> {
        self.require_project(id)?;
        let has_worktrees = self
            .store
            .list_orchestrators(id)?
            .into_iter()
            .any(|o| o.worktree_path.is_some());
        if has_worktrees {
            return Err(CoreError::Invalid(
                "project still has orchestrators with worktrees".into(),
            ));
        }
        self.store.delete_project(id)?;
        Ok(())
    }

    pub fn list_branches(&self, project_id: i64) -> Result<ProjectBranches, CoreError> {
        let project = self.require_git_project(project_id)?;
        let root = Path::new(&project.path);
        let branches = repo::list_branches(root)?;
        let current = repo::current_branch(root)?;
        Ok(ProjectBranches { branches, current })
    }

    pub fn project_avatar(&self, project_id: i64) -> Option<String> {
        let project = self.store.get_project(project_id).ok().flatten()?;
        let origin = repo::origin_url(Path::new(&project.path))?;
        super::avatar::fetch_project_avatar(self.data_dir, Some(&origin))
    }

    pub fn list_orchestrators(&self, project_id: i64) -> Result<Vec<Orchestrator>, CoreError> {
        self.require_project(project_id)?;
        self.store.list_orchestrators(project_id)
    }

    pub fn remove_orchestrator(&self, id: i64, force: bool) -> Result<(), CoreError> {
        self.remove_orchestrator_with_project(id, force).map(|_| ())
    }

    pub fn remove_orchestrator_with_project(&self, id: i64, force: bool) -> Result<i64, CoreError> {
        let orch = self
            .store
            .get_orchestrator(id)?
            .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {id}")))?;
        let project = self.require_project(orch.project_id)?;
        if let Some(wt_str) = orch.worktree_path.as_deref() {
            remove_worktree(
                Path::new(&project.path),
                self.data_dir,
                Path::new(wt_str),
                wt_str,
                force,
            )?;
        }
        self.store.delete_orchestrator(id)?;
        Ok(orch.project_id)
    }

    pub fn worktree_of(&self, orchestrator_id: i64) -> Result<PathBuf, CoreError> {
        let orch = self
            .store
            .get_orchestrator(orchestrator_id)?
            .ok_or_else(|| {
                CoreError::Invalid(format!("no such orchestrator: {orchestrator_id}"))
            })?;
        let wt = orch
            .worktree_path
            .ok_or_else(|| CoreError::Invalid("orchestrator has no worktree".into()))?;
        Ok(PathBuf::from(wt))
    }

    pub fn worktree_files(&self, orchestrator_id: i64) -> Result<Vec<String>, CoreError> {
        let wt = self.worktree_of(orchestrator_id)?;
        repo::list_files(&wt, 500)
    }

    pub fn worktree_diff(&self, orchestrator_id: i64) -> Result<Vec<repo::DiffEntry>, CoreError> {
        let wt = self.worktree_of(orchestrator_id)?;
        repo::diff_summary(&wt)
    }

    pub(super) fn require_project(&self, id: i64) -> Result<Project, CoreError> {
        self.store
            .get_project(id)?
            .ok_or_else(|| CoreError::Invalid(format!("no such project: {id}")))
    }

    pub(super) fn require_git_project(&self, id: i64) -> Result<Project, CoreError> {
        let project = self.require_project(id)?;
        if project.kind == ProjectKind::Folder {
            return Err(CoreError::Invalid(
                "project is a folder, not a git repository".into(),
            ));
        }
        Ok(project)
    }
}

fn resolve_project_name(canon: &Path, name: Option<&str>) -> Result<String, CoreError> {
    match name {
        Some(n) => {
            let trimmed = n.trim();
            if trimmed.is_empty() {
                return Err(CoreError::Invalid("project name must not be empty".into()));
            }
            Ok(trimmed.to_owned())
        }
        None => canon
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| !n.is_empty())
            .map(str::to_owned)
            .ok_or_else(|| CoreError::Invalid("cannot determine project name".into())),
    }
}

fn remove_worktree(
    project_root: &Path,
    data_dir: &Path,
    wt_path: &Path,
    wt_str: &str,
    force: bool,
) -> Result<(), CoreError> {
    if !wt_path.exists() {
        let _ = git(project_root, &["worktree", "prune"]);
        return Ok(());
    }
    if !wt_path.join(".git").exists() {
        return cleanup_broken_worktree(project_root, data_dir, wt_path);
    }
    if !force {
        match repo::is_dirty(wt_path) {
            Ok(true) => {
                return Err(CoreError::Invalid(
                    "worktree has uncommitted changes".into(),
                ));
            }
            Ok(false) => {}
            Err(CoreError::Git(msg)) if is_not_git_worktree_err(&msg) => {
                return cleanup_broken_worktree(project_root, data_dir, wt_path);
            }
            Err(err) => return Err(err),
        }
    }
    let args = if force {
        &["worktree", "remove", "--force", wt_str][..]
    } else {
        &["worktree", "remove", wt_str][..]
    };
    match git(project_root, args) {
        Ok(_) => Ok(()),
        Err(CoreError::Git(msg))
            if is_not_git_worktree_err(&msg) || !wt_path.join(".git").exists() =>
        {
            cleanup_broken_worktree(project_root, data_dir, wt_path)
        }
        Err(err) => Err(err),
    }
}

fn cleanup_broken_worktree(
    project_root: &Path,
    data_dir: &Path,
    wt_path: &Path,
) -> Result<(), CoreError> {
    git(project_root, &["worktree", "prune"])?;
    if !wt_path.exists() {
        return Ok(());
    }
    let safe_wt_path = validate_worktree_delete_path(data_dir, wt_path)?;
    std::fs::remove_dir_all(&safe_wt_path)?;
    Ok(())
}

fn validate_worktree_delete_path(data_dir: &Path, wt_path: &Path) -> Result<PathBuf, CoreError> {
    if wt_path
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err(CoreError::Invalid(
            "refusing to delete worktree path with parent traversal".into(),
        ));
    }
    let worktrees_root = canonical_path(&data_dir.join("worktrees")).map_err(|_| {
        CoreError::Invalid("refusing to delete path outside data_dir/worktrees".into())
    })?;
    let meta = std::fs::symlink_metadata(wt_path)?;
    if is_symlink_or_reparse(&meta) {
        return Err(CoreError::Invalid(
            "refusing to delete symlink worktree path".into(),
        ));
    }
    if !meta.is_dir() {
        return Err(CoreError::Invalid(
            "refusing to delete non-directory worktree path".into(),
        ));
    }
    let wt_canon = canonical_path(wt_path)?;
    if wt_canon == worktrees_root || !wt_canon.starts_with(&worktrees_root) {
        return Err(CoreError::Invalid(
            "refusing to delete path outside data_dir/worktrees".into(),
        ));
    }
    Ok(wt_canon)
}

fn is_not_git_worktree_err(msg: &str) -> bool {
    let lower = msg.to_ascii_lowercase();
    lower.contains("not a git repository") || lower.contains("is not a working tree")
}

pub(super) fn path_to_str(path: &Path) -> Result<&str, CoreError> {
    path.to_str()
        .ok_or_else(|| CoreError::Invalid("non-utf8 path".into()))
}
