use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use super::super::adapter::ModelOption;
use super::super::item::{ItemKind, SessionState};
use super::super::paths::relativize_tool_title;
use super::super::SessionManager;
use super::{split_acp_pair, wait_for_idle, FakeAgent};
use crate::agents::Registry;
use crate::store::orchestrator::NewOrchestrator;
use crate::store::Store;

fn agy_session_new_result(session_id: &str) -> Value {
    json!({
        "sessionId": session_id,
        "models": {
            "availableModels": [
                { "modelId": "gemini-4-hydrogen-high", "name": "Gemini 4 Hydrogen High" },
                { "modelId": "gemini-4-hydrogen-medium", "name": "Gemini 4 Hydrogen Medium" }
            ],
            "currentModelId": "gemini-4-hydrogen-high"
        },
        "configOptions": [
            {
                "id": "model",
                "category": "model",
                "type": "select",
                "currentValue": "gemini-4-hydrogen",
                "options": [{ "value": "gemini-4-hydrogen", "name": "Gemini 4 Hydrogen" }]
            },
            {
                "id": "thought_level",
                "category": "thought_level",
                "type": "select",
                "currentValue": "high",
                "options": [
                    { "value": "low", "name": "Low" },
                    { "value": "medium", "name": "Medium" },
                    { "value": "high", "name": "High" },
                    { "value": "xhigh", "name": "Extra" }
                ]
            },
            {
                "id": "mode",
                "category": "mode",
                "type": "select",
                "currentValue": "default",
                "options": [{ "value": "default", "name": "Default" }]
            }
        ]
    })
}

async fn agy_handshake(agent: &mut FakeAgent, session_id: &str) {
    let init = agent.read_rpc().await;
    assert_eq!(init["method"], "initialize");
    agent
        .write_rpc(json!({
            "jsonrpc": "2.0",
            "id": init["id"],
            "result": { "protocolVersion": 1, "agentCapabilities": { "loadSession": true } }
        }))
        .await;
    let new_req = agent.read_rpc().await;
    assert_eq!(new_req["method"], "session/new");
    agent
        .write_rpc(json!({
            "jsonrpc": "2.0",
            "id": new_req["id"],
            "result": agy_session_new_result(session_id)
        }))
        .await;
}

