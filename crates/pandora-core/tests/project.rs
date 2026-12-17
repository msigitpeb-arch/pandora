use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};

use pandora_core::project::ProjectService;
use pandora_core::store::project::ProjectKind;
use pandora_core::store::Store;

static SEQ: AtomicU64 = AtomicU64::new(1);

struct TempWorkspace {
    root: PathBuf,
    repo: PathBuf,
    data_dir: PathBuf,
}

impl TempWorkspace {
    fn new(label: &str) -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "pandora-proj-test-{label}-{}-{id}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let repo = root.join("my-repo");
        let data_dir = root.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&data_dir).unwrap();
        git(&repo, &["init", "-b", "main"]);
        git(&repo, &["config", "user.name", "Test"]);
        git(&repo, &["config", "user.email", "test@example.com"]);
        std::fs::write(repo.join("README.md"), "init\n").unwrap();
        git(&repo, &["add", "README.md"]);
        git(&repo, &["commit", "-m", "initial"]);
        Self {
            root,
            repo,
            data_dir,
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

#[test]
fn add_list_dirty_and_duplicate_project() {
    let ws = TempWorkspace::new("add-list");
    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &ws.data_dir);

    let project = svc.add_project(&ws.repo).unwrap();
    assert_eq!(project.name, "my-repo");

    let list = svc.list_projects().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].branch, "main");
    assert!(!list[0].dirty);
    assert_eq!(list[0].origin_url, None);

    git(
        &ws.repo,
        &[
            "remote",
            "add",
            "origin",
            "https://github.com/octocat/Hello-World.git",
        ],
    );
    let list = svc.list_projects().unwrap();
    assert_eq!(
        list[0].origin_url.as_deref(),
        Some("https://github.com/octocat/Hello-World.git")
    );

    std::fs::write(ws.repo.join("untracked.txt"), "dirty\n").unwrap();
    let list = svc.list_projects().unwrap();
    assert!(list[0].dirty);

    assert!(svc.add_project(&ws.repo).is_err());
}

#[test]
fn orchestrators_get_isolated_worktrees_and_branches() {
    let ws = TempWorkspace::new("orch-isolated");
    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &ws.data_dir);
    let project = svc.add_project(&ws.repo).unwrap();

    let o1 = svc
        .create_orchestrator(project.id, "claude", "Fitur ABC", None)
        .unwrap();
    let o2 = svc
        .create_orchestrator(project.id, "codex", "Fitur DCG", None)
        .unwrap();

    assert_eq!(o1.branch.as_deref(), Some("pandora/or1-fitur-abc"));
    assert_eq!(o2.branch.as_deref(), Some("pandora/or2-fitur-dcg"));

    let wt1 = PathBuf::from(o1.worktree_path.as_ref().unwrap());
    let wt2 = PathBuf::from(o2.worktree_path.as_ref().unwrap());
    assert_ne!(wt1, wt2);
    assert!(wt1.is_dir());
    assert!(wt2.is_dir());

    std::fs::write(wt1.join("only_in_one.txt"), "hello\n").unwrap();
    assert!(!wt2.join("only_in_one.txt").exists());
    assert!(!ws.repo.join("only_in_one.txt").exists());
}

#[test]
fn remove_orchestrator_respects_dirty_and_preserves_branch() {
    let ws = TempWorkspace::new("orch-remove");
    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &ws.data_dir);
    let project = svc.add_project(&ws.repo).unwrap();

    let o1 = svc
        .create_orchestrator(project.id, "claude", "Fitur ABC", None)
        .unwrap();
    let wt1 = PathBuf::from(o1.worktree_path.as_ref().unwrap());
    let branch1 = o1.branch.clone().unwrap();

    let main_log_before = git(&ws.repo, &["log", "--oneline", "main"]);
    std::fs::write(wt1.join("dirty.txt"), "changes\n").unwrap();

    assert!(svc.remove_orchestrator(o1.id, false).is_err());
    assert!(wt1.exists());

    svc.remove_orchestrator(o1.id, true).unwrap();
    assert!(!wt1.exists());

    let branch_exists = git(&ws.repo, &["branch", "--list", &branch1]);
    assert!(!branch_exists.is_empty());

    let main_log_after = git(&ws.repo, &["log", "--oneline", "main"]);
    assert_eq!(main_log_before, main_log_after);
}

