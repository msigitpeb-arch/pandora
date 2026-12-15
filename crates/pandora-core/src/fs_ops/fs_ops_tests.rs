use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use tokio::sync::broadcast;

use super::guard::{canonical_path, guard_path};
use super::read::{exists, read_dir, read_file, stat, MAX_READ_BYTES};
use super::search::{list_files, search, SearchParams};
use super::watch::{filter_watched_path, FsWatchManager};
use super::write::{create_dir, create_file, delete, rename, write_file};
use crate::events::topics;
use crate::project::git::git;
use crate::project::ProjectService;
use crate::store::Store;
use crate::CoreError;

static SEQ: AtomicU64 = AtomicU64::new(1);

struct TempWorkspace {
    base: PathBuf,
    repo: PathBuf,
    outside: PathBuf,
    store: Store,
}

impl TempWorkspace {
    fn new(with_git: bool) -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!("pandora-fs-ops-{}-{id}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let repo = base.join("repo");
        let outside = base.join("outside");
        let data = base.join("data");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::create_dir_all(&data).unwrap();
        std::fs::write(outside.join("secret.txt"), "top-secret").unwrap();
        std::fs::write(repo.join("README.md"), "hello pandora\nline two\n").unwrap();

        let store = Store::open_in_memory().unwrap();
        if with_git {
            git(&repo, &["init", "-b", "main"]).unwrap();
            git(&repo, &["config", "user.name", "Test"]).unwrap();
            git(&repo, &["config", "user.email", "test@example.com"]).unwrap();
            git(&repo, &["add", "README.md"]).unwrap();
            git(&repo, &["commit", "-m", "init"]).unwrap();
            ProjectService::new(&store, &data)
                .add_project(&repo)
                .unwrap();
        } else {
            let canon = canonical_path(&repo).unwrap();
            store
                .insert_project(&canon.to_string_lossy(), "plain")
                .unwrap();
        }
        Self {
            base,
            repo: canonical_path(&repo).unwrap(),
            outside: canonical_path(&outside).unwrap(),
            store,
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

fn create_symlink_file(target: &Path, link: &Path) -> bool {
    #[cfg(windows)]
    {
        std::os::windows::fs::symlink_file(target, link).is_ok()
    }
    #[cfg(not(windows))]
    {
        std::os::unix::fs::symlink(target, link).is_ok()
    }
}

#[test]
fn root_guard_rejects_outside_traversal_symlink_and_dotgit() {
    let ws = TempWorkspace::new(true);

    let err = guard_path(&ws.store, &ws.outside.join("secret.txt")).unwrap_err();
    assert!(matches!(err, CoreError::Invalid(ref m) if m == "path outside workspace"));

    let traversal = ws.repo.join("..").join("outside").join("secret.txt");
    let err = guard_path(&ws.store, &traversal).unwrap_err();
    assert!(matches!(err, CoreError::Invalid(ref m) if m == "path outside workspace"));

    let missing_traversal = ws
        .repo
        .join("missing")
        .join("..")
        .join("..")
        .join("outside")
        .join("new.txt");
    let err = guard_path(&ws.store, &missing_traversal).unwrap_err();
    assert!(matches!(err, CoreError::Invalid(ref m) if m == "path outside workspace"));

    let git_cfg = ws.repo.join(".git").join("config");
    assert!(matches!(
        guard_path(&ws.store, &git_cfg),
        Err(CoreError::Invalid(_))
    ));

    let link_path = ws.repo.join("escape-link.txt");
    if create_symlink_file(&ws.outside.join("secret.txt"), &link_path) {
        let err = guard_path(&ws.store, &link_path).unwrap_err();
        assert!(matches!(err, CoreError::Invalid(ref m) if m == "path outside workspace"));
    }

    assert!(guard_path(&ws.store, &ws.repo.join("README.md")).is_ok());
    assert!(guard_path(&ws.store, &ws.repo.join("new/nested.txt")).is_ok());
}

#[test]
fn read_write_stat_rename_delete_and_conflict() {
    let ws = TempWorkspace::new(true);
    let sub = ws.repo.join("src");
    create_dir(&ws.store, &sub).unwrap();
    let file_a = sub.join("a.txt");
    create_file(&ws.store, &file_a).unwrap();

    let w1 = write_file(&ws.store, &file_a, "v1", None).unwrap();
    assert_eq!(w1.size, 2);

    let r1 = read_file(&ws.store, &file_a).unwrap();
    assert_eq!(r1.content, "v1");
    assert!(!r1.is_binary);
    assert!(!r1.too_large);

    let st = stat(&ws.store, &file_a).unwrap();
    assert!(st.is_file && !st.is_directory && !st.is_symlink);
    assert_eq!(st.size, 2);

    let err = write_file(
        &ws.store,
        &file_a,
        "v2",
        Some(w1.mtime_ms.saturating_sub(5000)),
    )
    .unwrap_err();
    assert!(matches!(err, CoreError::Conflict(_)));

    let w2 = write_file(&ws.store, &file_a, "v2", Some(r1.mtime_ms)).unwrap();
    assert_eq!(read_file(&ws.store, &file_a).unwrap().content, "v2");
    assert_eq!(w2.size, 2);

    let file_b = sub.join("b.txt");
    rename(&ws.store, &file_a, &file_b).unwrap();
    let ex = exists(
        &ws.store,
        &[
            file_a.to_string_lossy().into_owned(),
            file_b.to_string_lossy().into_owned(),
        ],
    )
    .unwrap();
    assert_eq!(ex, vec![false, true]);

    let entries = read_dir(&ws.store, &ws.repo).unwrap();
    let src_pos = entries.iter().position(|e| e.name == "src").unwrap();
    let readme_pos = entries.iter().position(|e| e.name == "README.md").unwrap();
    assert!(entries[src_pos].is_directory);
    assert!(src_pos < readme_pos);

    assert!(matches!(
        delete(&ws.store, &ws.repo, true),
        Err(CoreError::Invalid(_))
    ));
    delete(&ws.store, &sub, true).unwrap();
    assert!(!sub.exists());
}

#[test]
fn read_file_detects_binary_and_size_limit() {
    let ws = TempWorkspace::new(true);
    let bin_file = ws.repo.join("blob.bin");
    std::fs::write(&bin_file, b"abc\x00def").unwrap();
    let r = read_file(&ws.store, &bin_file).unwrap();
    assert!(r.is_binary);
    assert!(!r.too_large);
    assert_eq!(r.content, "");

    let big_file = ws.repo.join("huge.txt");
    let f = std::fs::File::create(&big_file).unwrap();
    f.set_len(MAX_READ_BYTES + 1).unwrap();
    let big = read_file(&ws.store, &big_file).unwrap();
    assert!(big.too_large);
    assert!(big.is_binary);
    assert_eq!(big.content, "");
}

#[test]
fn list_files_and_search_git_and_fallback() {
    let ws = TempWorkspace::new(true);
    std::fs::create_dir_all(ws.repo.join("src/nested")).unwrap();
    std::fs::write(ws.repo.join("src/nested/alpha.rs"), "fn needle_hit() {}\n").unwrap();
    std::fs::write(ws.repo.join(".gitignore"), "ignored.log\n").unwrap();
    std::fs::write(ws.repo.join("ignored.log"), "needle_hit in ignored\n").unwrap();

    let all = list_files(&ws.store, &ws.repo, None, None, false).unwrap();
    assert!(all.contains(&"README.md".to_owned()));
    assert!(all.contains(&"src/nested/alpha.rs".to_owned()));
    assert!(!all.contains(&"ignored.log".to_owned()));

    let fuzzy = list_files(&ws.store, &ws.repo, Some("snal"), None, false).unwrap();
    assert_eq!(fuzzy, vec!["src/nested/alpha.rs".to_owned()]);

    let res = search(
        &ws.store,
        SearchParams {
            root_path: &ws.repo,
            query: "needle_hit",
            is_regex: false,
            case_sensitive: true,
            max_results: None,
        },
    )
    .unwrap();
    assert!(!res.truncated);
    assert_eq!(res.matches.len(), 1);
    assert_eq!(res.matches[0].path, "src/nested/alpha.rs");
    assert_eq!(res.matches[0].line, 1);

    let plain = TempWorkspace::new(false);
    std::fs::create_dir_all(plain.repo.join("sub")).unwrap();
    std::fs::write(plain.repo.join("sub/note.txt"), "find_me here\n").unwrap();
    let plain_files = list_files(&plain.store, &plain.repo, Some("note"), None, false).unwrap();
    assert_eq!(plain_files, vec!["sub/note.txt".to_owned()]);
    let plain_search = search(
        &plain.store,
        SearchParams {
            root_path: &plain.repo,
            query: "FIND_ME",
            is_regex: false,
            case_sensitive: false,
            max_results: None,
        },
    )
    .unwrap();
    assert_eq!(plain_search.matches.len(), 1);
    assert_eq!(plain_search.matches[0].path, "sub/note.txt");
}

#[test]
fn watch_filter_ignores_git_internals_except_head_and_index() {
    let root = Path::new("C:/repo");
    assert_eq!(
        filter_watched_path(root, Path::new("C:/repo/src/lib.rs")),
        Some("src/lib.rs".to_owned())
    );
    assert_eq!(
        filter_watched_path(root, Path::new("C:/repo/.git/HEAD")),
        Some(".git/HEAD".to_owned())
    );
    assert_eq!(
        filter_watched_path(root, Path::new("C:/repo/.git/index")),
        Some(".git/index".to_owned())
    );
    assert_eq!(
        filter_watched_path(root, Path::new("C:/repo/.git/objects/ab/cd")),
        None
    );
}

#[tokio::test]
async fn watcher_emits_fs_changed_on_write_and_stops_on_unwatch() {
    let ws = TempWorkspace::new(true);
    let (events_tx, mut rx) = broadcast::channel(16);
    let mgr = FsWatchManager::new(events_tx);

    mgr.watch(&ws.store, &ws.repo).unwrap();
    mgr.watch(&ws.store, &ws.repo).unwrap();
    assert_eq!(mgr.ref_count(&ws.repo), 2);

    tokio::time::sleep(Duration::from_millis(100)).await;
    std::fs::write(ws.repo.join("watched.txt"), "changed").unwrap();

    let ev = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let ev = rx.recv().await.unwrap();
            if ev.topic == topics::FS_CHANGED {
                let paths = ev.data["paths"].as_array().unwrap();
                if paths.iter().any(|p| p == "watched.txt") {
                    break ev;
                }
            }
        }
    })
    .await
    .expect("timed out waiting for fs_changed event");
    assert_eq!(ev.data["rootPath"], ws.repo.to_string_lossy().as_ref());

