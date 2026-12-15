mod common;

use std::path::Path;
use std::process::Command;

use common::{rpc, rpc_params, shell_cmd, shutdown_and_wait, start_core};
use pandora_proto::Connection;
use serde_json::json;

fn run_git(repo: &Path, args: &[&str]) {
    let ok = Command::new("git")
        .current_dir(repo)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(args)
        .status()
        .unwrap()
        .success();
    assert!(ok, "git {args:?} failed");
}

fn init_sample_repo(repo: &Path) {
    std::fs::create_dir_all(repo).unwrap();
    for args in [
        &["init", "-b", "main"][..],
        &["config", "user.name", "Test"][..],
        &["config", "user.email", "test@example.com"][..],
    ] {
        run_git(repo, args);
    }
    std::fs::write(repo.join("README.md"), "hi\n").unwrap();
    for args in [&["add", "README.md"][..], &["commit", "-m", "init"][..]] {
        run_git(repo, args);
    }
}

async fn create_project_and_orch(conn: &mut Connection, repo: &Path) -> (i64, String) {
    let added = rpc_params(conn, 1, "project.add", json!({ "path": repo }))
        .await
        .result
        .unwrap();
    let project_id = added["id"].as_i64().unwrap();

    let orch = rpc_params(
        conn,
        2,
        "orch.create",
        json!({ "project_id": project_id, "agent": "claude", "title": "Fitur IPC" }),
    )
    .await
    .result
    .unwrap();
    let orch_id = orch["id"].as_i64().unwrap();
    let worktree = orch["worktree_path"].as_str().unwrap().to_owned();
    (orch_id, worktree)
}

async fn spawn_and_verify_cwd(conn: &mut Connection, orch_id: i64, worktree: &str) {
    let spawned = rpc_params(
        conn,
        3,
        "pane.spawn",
        json!({ "command": shell_cmd(), "args": [], "orchestrator_id": orch_id }),
    )
    .await
    .result
    .unwrap();
    let pane_id = spawned["id"].as_u64().unwrap();

    let panes = rpc(conn, 4, "pane.list").await.result.unwrap();
    let pane = panes
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"].as_u64() == Some(pane_id))
        .expect("spawned pane missing");
    assert_eq!(pane["cwd"].as_str(), Some(worktree));
}

#[tokio::test]
async fn project_orch_and_pane_spawn_in_worktree_ipc() {
    let (env, mut core, mut conn) = start_core("project-ipc").await;
    let repo = env.home.join("sample-repo");
    init_sample_repo(&repo);

    let (_orch_id, worktree) = create_project_and_orch(&mut conn, &repo).await;
    spawn_and_verify_cwd(&mut conn, _orch_id, &worktree).await;

    shutdown_and_wait(conn, 5, &mut core).await;
}

#[tokio::test]
async fn ipc_fs_watch_on_orch_worktree_emits_fs_changed() {
    use pandora_proto::Message;
    use std::time::Duration;

    let (env, mut core, mut conn) = start_core("project-fs-watch").await;
    let repo = env.home.join("live-repo");
    init_sample_repo(&repo);

    let sub = rpc_params(&mut conn, 1, "subscribe", json!({ "topics": [] })).await;
    assert!(sub.error.is_none());

    let added = rpc_params(&mut conn, 2, "project.add", json!({ "path": repo }))
        .await
        .result
        .unwrap();
    let project_id = added["id"].as_i64().unwrap();

    let created = rpc_params(
        &mut conn,
        3,
        "orch.create",
        json!({ "project_id": project_id, "name": "probe41c", "start": false }),
    )
    .await
    .result
    .unwrap();
    assert!(created["worktree_path"].as_str().is_some());

    let listed = rpc_params(
        &mut conn,
        4,
        "orch.list",
        json!({ "project_id": project_id }),
    )
    .await
    .result
    .unwrap();
    let wt_str = listed[0]["worktree_path"].as_str().unwrap().to_owned();

    let watch_resp = rpc_params(&mut conn, 5, "fs.watch", json!({ "rootPath": wt_str })).await;
    assert!(watch_resp.error.is_none(), "{:?}", watch_resp.error);
    assert_eq!(watch_resp.result, Some(json!({ "ok": true })));

    tokio::time::sleep(Duration::from_millis(150)).await;
    std::fs::write(Path::new(&wt_str).join("hello.txt"), "external\n").unwrap();

    let ev = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            if let Some(Message::Event(ev)) = conn.recv().await.unwrap() {
                if ev.topic == "fs_changed" {
                    let paths = ev.data["paths"].as_array().unwrap();
                    if paths.iter().any(|p| p == "hello.txt") {
                        break ev;
                    }
                }
            }
        }
    })
    .await
    .expect("timed out waiting for fs_changed over IPC on orchestrator worktree");
    assert_eq!(ev.data["rootPath"], wt_str);

    shutdown_and_wait(conn, 6, &mut core).await;
}
