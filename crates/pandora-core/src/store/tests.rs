use std::path::PathBuf;

use serde_json::json;

use super::migrate::{migration_count, run as run_migrations};
use super::orchestrator::{NewOrchestrator, Orchestrator};
use super::project::Project;
use super::Store;
use crate::pty::{PaneInfo, PaneStatus};

const TABLES: &[&str] = &[
    "project",
    "orchestrator",
    "task",
    "worker",
    "message",
    "pane",
    "layout",
    "setting",
    "skill_install",
    "chat_archive",
    "chat_item",
    "notification",
];

#[test]
fn migrations_create_all_tables_and_are_idempotent() {
    let store = Store::open_in_memory().unwrap();
    {
        let conn = store.lock().unwrap();
        let ver: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ver, migration_count());

        for table in TABLES {
            let exists: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(exists, 1, "missing table {table}");
        }
    }
    {
        let mut conn = store.lock().unwrap();
        run_migrations(&mut conn).unwrap();
        let ver: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ver, migration_count());
    }
}

#[test]
fn schema_contains_no_credential_columns() {
    let store = Store::open_in_memory().unwrap();
    let conn = store.lock().unwrap();
    let forbidden = ["token", "password", "secret", "cookie", "credential"];

    for table in TABLES {
        let mut stmt = conn
            .prepare(&format!("PRAGMA table_info({table})"))
            .unwrap();
        let cols: Vec<String> = stmt
            .query_map([], |r| r.get(1))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert!(!cols.is_empty(), "table {table} has no columns");
        for col in cols {
            let lower = col.to_ascii_lowercase();
            for bad in forbidden {
                assert!(
                    !lower.contains(bad),
                    "forbidden column name {col} in table {table}"
                );
            }
        }
    }
}

fn setup_orchestrator(store: &Store) -> (Project, Orchestrator) {
    let proj = store.insert_project("/tmp/repo", "repo").unwrap();
    let orch = store
        .insert_orchestrator(NewOrchestrator {
            project_id: proj.id,
            number: 1,
            slug: Some("feat"),
            agent: "claude",
            worktree_path: Some("/tmp/wt"),
            branch: Some("pandora/or1-feat"),
        })
        .unwrap();
    (proj, orch)
}

fn sample_pane(id: u64, status: PaneStatus) -> PaneInfo {
    PaneInfo {
        id,
        command: "sh".into(),
        args: vec!["-i".into()],
        cwd: PathBuf::from("/tmp"),
        cols: 80,
        rows: 24,
        status,
    }
}

#[test]
fn project_and_orchestrator_crud() {
    let store = Store::open_in_memory().unwrap();
    let (proj, orch) = setup_orchestrator(&store);
    assert_eq!(store.get_project(proj.id).unwrap(), Some(proj.clone()));
    assert_eq!(store.list_projects().unwrap().len(), 1);
    assert_eq!(store.get_orchestrator(orch.id).unwrap(), Some(orch.clone()));
    assert_eq!(store.list_orchestrators(proj.id).unwrap().len(), 1);
    assert_eq!(store.get_orchestrator_pane(orch.id).unwrap(), None);
    assert!(store.set_orchestrator_pane(orch.id, Some(99)).unwrap());
    assert_eq!(store.get_orchestrator_pane(orch.id).unwrap(), Some(99));
}

#[test]
fn task_and_worker_crud() {
    let store = Store::open_in_memory().unwrap();
    let (_, orch) = setup_orchestrator(&store);
    let task = store
        .insert_task(orch.id, "Build store", "SQLite", Some("agy"), "todo")
        .unwrap();
    assert_eq!(store.get_task(task.id).unwrap(), Some(task.clone()));
    assert!(store.update_task_status(task.id, "doing").unwrap());
    assert_eq!(store.get_task(task.id).unwrap().unwrap().status, "doing");
    assert_eq!(store.list_tasks(orch.id).unwrap().len(), 1);

    let worker = store
        .insert_worker(orch.id, Some(task.id), "agy", Some(42), "running")
        .unwrap();
    assert_eq!(store.get_worker(worker.id).unwrap(), Some(worker.clone()));
    assert!(store.update_worker_status(worker.id, "done").unwrap());
    assert_eq!(store.get_worker(worker.id).unwrap().unwrap().status, "done");
    assert_eq!(store.list_workers(orch.id).unwrap().len(), 1);
}

#[test]
fn message_crud() {
    let store = Store::open_in_memory().unwrap();
    let (_, orch) = setup_orchestrator(&store);
    let worker = store
        .insert_worker(orch.id, None, "agy", None, "running")
        .unwrap();
    let msg = store
        .insert_message(
            orch.id,
            Some(worker.id),
            "worker_done",
            &json!({"ok": true}),
        )
        .unwrap();
    assert_eq!(store.get_message(msg.id).unwrap(), Some(msg.clone()));
    assert_eq!(store.list_messages(orch.id).unwrap().len(), 1);
    assert_eq!(store.count_unread_messages(orch.id).unwrap(), 1);
    assert_eq!(
        store.list_messages_filtered(orch.id, true).unwrap().len(),
        1
    );
    assert_eq!(store.mark_messages_read(&[msg.id]).unwrap(), 1);
    assert_eq!(store.count_unread_messages(orch.id).unwrap(), 0);
    assert!(store
        .list_messages_filtered(orch.id, true)
        .unwrap()
        .is_empty());
}