#[test]
fn remove_project_with_orchestrator_keeps_worktree_on_disk() {
    let ws = TempWorkspace::new("remove-guard");
    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &ws.data_dir);
    let project = svc.add_project(&ws.repo).unwrap();

    let o1 = svc
        .create_orchestrator(project.id, "claude", "Fitur ABC", None)
        .unwrap();
    svc.remove_project(project.id).unwrap();

    assert!(svc.list_projects().unwrap().is_empty());
    assert!(store.get_orchestrator(o1.id).unwrap().is_none());
    assert!(std::path::Path::new(o1.worktree_path.as_deref().unwrap()).exists());
}

#[test]
fn folder_orchestrator_creates_new_root_each_time_and_never_deletes_folder() {
    let ws = TempWorkspace::new("folder-orch");
    let folder = ws.root.join("plain-folder");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("keep.txt"), "x").unwrap();
    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &ws.data_dir);
    let project = svc
        .add_project_with_kind(&folder, None, ProjectKind::Folder)
        .unwrap();

    let o1 = svc
        .create_orchestrator(project.id, "claude", "A", None)
        .unwrap();
    let o2 = svc
        .create_orchestrator(project.id, "agy", "B", None)
        .unwrap();
    assert_ne!(o1.id, o2.id);
    assert_eq!(o1.parent_id, None);
    assert_eq!(o2.parent_id, None);
    assert_eq!(o1.worktree_path.as_deref(), Some(project.path.as_str()));
    assert_eq!(o2.worktree_path.as_deref(), Some(project.path.as_str()));
    assert!(o1.branch.is_none());

    svc.remove_orchestrator(o1.id, true).unwrap();
    assert!(folder.join("keep.txt").exists());
    assert!(store.get_orchestrator(o2.id).unwrap().is_some());
}

#[test]
fn child_orchestrator_shares_root_path_and_cascades_on_root_remove() {
    use pandora_core::project::CreateOrchOptions;

    let ws = TempWorkspace::new("child-orch");
    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &ws.data_dir);
    let project = svc.add_project(&ws.repo).unwrap();
    let root = svc
        .create_orchestrator(project.id, "claude", "Root", None)
        .unwrap();
    let wt_before = git(&ws.repo, &["worktree", "list", "--porcelain"]);

    let child1 = svc
        .create_orchestrator_with(CreateOrchOptions {
            project_id: project.id,
            parent_id: Some(root.id),
            agent: Some("agy"),
            title: "Child 1",
            ..Default::default()
        })
        .unwrap();
    assert_eq!(child1.parent_id, Some(root.id));
    assert_eq!(child1.worktree_path, root.worktree_path);
    assert_eq!(child1.branch, root.branch);
    assert_eq!(
        git(&ws.repo, &["worktree", "list", "--porcelain"]),
        wt_before
    );

    let err = svc
        .create_orchestrator_with(CreateOrchOptions {
            project_id: project.id,
            parent_id: Some(child1.id),
            agent: Some("agy"),
            title: "Grandchild",
            ..Default::default()
        })
        .unwrap_err();
    assert!(err.to_string().contains("must be a root"));

    svc.remove_orchestrator(child1.id, false).unwrap();
    assert!(store.get_orchestrator(root.id).unwrap().is_some());
    assert!(Path::new(root.worktree_path.as_deref().unwrap()).exists());

    let child2 = svc
        .create_orchestrator_with(CreateOrchOptions {
            project_id: project.id,
            parent_id: Some(root.id),
            agent: Some("agy"),
            title: "Child 2",
            ..Default::default()
        })
        .unwrap();
    svc.remove_orchestrator(root.id, true).unwrap();
    assert!(store.get_orchestrator(child2.id).unwrap().is_none());
}

#[test]
fn worktree_files_and_diff_reflect_worktree_changes() {
    let ws = TempWorkspace::new("wt-files-diff");
    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &ws.data_dir);
    let project = svc.add_project(&ws.repo).unwrap();
    let o1 = svc
        .create_orchestrator(project.id, "claude", "Diff Test", None)
        .unwrap();
    let wt = PathBuf::from(o1.worktree_path.as_ref().unwrap());
    std::fs::write(wt.join("README.md"), "init\nline2\n").unwrap();
    std::fs::write(wt.join("new.txt"), "added\n").unwrap();

    let files = svc.worktree_files(o1.id).unwrap();
    assert!(files.contains(&"README.md".to_owned()));
    assert!(files.contains(&"new.txt".to_owned()));

    let diff = svc.worktree_diff(o1.id).unwrap();
    assert!(diff
        .iter()
        .any(|d| d.file == "README.md" && d.add == 1 && !d.untracked));
    assert!(diff.iter().any(|d| d.file == "new.txt" && d.untracked));
}
