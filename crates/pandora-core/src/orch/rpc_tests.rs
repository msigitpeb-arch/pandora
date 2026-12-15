use std::sync::Arc;

use super::rpc_create::handle_orch_create;
use super::*;
use crate::events::topics;
use crate::project::git::git;
use crate::project::ProjectService;
use pandora_proto::Event;
use tokio::sync::{broadcast, watch};

fn setup_test_state(
    label: &str,
) -> (
    std::path::PathBuf,
    Arc<Store>,
    crate::store::project::Project,
    CoreState,
) {
    let root = std::env::temp_dir().join(format!("pandora-{label}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let repo = root.join("repo");
    let data = root.join("data");
    std::fs::create_dir_all(&repo).unwrap();
    std::fs::create_dir_all(&data).unwrap();
    git(&repo, &["init", "-b", "main"]).unwrap();
    git(&repo, &["config", "user.name", "Test"]).unwrap();
    git(&repo, &["config", "user.email", "test@example.com"]).unwrap();
    std::fs::write(repo.join("README.md"), "hi\n").unwrap();
    git(&repo, &["add", "README.md"]).unwrap();
    git(&repo, &["commit", "-m", "init"]).unwrap();

    let store = Arc::new(Store::open_in_memory().unwrap());
    let proj = ProjectService::new(&store, &data)
        .add_project(&repo)
        .unwrap();
    let (ev_tx, _) = broadcast::channel::<Event>(8);
    let (sd_tx, _) = watch::channel(None);
    let state = CoreState::new(
        ev_tx.clone(),
        sd_tx,
        PtyManager::new(ev_tx),
        Arc::clone(&store),
        Arc::new(Registry::builtin().unwrap()),
        data,
    );
    (root, store, proj, state)
}

#[tokio::test]
async fn orch_create_saves_model_and_effort_settings() {
    let (root, store, proj, state) = setup_test_state("orch-rpc");
    let req = Request::new(
        1,
        "orch.create",
        json!({
            "project_id": proj.id,
            "agent": "agy",
            "title": "Test Chat",
            "open_in": "chat",
            "model": "gemini-pro",
            "effort": "high"
        }),
    );
    let resp = handle_orch_create(&state, &req).await;
    let orch: crate::store::orchestrator::Orchestrator =
        serde_json::from_value(resp.result.unwrap()).unwrap();
    assert_eq!(orch.open_in, "chat");
    assert_eq!(
        store
            .get_setting(&format!("orch.{}.model", orch.id))
            .unwrap(),
        Some(json!("gemini-pro"))
    );
    assert_eq!(
        store
            .get_setting(&format!("orch.{}.effort", orch.id))
            .unwrap(),
        Some(json!("high"))
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[tokio::test]
async fn orch_create_without_agent_succeeds_and_rejects_start_and_switch() {
    let (root, _store, proj, state) = setup_test_state("orch-no-agent");
    let mut rx = state.events.subscribe();
    let req = Request::new(
        1,
        "orch.create",
        json!({
            "project_id": proj.id,
            "name": "Workspace Satu",
            "start": true
        }),
    );
    let resp = handle_orch_create(&state, &req).await;
    let orch: crate::store::orchestrator::Orchestrator =
        serde_json::from_value(resp.result.expect("expected ok")).unwrap();
    assert_eq!(orch.agent, NO_AGENT);
    assert!(orch.worktree_path.is_some());
    assert!(orch.pane_id.is_none());
    assert!(orch
        .worktree_path
        .as_deref()
        .is_some_and(|p| p.ends_with("or1-workspace-satu")));

    let ev = rx.recv().await.unwrap();
    assert_eq!(ev.topic, topics::ORCH_CHANGED);
    assert_eq!(ev.data["orchestrator"]["id"], orch.id);

    let start_req = Request::new(2, "orch.start", json!({ "orchestrator_id": orch.id }));
    let start_resp = handle_orch_start(&state, &start_req).await;
    assert!(start_resp.error.is_some());

    let switch_err = crate::orch::switch::switch_agent(&state, orch.id, "claude", 10)
        .await
        .unwrap_err();
    assert!(switch_err.to_string().contains("no agent"));

    let listed = ProjectService::new(&state.store, &state.data_dir)
        .list_orchestrators(proj.id)
        .unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].agent, NO_AGENT);

    let _ = std::fs::remove_dir_all(&root);
}

#[tokio::test]
async fn orch_create_custom_branch_validates_and_rejects_duplicates() {
    let (root, _store, proj, state) = setup_test_state("orch-branch");
    let repo = root.join("repo");

    let ok_req = Request::new(
        1,
        "orch.create",
        json!({
            "project_id": proj.id,
            "title": "Custom Branch",
            "branch": "feat/custom-1"
        }),
    );
    let ok_resp = handle_orch_create(&state, &ok_req).await;
    let orch: crate::store::orchestrator::Orchestrator =
        serde_json::from_value(ok_resp.result.expect("expected ok")).unwrap();
    assert_eq!(orch.branch.as_deref(), Some("feat/custom-1"));
    let branch_list = git(&repo, &["branch", "--list", "feat/custom-1"]).unwrap();
    assert!(branch_list.contains("feat/custom-1"));

    for bad in ["bad name", "-x", "a..b", ""] {
        let req = Request::new(
            2,
            "orch.create",
            json!({
                "project_id": proj.id,
                "title": "Invalid",
                "branch": bad
            }),
        );
        let resp = handle_orch_create(&state, &req).await;
        assert!(resp.error.is_some(), "expected error for branch '{bad}'");
    }

    let dup_req = Request::new(
        3,
        "orch.create",
        json!({
            "project_id": proj.id,
            "title": "Dup",
            "branch": "feat/custom-1"
        }),
    );
    let dup_resp = handle_orch_create(&state, &dup_req).await;
    let err = dup_resp.error.expect("expected duplicate branch error");
    assert!(err.message.contains("already exists"));

    let _ = std::fs::remove_dir_all(&root);
}
