use pandora_proto::{Request, Response};
use serde::Deserialize;
use serde_json::json;

use super::rpc::{parse_params, to_json_resp};
use super::rpc_create::{save_orch_prefs, validate_chat_mode};
use crate::events::topics;
use crate::server::CoreState;
use crate::store::orchestrator::Orchestrator;
use crate::CoreError;

#[derive(Deserialize)]
struct SetChatParams {
    id: i64,
    agent: String,
    model: Option<String>,
    effort: Option<String>,
}

pub(super) async fn handle_orch_set_chat(state: &CoreState, req: &Request) -> Response {
    let p: SetChatParams = match parse_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    to_json_resp(req.id, set_chat(state, p).await)
}

async fn set_chat(state: &CoreState, p: SetChatParams) -> Result<Orchestrator, CoreError> {
    let agent = p.agent.trim();
    validate_chat_mode(state, agent)?;
    let mut orch = state
        .store
        .get_orchestrator(p.id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {}", p.id)))?;
    if orch.open_in == "chat" && orch.agent == agent {
        return Ok(orch);
    }
    ensure_no_active_surface(state, &orch).await?;
    state.store.set_orchestrator_agent(orch.id, agent)?;
    state.store.set_orchestrator_open_in(orch.id, "chat")?;
    orch.agent = agent.to_owned();
    orch.open_in = "chat".to_owned();
    save_orch_prefs(
        &state.store,
        orch.id,
        p.model.as_deref(),
        p.effort.as_deref(),
    )?;
    let _ = state.events.send(pandora_proto::Event::new(
        topics::ORCH_CHANGED,
        json!({ "orchestrator": &orch }),
    ));
    Ok(orch)
}

async fn ensure_no_active_surface(state: &CoreState, orch: &Orchestrator) -> Result<(), CoreError> {
    let live_pane = orch
        .pane_id
        .and_then(|id| u64::try_from(id).ok())
        .is_some_and(|pid| !state.pty.is_exited(pid).unwrap_or(true));
    if live_pane {
        return Err(CoreError::Invalid(
            "orchestrator already has a running terminal pane".into(),
        ));
    }
    if state.sessions.has_running_session(orch.id).await {
        return Err(CoreError::Invalid(
            "orchestrator chat session is already running".into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use pandora_proto::{Event, Request};
    use serde_json::json;
    use tokio::sync::{broadcast, watch};

    use super::handle_orch_set_chat;
    use crate::agents::Registry;
    use crate::events::topics;
    use crate::orch::rpc_create::handle_orch_create;
    use crate::project::git::git;
    use crate::project::ProjectService;
    use crate::pty::PtyManager;
    use crate::server::CoreState;
    use crate::store::orchestrator::{Orchestrator, NO_AGENT};
    use crate::store::Store;

    fn setup_state(label: &str) -> (std::path::PathBuf, Arc<Store>, Orchestrator, CoreState) {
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
        let req = Request::new(
            1,
            "orch.create",
            json!({ "project_id": proj.id, "title": "Blank" }),
        );
        let rt = tokio::runtime::Handle::current();
        let resp = tokio::task::block_in_place(|| rt.block_on(handle_orch_create(&state, &req)));
        let orch: Orchestrator = serde_json::from_value(resp.result.unwrap()).unwrap();
        assert_eq!(orch.agent, NO_AGENT);
        assert_eq!(orch.open_in, "terminal");
        (root, store, orch, state)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn orch_set_chat_succeeds_for_agy_and_is_idempotent() {
        let (root, store, orch, state) = setup_state("set-chat-agy");
        let mut rx = state.events.subscribe();
        let req = Request::new(
            2,
            "orch.set_chat",
            json!({
                "id": orch.id,
                "agent": "agy",
                "model": "gemini-4-hydrogen",
                "effort": "high"
            }),
        );
        let resp = handle_orch_set_chat(&state, &req).await;
        let updated: Orchestrator = serde_json::from_value(resp.result.unwrap()).unwrap();
        assert_eq!(updated.agent, "agy");
        assert_eq!(updated.open_in, "chat");
        assert_eq!(
            store
                .get_setting(&format!("orch.{}.model", orch.id))
                .unwrap(),
            Some(json!("gemini-4-hydrogen"))
        );
        assert_eq!(
            store
                .get_setting(&format!("orch.{}.effort", orch.id))
                .unwrap(),
            Some(json!("high"))
        );
        let ev = rx.recv().await.unwrap();
        assert_eq!(ev.topic, topics::ORCH_CHANGED);
        assert_eq!(ev.data["orchestrator"]["open_in"], "chat");

        let again = Request::new(3, "orch.set_chat", json!({ "id": orch.id, "agent": "agy" }));
        let again_resp = handle_orch_set_chat(&state, &again).await;
        let same: Orchestrator = serde_json::from_value(again_resp.result.unwrap()).unwrap();
        assert_eq!(same, updated);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn orch_set_chat_rejects_agent_without_structured() {
        let (root, _store, orch, state) = setup_state("set-chat-gemini");
        let req = Request::new(
            2,
            "orch.set_chat",
            json!({ "id": orch.id, "agent": "gemini" }),
        );
        let resp = handle_orch_set_chat(&state, &req).await;
        assert!(resp.error.is_some());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn orch_set_chat_allows_claude_by_default_and_rejects_when_turned_off() {
        let (root, store, orch, state) = setup_state("set-chat-claude");
        store
            .set_setting("agent.structured_ack.claude", &json!(false))
            .unwrap();
        let req = Request::new(
            2,
            "orch.set_chat",
            json!({ "id": orch.id, "agent": "claude" }),
        );
        let resp = handle_orch_set_chat(&state, &req).await;
        let err = resp.error.expect("claude when turned off must fail");
        assert_eq!(
            err.message,
            "Chat for Claude Code is turned off. Turn it on in Settings > Chat UI."
        );

        store.delete_setting("agent.structured_ack.claude").unwrap();
        let ok_resp = handle_orch_set_chat(&state, &req).await;
        let updated: Orchestrator = serde_json::from_value(ok_resp.result.unwrap()).unwrap();
        assert_eq!(updated.agent, "claude");
        assert_eq!(updated.open_in, "chat");
        let _ = std::fs::remove_dir_all(&root);
    }
}