#[tokio::test]
async fn agy_config_options_apply_saved_effort_and_complete_turn() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    mgr.store
        .set_setting(&format!("orch.{orch_id}.effort"), &json!("medium"))
        .unwrap();
    let agent_task = tokio::spawn(async move {
        agy_handshake(&mut agent, "sess-agy").await;
        let cfg = agent.read_rpc().await;
        assert_eq!(cfg["method"], "session/set_config_option");
        assert_eq!(cfg["params"]["configId"], "thought_level");
        assert_eq!(cfg["params"]["value"], "medium");
        agent
            .write_rpc(json!({ "jsonrpc": "2.0", "id": cfg["id"], "result": {} }))
            .await;
        let prompt = agent.read_rpc().await;
        assert_eq!(prompt["method"], "session/prompt");
        agent.send_text_chunk("siap").await;
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "cek".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(
        hist.models,
        vec![ModelOption::new("gemini-4-hydrogen", "Gemini 4 Hydrogen")]
    );
    assert_eq!(hist.current_model.as_deref(), Some("gemini-4-hydrogen"));
    assert_eq!(hist.current_effort.as_deref(), Some("medium"));
    assert!(hist.items.iter().any(
        |i| matches!(&i.kind, ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "end_turn")
    ));
}

#[tokio::test]
async fn agy_history_uses_config_options_models_and_effort_names() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    let agent_task = tokio::spawn(async move {
        agy_handshake(&mut agent, "sess-agy-hist").await;
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    agent_task.await.unwrap();

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(
        hist.models,
        vec![ModelOption::new("gemini-4-hydrogen", "Gemini 4 Hydrogen")]
    );
    assert_eq!(
        hist.effort_values,
        vec![
            ModelOption::new("low", "Low"),
            ModelOption::new("medium", "Medium"),
            ModelOption::new("high", "High"),
            ModelOption::new("xhigh", "Extra"),
        ]
    );
    assert_eq!(hist.current_effort.as_deref(), Some("high"));
}

#[tokio::test]
async fn invalid_saved_effort_is_ignored_and_deleted() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    mgr.store
        .set_setting(&format!("orch.{orch_id}.effort"), &json!("max"))
        .unwrap();
    let agent_task = tokio::spawn(async move {
        agy_handshake(&mut agent, "sess-invalid-effort").await;
        let prompt = agent.read_rpc().await;
        assert_eq!(prompt["method"], "session/prompt");
        agent.end_turn(&prompt["id"], "end_turn").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "cek".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let key = format!("orch.{orch_id}.effort");
    assert!(mgr.store.get_setting(&key).unwrap().is_none());
}

struct TempDir(PathBuf);
impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn setup_failing_agy_mgr() -> (TempDir, SessionManager, i64) {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("pandora-acp-fail-{}-{nanos}", std::process::id()));
    let agents_dir = dir.join("agents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    let (bin, args) = if cfg!(windows) {
        ("cmd", r#"["/c", "echo boom 1>&2 && exit 1"]"#)
    } else {
        ("sh", r#"["-c", "echo boom 1>&2; exit 1"]"#)
    };
    let toml = format!(
        "id = \"agy\"\nname = \"Agy\"\nbinary = \"{bin}\"\nversion_args = [\"--version\"]\n\
         version_pattern = '(\\d+)'\n[structured]\nprotocol = \"acp\"\nargs = {args}\n"
    );
    std::fs::write(agents_dir.join("agy.toml"), toml).unwrap();

    let store = Arc::new(Store::open_in_memory().unwrap());
    let registry = Arc::new(Registry::load(&dir).unwrap());
    assert_eq!(registry.get("agy").unwrap().binary, bin);
    let (events, _) = tokio::sync::broadcast::channel(64);
    let proj = store.insert_project("/tmp/repo", "repo").unwrap();
    let wt = dir.to_string_lossy().into_owned();
    let orch = store
        .insert_orchestrator(NewOrchestrator {
            project_id: proj.id,
            number: 1,
            slug: Some("fail"),
            agent: "agy",
            worktree_path: Some(&wt),
            branch: Some("pandora/or1-fail"),
        })
        .unwrap();
    store.set_orchestrator_open_in(orch.id, "chat").unwrap();
    (
        TempDir(dir),
        SessionManager::new(store, registry, events),
        orch.id,
    )
}

#[tokio::test]
async fn process_exit_before_initialize_closes_turn_with_error() {
    let (_tmp, mgr, orch_id) = setup_failing_agy_mgr();

    assert!(mgr.send(orch_id, "cek".into()).await.is_err());
    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(hist.state, SessionState::Exited);
    assert_eq!(hist.items.len(), 3);
    assert!(matches!(&hist.items[0].kind, ItemKind::User { text, .. } if text == "cek"));
    assert!(matches!(&hist.items[1].kind, ItemKind::Error { .. }));
    assert!(matches!(
        &hist.items[2].kind,
        ItemKind::TurnEnd { stop_reason, .. } if stop_reason == "error"
    ));

    mgr.stop_orchestrator(orch_id).await;
    let reloaded = mgr.history(orch_id).await.unwrap();
    assert_eq!(reloaded.items, hist.items);
}

#[test]
fn relativize_tool_title_normalizes_worktree_paths() {
    let wt = Path::new(r"C:\Users\x\wt");
    assert_eq!(
        relativize_tool_title("/C:/Users/x/wt/hitung.py", wt),
        "hitung.py"
    );
    assert_eq!(
        relativize_tool_title("file:///C:/Users/x/wt/src/a.rs#L1", wt),
        "src/a.rs#L1"
    );
    assert_eq!(
        relativize_tool_title("File /C:/Users/x/wt/hitung.py", wt),
        "File hitung.py"
    );
    assert_eq!(
        relativize_tool_title(r"Read C:\Users\x\other\a.py", wt),
        r"Read C:\Users\x\other\a.py"
    );
    assert_eq!(
        relativize_tool_title("/C:/Users/x/wt2/a.py", wt),
        "/C:/Users/x/wt2/a.py"
    );
}

#[tokio::test]
async fn set_model_rejects_unavailable_model_without_saving_or_sending() {
    let (store, registry, events, orch_id) = super::setup_chat_env("claude");
    let cache = json!({
        "models": [
            { "id": "sonnet", "name": "Sonnet 5" },
            {
                "id": "cc-update-required-1",
                "name": "Opus 5.5",
                "unavailable": "Update to 2.1.280+ to use Opus 5.5"
            }
        ],
        "effort_values": []
    });
    store
        .set_setting("agent.claude.models_cache", &cache)
        .unwrap();
    let mgr = SessionManager::new(Arc::clone(&store), registry, events);

    let err = mgr
        .set_model(orch_id, Some("cc-update-required-1"), None)
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "Opus 5.5 needs a newer CLI: Update to 2.1.280+ to use Opus 5.5"
    );
    assert_eq!(
        store.get_setting(&format!("orch.{orch_id}.model")).unwrap(),
        None
    );

    mgr.set_model(orch_id, Some("sonnet"), None).await.unwrap();
    assert_eq!(
        store.get_setting(&format!("orch.{orch_id}.model")).unwrap(),
        Some(json!("sonnet"))
    );
}

#[tokio::test]
async fn invalid_saved_acp_model_is_deleted_and_emits_status_notice() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("agy");
    mgr.store
        .set_setting(&format!("orch.{orch_id}.model"), &json!("missing-model"))
        .unwrap();
    let agent_task = tokio::spawn(async move {
        agy_handshake(&mut agent, "sess-bad-model").await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    agent_task.await.unwrap();

    let key = format!("orch.{orch_id}.model");
    assert!(mgr.store.get_setting(&key).unwrap().is_none());
    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(hist.current_model.as_deref(), Some("gemini-4-hydrogen"));
    assert!(hist.items.iter().any(|i| matches!(
        &i.kind,
        ItemKind::Status { text }
            if text == "Antigravity didn't accept model missing-model. Using Gemini 4 Hydrogen instead."
    )));
}

#[tokio::test]
async fn acp_session_models_are_not_overwritten_by_resync_cache() {
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("opencode");
    mgr.store
        .set_setting("agent.opencode.models_meta", &json!({ "probed": true }))
        .unwrap();
    mgr.store
        .set_setting(
            "agent.opencode.models_cache",
            &json!({
                "models": [{ "id": "stale-resync-model", "name": "Stale Resync" }],
                "effort_values": []
            }),
        )
        .unwrap();
    let agent_task = tokio::spawn(async move {
        let init = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": init["id"],
                "result": { "protocolVersion": 1, "agentCapabilities": { "loadSession": true } }
            }))
            .await;
        let new_req = agent.read_rpc().await;
        agent
            .write_rpc(json!({
                "jsonrpc": "2.0",
                "id": new_req["id"],
                "result": {
                    "sessionId": "sess-oc",
                    "models": {
                        "availableModels": [
                            { "modelId": "opencode/big-pickle", "name": "Big Pickle" }
                        ],
                        "currentModelId": "opencode/big-pickle"
                    }
                }
            }))
            .await;
    });

    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    agent_task.await.unwrap();

    let hist = mgr.history(orch_id).await.unwrap();
    assert_eq!(
        hist.models,
        vec![ModelOption::new("opencode/big-pickle", "Big Pickle")]
    );
    assert_eq!(hist.current_model.as_deref(), Some("opencode/big-pickle"));
}
