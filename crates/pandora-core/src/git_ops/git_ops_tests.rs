use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use super::compare::{branch_compare, history};
use super::diff::diff;
use super::mutate::{check_ignored, commit, discard, stage, unstage};
use super::status::{status, upstream_status};
use crate::fs_ops::guard::canonical_path;
use crate::project::git::git;
use crate::project::ProjectService;
use crate::store::Store;
use crate::CoreError;

static SEQ: AtomicU64 = AtomicU64::new(1);

struct TempRepo {
    base: PathBuf,
    repo: PathBuf,
    outside: PathBuf,
    store: Store,
}

impl TempRepo {
    fn new() -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let base =
            std::env::temp_dir().join(format!("pandora-git-ops-{}-{id}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let repo = base.join("repo");
        let outside = base.join("outside");
        let data = base.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::create_dir_all(&data).unwrap();

        git(&repo, &["init", "-b", "main"]).unwrap();
        git(&repo, &["config", "core.autocrlf", "false"]).unwrap();
        git(&repo, &["config", "user.name", "Test User"]).unwrap();
        git(&repo, &["config", "user.email", "test@example.com"]).unwrap();
        std::fs::write(repo.join("README.md"), "line1\n").unwrap();
        git(&repo, &["add", "README.md"]).unwrap();
        git(&repo, &["commit", "-m", "initial commit"]).unwrap();

        let store = Store::open_in_memory().unwrap();
        ProjectService::new(&store, &data)
            .add_project(&repo)
            .unwrap();
        Self {
            base,
            repo: canonical_path(&repo).unwrap(),
            outside: canonical_path(&outside).unwrap(),
            store,
        }
    }
}

impl Drop for TempRepo {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

#[test]
fn git_status_diff_stage_unstage_discard_commit() {
    let tr = TempRepo::new();
    std::fs::write(tr.repo.join("README.md"), "line1\nline2\n").unwrap();
    std::fs::write(tr.repo.join("new.txt"), "brand new\n").unwrap();

    let st = status(&tr.store, &tr.repo).unwrap();
    assert_eq!(st.branch, "main");
    assert!(!st.head.is_empty());
    assert!(st
        .entries
        .iter()
        .any(|e| e.path == "README.md" && e.index == '.' && e.worktree == 'M'));
    assert!(st
        .entries
        .iter()
        .any(|e| e.path == "new.txt" && e.worktree == '?'));

    let unstaged = diff(&tr.store, &tr.repo, "README.md", false, None).unwrap();
    assert_eq!(unstaged.original_content, "line1\n");
    assert_eq!(unstaged.modified_content, "line1\nline2\n");
    assert!(!unstaged.is_binary);

    stage(&tr.store, &tr.repo, &["README.md".into(), "new.txt".into()]).unwrap();
    let st_staged = status(&tr.store, &tr.repo).unwrap();
    assert!(st_staged
        .entries
        .iter()
        .any(|e| e.path == "README.md" && e.index == 'M' && e.worktree == '.'));
    assert!(st_staged
        .entries
        .iter()
        .any(|e| e.path == "new.txt" && e.index == 'A'));

    let staged_readme = diff(&tr.store, &tr.repo, "README.md", true, None).unwrap();
    assert_eq!(staged_readme.original_content, "line1\n");
    assert_eq!(staged_readme.modified_content, "line1\nline2\n");

    let staged_new = diff(&tr.store, &tr.repo, "new.txt", true, None).unwrap();
    assert_eq!(staged_new.original_content, "");
    assert_eq!(staged_new.modified_content, "brand new\n");

    unstage(&tr.store, &tr.repo, &["new.txt".into()]).unwrap();
    let st_after_unstage = status(&tr.store, &tr.repo).unwrap();
    assert!(st_after_unstage
        .entries
        .iter()
        .any(|e| e.path == "new.txt" && e.worktree == '?'));

    discard(&tr.store, &tr.repo, &["new.txt".into()]).unwrap();
    assert!(!tr.repo.join("new.txt").exists());

    std::fs::write(tr.repo.join("README.md"), "line1\nline2\nline3\n").unwrap();
    discard(&tr.store, &tr.repo, &["README.md".into()]).unwrap();
    assert_eq!(
        std::fs::read_to_string(tr.repo.join("README.md")).unwrap(),
        "line1\nline2\n"
    );

    assert!(matches!(
        commit(&tr.store, &tr.repo, "   "),
        Err(CoreError::Invalid(_))
    ));
    let committed = commit(&tr.store, &tr.repo, "update readme").unwrap();
    assert!(!committed.sha.is_empty());

    let clean = status(&tr.store, &tr.repo).unwrap();
    assert!(clean.entries.is_empty());
    assert_eq!(clean.head, committed.sha);
}

#[test]
fn git_branch_compare_history_ignored_and_upstream() {
    let tr = TempRepo::new();
    git(&tr.repo, &["checkout", "-b", "feat/x"]).unwrap();
    std::fs::write(tr.repo.join("feat.txt"), "a\nb\n").unwrap();
    stage(&tr.store, &tr.repo, &["feat.txt".into()]).unwrap();
    let c1 = commit(&tr.store, &tr.repo, "add feat").unwrap();

    let cmp = branch_compare(&tr.store, &tr.repo, "main").unwrap();
    assert_eq!(cmp.base_ref, "main");
    assert_eq!(cmp.ahead, 1);
    assert_eq!(cmp.behind, 0);
    assert_eq!(cmp.files.len(), 1);
    assert_eq!(cmp.files[0].path, "feat.txt");
    assert_eq!(cmp.files[0].status, 'A');
    assert_eq!(cmp.files[0].add, 2);
    assert_eq!(cmp.files[0].del, 0);

    let hist = history(&tr.store, &tr.repo, Some(10), Some(0)).unwrap();
    assert_eq!(hist.len(), 2);
    assert_eq!(hist[0].sha, c1.sha);
    assert_eq!(hist[0].author, "Test User");
    assert_eq!(hist[0].email, "test@example.com");
    assert_eq!(hist[0].subject, "add feat");
    assert_eq!(hist[0].parents.len(), 1);
    assert_eq!(hist[1].subject, "initial commit");

    std::fs::write(tr.repo.join(".gitignore"), "*.log\n").unwrap();
    let ignored = check_ignored(
        &tr.store,
        &tr.repo,
        &["debug.log".into(), "README.md".into()],
    )
    .unwrap();
    assert_eq!(ignored, vec!["debug.log".to_owned()]);

    let up = upstream_status(&tr.store, &tr.repo).unwrap();
    assert!(up.upstream.is_none());
    assert_eq!(up.ahead, 0);
    assert_eq!(up.behind, 0);

    let err = status(&tr.store, &tr.outside).unwrap_err();
    assert!(matches!(err, CoreError::Invalid(ref m) if m == "path outside workspace"));
}
