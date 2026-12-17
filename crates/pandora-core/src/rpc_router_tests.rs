use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::sync::{broadcast, watch};

use super::*;
use crate::agents::Registry;
use crate::project::git::git;
use crate::project::ProjectService;
use crate::pty::{PtyManager, SpawnSpec};
use crate::store::Store;

fn test_state() -> CoreState {
    let (events, _) = broadcast::channel(8);
    let (shutdown, _) = watch::channel(None);
    let pty = PtyManager::new(events.clone());
    let store = Arc::new(Store::open_in_memory().unwrap());
    let registry = Arc::new(Registry::builtin().unwrap());
    CoreState::new(events, shutdown, pty, store, registry, std::env::temp_dir())
}

#[test]
fn handle_ping_and_status() {
    let state = test_state();
    let (resp, exit) = handle(&state, &Request::new(1, "ping", json!({})));
    assert!(exit.is_none());
    assert_eq!(resp.id, 1);
    assert_eq!(resp.result, Some(json!({ "pong": true })));

    let (resp, exit) = handle(&state, &Request::new(2, "status", json!({})));
    assert!(exit.is_none());
    let val = resp.result.unwrap();
    assert!(val.get("version").is_some());
    assert!(val.get("pid").is_some());
    assert!(val.get("started_at").is_some());
    assert!(val.get("uptime_secs").is_some());
}

#[test]
fn handle_shutdown_restart_and_unknown() {
    let state = test_state();
    let (resp, exit) = handle(&state, &Request::new(3, "shutdown", json!({})));
    assert_eq!(exit, Some(Exit::Shutdown));
    assert_eq!(resp.result, Some(json!({ "ok": true })));

    let (resp, exit) = handle(&state, &Request::new(4, "restart", json!({})));
    assert_eq!(exit, Some(Exit::Restart));
    assert_eq!(resp.result, Some(json!({ "ok": true })));

    let (resp, exit) = handle(&state, &Request::new(5, "bogus", json!({})));
    assert!(exit.is_none());
    assert_eq!(resp.error.unwrap().code, ErrorCode::UnknownMethod);
}

#[tokio::test]
async fn orch_remove_stops_active_pane_in_worktree_before_removing() {
    let root = std::env::temp_dir().join(format!("pandora-rpc-router-wt-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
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

    let (events, _) = broadcast::channel(16);
    let (shutdown, _) = watch::channel(None);
    let store = Arc::new(Store::open_in_memory().unwrap());
    let pty = PtyManager::with_store(events.clone(), Arc::clone(&store)).unwrap();
    let registry = Arc::new(Registry::builtin().unwrap());
    let state = CoreState::new(
        events,
        shutdown,
        pty,
        Arc::clone(&store),
        registry,
        data.clone(),
    );

    let svc = ProjectService::new(&store, &data);
    let project = svc.add_project(&repo).unwrap();
    let orch = svc
        .create_orchestrator(project.id, "claude", "Active Pane", None)
        .unwrap();
    let wt_path = PathBuf::from(orch.worktree_path.as_deref().unwrap());

    #[cfg(windows)]
    let (cmd, args) = (
        "cmd.exe".to_owned(),
        vec![
            "/C".into(),
            "ping".into(),
            "-n".into(),
            "30".into(),
            "127.0.0.1".into(),
        ],
    );
    #[cfg(not(windows))]
    let (cmd, args) = ("sleep".to_owned(), vec!["30".into()]);

    state
        .pty
        .spawn(SpawnSpec {
            command: cmd,
            args,
            cwd: wt_path.clone(),
            cols: 80,
            rows: 24,
            env_overrides: Default::default(),
        })
        .unwrap();
    assert_eq!(state.pty.list().unwrap().len(), 1);

    let (tx, mut rx) = mpsc::channel(4);
    let mut attached = HashMap::new();
    let req = Request::new(10, "orch.remove", json!({ "id": orch.id, "force": true }));
    let keep = dispatch(&state, &tx, &req, &mut attached).await;
    assert!(keep);
    let resp = match rx.recv().await.unwrap() {
        Message::Response(r) => r,
        _ => panic!("expected response"),
    };
    assert!(resp.error.is_none(), "unexpected error: {:?}", resp.error);
    assert!(state.pty.list().unwrap().is_empty());
    assert!(!Path::new(&wt_path).exists());

    let _ = std::fs::remove_dir_all(&root);
}

#[tokio::test]
async fn orch_remove_root_stops_child_sessions_and_cascades() {
    use crate::project::CreateOrchOptions;

    let root =
        std::env::temp_dir().join(format!("pandora-rpc-router-child-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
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

    let (events, _) = broadcast::channel(16);
    let (shutdown, _) = watch::channel(None);
    let store = Arc::new(Store::open_in_memory().unwrap());
    let pty = PtyManager::with_store(events.clone(), Arc::clone(&store)).unwrap();
    let registry = Arc::new(Registry::builtin().unwrap());
    let state = CoreState::new(
        events,
        shutdown,
        pty,
        Arc::clone(&store),
        registry,
        data.clone(),
    );

    let svc = ProjectService::new(&store, &data);
    let project = svc.add_project(&repo).unwrap();
    let orch = svc
        .create_orchestrator(project.id, "agy", "Root", None)
        .unwrap();
    let child = svc
        .create_orchestrator_with(CreateOrchOptions {
            project_id: project.id,
            parent_id: Some(orch.id),
            agent: Some("agy"),
            title: "Child",
            ..Default::default()
        })
        .unwrap();
    store.set_orchestrator_open_in(child.id, "chat").unwrap();
    let (c_rx, s_tx) = tokio::io::duplex(4096);
    let (s_rx, mut c_tx) = tokio::io::duplex(4096);
    let agent_task = tokio::spawn(async move {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let mut reader = BufReader::new(c_rx);
        for (method, res) in [
            ("initialize", json!({ "protocolVersion": 1 })),
            ("session/new", json!({ "sessionId": "s-child" })),
        ] {
            let mut line = String::new();
            if reader.read_line(&mut line).await.unwrap_or(0) == 0 {
                return;
            }
            let req: serde_json::Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["method"], method);
            let mut reply = serde_json::to_string(&json!({
                "jsonrpc": "2.0",
                "id": req["id"],
                "result": res
            }))
            .unwrap();
            reply.push('\n');
            let _ = c_tx.write_all(reply.as_bytes()).await;
            let _ = c_tx.flush().await;
        }
        let mut hold = String::new();
        let _ = reader.read_line(&mut hold).await;
    });
    state
        .sessions
        .attach_duplex(child.id, s_rx, s_tx)
        .await
        .unwrap();
    assert!(state.sessions.has_running_session(child.id).await);

    let (tx, mut rx) = mpsc::channel(4);
    let mut attached = HashMap::new();
    let req = Request::new(11, "orch.remove", json!({ "id": orch.id, "force": true }));
    let keep = dispatch(&state, &tx, &req, &mut attached).await;
    assert!(keep);
    let resp = match rx.recv().await.unwrap() {
        Message::Response(r) => r,
        _ => panic!("expected response"),
    };
    assert!(resp.error.is_none(), "unexpected error: {:?}", resp.error);
    assert!(!state.sessions.has_running_session(child.id).await);
    assert!(store.get_orchestrator(child.id).unwrap().is_none());
    agent_task.abort();

    let _ = std::fs::remove_dir_all(&root);
}