#[test]
fn delete_project_cascades_work_entities() {
    let store = Store::open_in_memory().unwrap();
    let (proj, orch) = setup_orchestrator(&store);
    let task = store
        .insert_task(orch.id, "Build store", "SQLite", Some("agy"), "todo")
        .unwrap();
    let worker = store
        .insert_worker(orch.id, Some(task.id), "agy", Some(42), "running")
        .unwrap();
    store
        .insert_message(orch.id, Some(worker.id), "done", &json!({"ok": true}))
        .unwrap();

    assert!(store.delete_project(proj.id).unwrap());
    assert!(store.get_orchestrator(orch.id).unwrap().is_none());
    assert!(store.get_task(task.id).unwrap().is_none());
    assert!(store.get_worker(worker.id).unwrap().is_none());
    assert!(store.list_messages(orch.id).unwrap().is_empty());
}

#[test]
fn pane_crud_and_exit_state() {
    let store = Store::open_in_memory().unwrap();
    assert_eq!(store.max_pane_id().unwrap(), 0);
    store
        .pane_upsert(&sample_pane(1, PaneStatus::Running))
        .unwrap();
    store
        .pane_upsert(&sample_pane(5, PaneStatus::Exited { code: Some(0) }))
        .unwrap();
    assert_eq!(store.max_pane_id().unwrap(), 5);
    assert_eq!(store.list_panes().unwrap().len(), 2);

    assert_eq!(store.mark_running_panes_exited().unwrap(), 1);
    assert_eq!(store.mark_running_panes_exited().unwrap(), 0);
    store.pane_set_exited(5, Some(7)).unwrap();
    let panes = store.list_panes().unwrap();
    assert_eq!(panes[0].status, PaneStatus::Exited { code: None });
    assert_eq!(panes[1].status, PaneStatus::Exited { code: Some(7) });
}

#[test]
fn layout_and_setting_operations() {
    let store = Store::open_in_memory().unwrap();
    store
        .save_layout("main", &json!({"panes": [1, 5]}))
        .unwrap();
    let layout = store.load_layout("main").unwrap().unwrap();
    assert_eq!(layout.data, json!({"panes": [1, 5]}));
    assert!(store.load_layout("missing").unwrap().is_none());

    store.set_setting("theme", &json!("dark")).unwrap();
    assert_eq!(store.get_setting("theme").unwrap(), Some(json!("dark")));
    assert!(store.get_setting("missing").unwrap().is_none());
}

#[test]
fn existing_projects_default_to_git_kind_after_migration() {
    let mut conn = rusqlite::Connection::open_in_memory().unwrap();
    conn.execute_batch(
        "CREATE TABLE project (
            id INTEGER PRIMARY KEY,
            path TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE orchestrator (id INTEGER PRIMARY KEY);
        CREATE TABLE worker (id INTEGER PRIMARY KEY);
        INSERT INTO project (path, name, created_at) VALUES ('/tmp/legacy', 'legacy', 100);",
    )
    .unwrap();
    conn.pragma_update(None, "user_version", 7).unwrap();
    run_migrations(&mut conn).unwrap();
    let kind: String = conn
        .query_row("SELECT kind FROM project WHERE name = 'legacy'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(kind, "git");
}

#[test]
fn existing_orchestrators_default_to_root_after_migration_0009() {
    let mut conn = rusqlite::Connection::open_in_memory().unwrap();
    conn.execute_batch(
        "CREATE TABLE project (id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'git');
         CREATE TABLE orchestrator (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, number INTEGER NOT NULL, slug TEXT, agent TEXT NOT NULL, worktree_path TEXT, branch TEXT, created_at INTEGER NOT NULL, pane_id INTEGER, open_in TEXT NOT NULL DEFAULT 'terminal', agent_session_id TEXT, title TEXT);
         CREATE TABLE worker (id INTEGER PRIMARY KEY);
         INSERT INTO project (id, path, name, created_at) VALUES (1, '/tmp/p', 'p', 100);
         INSERT INTO orchestrator (id, project_id, number, agent, created_at) VALUES (1, 1, 1, 'claude', 100);",
    )
    .unwrap();
    conn.pragma_update(None, "user_version", 8).unwrap();
    run_migrations(&mut conn).unwrap();
    let (parent_id, is_orch): (Option<i64>, bool) = conn
        .query_row(
            "SELECT parent_id, is_orchestrator FROM orchestrator WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(parent_id, None);
    assert!(!is_orch);
}