    mgr.unwatch(&ws.store, &ws.repo).unwrap();
    assert_eq!(mgr.ref_count(&ws.repo), 1);
    mgr.unwatch(&ws.store, &ws.repo).unwrap();
    assert_eq!(mgr.ref_count(&ws.repo), 0);
}

#[tokio::test]
async fn watcher_emits_fs_changed_for_orchestrator_worktree() {
    let id = SEQ.fetch_add(1, Ordering::Relaxed);
    let base = std::env::temp_dir().join(format!("pandora-fs-wt-{}-{id}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let repo = base.join("live-repo");
    let data = base.join("live-home");
    std::fs::create_dir_all(&repo).unwrap();
    std::fs::create_dir_all(&data).unwrap();
    git(&repo, &["init", "-b", "main"]).unwrap();
    git(&repo, &["config", "user.name", "Test"]).unwrap();
    git(&repo, &["config", "user.email", "test@example.com"]).unwrap();
    std::fs::write(repo.join("README.md"), "init\n").unwrap();
    git(&repo, &["add", "README.md"]).unwrap();
    git(&repo, &["commit", "-m", "init"]).unwrap();

    let store = Store::open_in_memory().unwrap();
    let svc = ProjectService::new(&store, &data);
    let proj = svc.add_project(&repo).unwrap();
    let orch = svc
        .create_orchestrator(proj.id, "claude", "probe41c", None)
        .unwrap();
    let wt_str = orch.worktree_path.unwrap();
    let wt_path = Path::new(&wt_str);

    let (events_tx, mut rx) = broadcast::channel(32);
    let mgr = FsWatchManager::new(events_tx);

    mgr.watch(&store, wt_path).unwrap();
    tokio::time::sleep(Duration::from_millis(150)).await;
    std::fs::write(wt_path.join("hello.txt"), "hello\n").unwrap();

    let ev = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let ev = rx.recv().await.unwrap();
            if ev.topic == topics::FS_CHANGED {
                let paths = ev.data["paths"].as_array().unwrap();
                if paths.iter().any(|p| p == "hello.txt") {
                    break ev;
                }
            }
        }
    })
    .await
    .expect("timed out waiting for fs_changed event on orchestrator worktree");
    assert_eq!(ev.data["rootPath"], wt_str);

    mgr.stop_all();
    let _ = std::fs::remove_dir_all(&base);
}

