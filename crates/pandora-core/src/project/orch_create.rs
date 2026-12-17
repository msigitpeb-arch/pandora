use std::path::{Path, PathBuf};

use super::git::git;
use super::repo;
use super::service::{path_to_str, ProjectService};
use crate::fs_ops::guard::canonical_path;
use crate::store::orchestrator::{NewOrchestrator, Orchestrator, NO_AGENT};
use crate::store::project::{Project, ProjectKind};
use crate::CoreError;

#[derive(Debug, Default, Clone, Copy)]
pub struct CreateOrchOptions<'a> {
    pub project_id: i64,
    pub parent_id: Option<i64>,
    pub agent: Option<&'a str>,
    pub title: &'a str,
    pub name: Option<&'a str>,
    pub branch: Option<&'a str>,
    pub base: Option<&'a str>,
}

struct OrchWorktree<'a> {
    project_id: i64,
    number: i64,
    slug: &'a str,
    agent: &'a str,
    branch: &'a str,
}

impl<'a> ProjectService<'a> {
    pub fn create_orchestrator(
        &self,
        project_id: i64,
        agent: &str,
        title: &str,
        base: Option<&str>,
    ) -> Result<Orchestrator, CoreError> {
        self.create_orchestrator_with(CreateOrchOptions {
            project_id,
            parent_id: None,
            agent: Some(agent),
            title,
            name: None,
            branch: None,
            base,
        })
    }

    pub fn create_orchestrator_with(
        &self,
        opts: CreateOrchOptions<'_>,
    ) -> Result<Orchestrator, CoreError> {
        let agent = normalize_agent(opts.agent);
        let project = self.require_project(opts.project_id)?;
        if let Some(parent_id) = opts.parent_id {
            return self.create_child_orchestrator(opts.project_id, parent_id, agent, opts);
        }
        if project.kind == ProjectKind::Folder {
            return self.folder_orchestrator(&project, agent, opts);
        }
        let project_root = PathBuf::from(&project.path);
        let base_ref = resolve_base(&project_root, opts.base)?;
        let number = self.store.max_orchestrator_number(opts.project_id)? + 1;
        let slug_src = opts
            .name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(opts.title);
        let slug = repo::slugify(slug_src);
        let branch = resolve_orch_branch(&project_root, number, &slug, opts.branch)?;
        let wt_dir = self.worktree_dir(&project, number, &slug)?;
        self.add_worktree_and_save(
            &project_root,
            &wt_dir,
            &base_ref,
            OrchWorktree {
                project_id: opts.project_id,
                number,
                slug: &slug,
                agent,
                branch: &branch,
            },
        )
    }

    fn create_child_orchestrator(
        &self,
        project_id: i64,
        parent_id: i64,
        agent: &str,
        opts: CreateOrchOptions<'_>,
    ) -> Result<Orchestrator, CoreError> {
        let parent = self.store.get_orchestrator(parent_id)?.ok_or_else(|| {
            CoreError::Invalid(format!("no such parent orchestrator: {parent_id}"))
        })?;
        if parent.parent_id.is_some() {
            return Err(CoreError::Invalid(
                "parent orchestrator must be a root".into(),
            ));
        }
        if parent.project_id != project_id {
            return Err(CoreError::Invalid(
                "parent orchestrator belongs to a different project".into(),
            ));
        }
        let number = self.store.max_orchestrator_number(project_id)? + 1;
        let slug = optional_slug(opts.name, opts.title);
        self.store.insert_orchestrator_with_parent(
            NewOrchestrator {
                project_id,
                number,
                slug: slug.as_deref(),
                agent,
                worktree_path: parent.worktree_path.as_deref(),
                branch: parent.branch.as_deref(),
            },
            Some(parent_id),
        )
    }

    fn folder_orchestrator(
        &self,
        project: &Project,
        agent: &str,
        opts: CreateOrchOptions<'_>,
    ) -> Result<Orchestrator, CoreError> {
        let number = self.store.max_orchestrator_number(project.id)? + 1;
        let slug = optional_slug(opts.name, opts.title);
        self.store.insert_orchestrator(NewOrchestrator {
            project_id: project.id,
            number,
            slug: slug.as_deref(),
            agent,
            worktree_path: Some(&project.path),
            branch: None,
        })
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

fn optional_slug(name: Option<&str>, title: &str) -> Option<String> {
    let src = name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(title)
        .trim();
    if src.is_empty() {
        None
    } else {
        Some(repo::slugify(src))
    }
}

fn normalize_agent(agent: Option<&str>) -> &str {
    match agent.map(str::trim).filter(|s| !s.is_empty()) {
        Some(a) => a,
        None => NO_AGENT,
    }
}

fn resolve_orch_branch(
    project_root: &Path,
    number: i64,
    slug: &str,
    custom: Option<&str>,
) -> Result<String, CoreError> {
    match custom {
        Some(b) => {
            repo::validate_branch_name(project_root, b)?;
            if repo::branch_exists(project_root, b)? {
                return Err(CoreError::Invalid(format!("branch already exists: {b}")));
            }
            Ok(b.to_owned())
        }
        None => Ok(format!("pandora/or{number}-{slug}")),
    }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Store;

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
