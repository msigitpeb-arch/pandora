use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::git::git;
use super::repo;
use crate::store::orchestrator::{NewOrchestrator, Orchestrator};
use crate::store::project::Project;
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectInfo {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub created_at: i64,
    pub branch: String,
    pub dirty: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectBranches {
    pub branches: Vec<String>,
    pub current: String,
}

pub struct ProjectService<'a> {
    pub(super) store: &'a Store,
    data_dir: &'a Path,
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
        let root = repo::repo_root(path)?;
        let canon = canonical_path(&root)?;
        let path_str = path_to_str(&canon)?;
        if self.store.get_project_by_path(path_str)?.is_some() {
            return Err(CoreError::Invalid("project already registered".into()));
        }
        let resolved_name = match name {
            Some(n) => {
                let trimmed = n.trim();
                if trimmed.is_empty() {
                    return Err(CoreError::Invalid("project name must not be empty".into()));
                }
                trimmed.to_owned()
            }
            None => canon
                .file_name()
                .and_then(|n| n.to_str())
                .filter(|n| !n.is_empty())
                .ok_or_else(|| CoreError::Invalid("cannot determine project name".into()))?
                .to_owned(),
        };
        self.store.insert_project(path_str, &resolved_name)
    }

    pub fn list_projects(&self) -> Result<Vec<ProjectInfo>, CoreError> {
        let projects = self.store.list_projects()?;
        let mut out = Vec::with_capacity(projects.len());
        for p in projects {
            let root = Path::new(&p.path);
            let branch = repo::current_branch(root)?;
            let dirty = repo::is_dirty(root)?;
            out.push(ProjectInfo {
                id: p.id,
                path: p.path,
                name: p.name,
                created_at: p.created_at,
                branch,
                dirty,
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
        let project = self.require_project(project_id)?;
        let root = Path::new(&project.path);
        let branches = repo::list_branches(root)?;
        let current = repo::current_branch(root)?;
        Ok(ProjectBranches { branches, current })
    }

    pub fn create_orchestrator(
        &self,
        project_id: i64,
        agent: &str,
        title: &str,
        base: Option<&str>,
    ) -> Result<Orchestrator, CoreError> {
        if agent.trim().is_empty() {
            return Err(CoreError::Invalid("agent must not be empty".into()));
        }
        let project = self.require_project(project_id)?;
        let project_root = PathBuf::from(&project.path);
        let base_ref = resolve_base(&project_root, base)?;
        let number = self.store.max_orchestrator_number(project_id)? + 1;
        let slug = repo::slugify(title);
        let branch = format!("pandora/or{number}-{slug}");
        let wt_dir = self.worktree_dir(&project, number, &slug)?;
        self.add_worktree_and_save(
            &project_root,
            &wt_dir,
            &base_ref,
            OrchWorktree {
                project_id,
                number,
                slug: &slug,
                agent,
                branch: &branch,
            },
        )
    }

    fn add_worktree_and_save(
        &self,
        project_root: &Path,
        wt_dir: &Path,
        base_ref: &str,
        spec: OrchWorktree<'_>,
    ) -> Result<Orchestrator, CoreError> {
        let wt_str = path_to_str(wt_dir)?;
        git(
            project_root,
            &["worktree", "add", "-b", spec.branch, wt_str, base_ref],
        )?;
        match self.insert_with_canon_wt(wt_dir, &spec) {
            Ok(orch) => Ok(orch),
            Err(err) => {
                rollback_worktree(project_root, wt_str, spec.branch);
                Err(err)
            }
        }
    }

    fn insert_with_canon_wt(
        &self,
        wt_dir: &Path,
        spec: &OrchWorktree<'_>,
    ) -> Result<Orchestrator, CoreError> {
        let canon_wt = canonical_path(wt_dir)?;
        let canon_str = path_to_str(&canon_wt)?;
        self.store.insert_orchestrator(NewOrchestrator {
            project_id: spec.project_id,
            number: spec.number,
            slug: Some(spec.slug),
            agent: spec.agent,
            worktree_path: Some(canon_str),
            branch: Some(spec.branch),
        })
    }

    pub fn list_orchestrators(&self, project_id: i64) -> Result<Vec<Orchestrator>, CoreError> {
        self.require_project(project_id)?;
        self.store.list_orchestrators(project_id)
    }

    pub fn remove_orchestrator(&self, id: i64, force: bool) -> Result<(), CoreError> {
        let orch = self
            .store
            .get_orchestrator(id)?
            .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {id}")))?;
        let project = self.require_project(orch.project_id)?;
        if let Some(wt_str) = orch.worktree_path.as_deref() {
            remove_worktree(Path::new(&project.path), Path::new(wt_str), wt_str, force)?;
        }
        self.store.delete_orchestrator(id)?;
        Ok(())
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

    fn worktree_dir(
        &self,
        project: &Project,
        number: i64,
        slug: &str,
    ) -> Result<PathBuf, CoreError> {
        let project_slug = repo::slugify(&project.name);
        let dir = self
            .data_dir
            .join("worktrees")
            .join(format!("{project_slug}-{}", project.id))
            .join(format!("or{number}-{slug}"));
        if let Some(parent) = dir.parent() {
            std::fs::create_dir_all(parent)?;
        }
        Ok(dir)
    }
}

fn remove_worktree(
    project_root: &Path,
    wt_path: &Path,
    wt_str: &str,
    force: bool,
) -> Result<(), CoreError> {
    if !wt_path.exists() {
        return Ok(());
    }
    if !force && repo::is_dirty(wt_path)? {
        return Err(CoreError::Invalid(
            "worktree has uncommitted changes".into(),
        ));
    }
    if force {
        git(project_root, &["worktree", "remove", "--force", wt_str])?;
    } else {
        git(project_root, &["worktree", "remove", wt_str])?;
    }
    Ok(())
}

fn canonical_path(path: &Path) -> Result<PathBuf, CoreError> {
    let canon = std::fs::canonicalize(path)?;
    #[cfg(windows)]
    {
        if let Some(s) = canon.to_str() {
            if let Some(stripped) = s.strip_prefix(r"\\?\") {
                if stripped.as_bytes().get(1) == Some(&b':') {
                    return Ok(PathBuf::from(stripped));
                }
            }
        }
    }
    Ok(canon)
}

struct OrchWorktree<'a> {
    project_id: i64,
    number: i64,
    slug: &'a str,
    agent: &'a str,
    branch: &'a str,
}

fn resolve_base(project_root: &Path, base: Option<&str>) -> Result<String, CoreError> {
    match base {
        Some(b) => {
            repo::validate_base_ref(project_root, b)?;
            Ok(b.to_owned())
        }
        None => repo::default_branch(project_root),
    }
}

fn rollback_worktree(project_root: &Path, wt_str: &str, branch: &str) {
    if let Err(err) = git(project_root, &["worktree", "remove", "--force", wt_str]) {
        tracing::warn!(error = %err, worktree = wt_str, "failed to remove worktree during rollback");
    }
    if let Err(err) = git(project_root, &["branch", "-D", branch]) {
        tracing::warn!(error = %err, branch, "failed to delete branch during rollback");
    }
}

fn path_to_str(path: &Path) -> Result<&str, CoreError> {
    path.to_str()
        .ok_or_else(|| CoreError::Invalid("non-utf8 path".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn init_repo(root: &Path) -> (PathBuf, PathBuf) {
        let repo = root.join("repo");
        let data = root.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&data).unwrap();
        git(&repo, &["init", "-b", "main"]).unwrap();
        git(&repo, &["config", "user.name", "Test"]).unwrap();
        git(&repo, &["config", "user.email", "test@example.com"]).unwrap();
        std::fs::write(repo.join("README.md"), "init\n").unwrap();
        git(&repo, &["add", "README.md"]).unwrap();
        git(&repo, &["commit", "-m", "init"]).unwrap();
        (repo, data)
    }

    fn inject_orch_insert_failure(store: &Store) {
        store
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER fail_orch_insert BEFORE INSERT ON orchestrator
                 BEGIN SELECT RAISE(ABORT, 'injected insert failure'); END;",
            )
            .unwrap();
    }

    #[test]
    fn create_orchestrator_rolls_back_worktree_and_branch_on_insert_error() {
        let root = std::env::temp_dir().join(format!("pandora-svc-rb-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (repo, data) = init_repo(&root);
        let store = Store::open_in_memory().unwrap();
        let svc = ProjectService::new(&store, &data);
        let project = svc.add_project(&repo).unwrap();
        inject_orch_insert_failure(&store);

        let err = svc
            .create_orchestrator(project.id, "claude", "Rollback Test", None)
            .unwrap_err();
        assert!(err.to_string().contains("injected insert failure"));
        assert!(
            git(&repo, &["branch", "--list", "pandora/or1-rollback-test"])
                .unwrap()
                .is_empty()
        );
        let wt_dir = data
            .join("worktrees")
            .join("repo-1")
            .join("or1-rollback-test");
        assert!(!wt_dir.exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