#[tokio::test]
async fn unwatch_after_dir_deleted_removes_stale_entry_for_recreate() {
    let ws = TempWorkspace::new(true);
    let sub = ws.repo.join("ephemeral-wt");
    std::fs::create_dir_all(&sub).unwrap();
    let (events_tx, mut rx) = broadcast::channel(16);
    let mgr = FsWatchManager::new(events_tx);

    mgr.watch(&ws.store, &sub).unwrap();
    assert_eq!(mgr.ref_count(&sub), 1);

    std::fs::remove_dir_all(&sub).unwrap();
    mgr.unwatch(&ws.store, &sub).unwrap();
    assert_eq!(mgr.ref_count(&sub), 0);

    std::fs::create_dir_all(&sub).unwrap();
    mgr.watch(&ws.store, &sub).unwrap();
    tokio::time::sleep(Duration::from_millis(120)).await;
    std::fs::write(sub.join("hello.txt"), "recreated").unwrap();

    let ev = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let ev = rx.recv().await.unwrap();
            if ev.topic == topics::FS_CHANGED {
                let paths = ev.data["paths"].as_array().unwrap();
                if paths.iter().any(|p| p == "hello.txt") {
                    break ev;
                }
            }
        }
    })
    .await
    .expect("timed out waiting for fs_changed after unwatch on deleted dir");
    assert_eq!(
        ev.data["rootPath"],
        canonical_path(&sub).unwrap().to_string_lossy().as_ref()
    );
    mgr.stop_all();
}
