use super::*;
use crate::project::git::git;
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
