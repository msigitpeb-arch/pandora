use super::*;

#[test]
fn start_params_reads_agent_bypass_only_when_true() {
    let store = Store::open_in_memory().unwrap();
    let req = Request::new(1, "agent.start", json!({ "agent": "claude" }));

    let p = parse_start_params(&store, &req).unwrap();
    assert!(!p.opts.bypass);

    store
        .set_setting("agent.bypass.claude", &json!("true"))
        .unwrap();
    assert!(!parse_start_params(&store, &req).unwrap().opts.bypass);

    store
        .set_setting("agent.bypass.claude", &json!(false))
        .unwrap();
    assert!(!parse_start_params(&store, &req).unwrap().opts.bypass);

    store
        .set_setting("agent.bypass.claude", &json!(true))
        .unwrap();
    assert!(parse_start_params(&store, &req).unwrap().opts.bypass);

    let override_req = Request::new(
        2,
        "agent.start",
        json!({ "agent": "claude", "bypass": false }),
    );
    assert!(
        !parse_start_params(&store, &override_req)
            .unwrap()
            .opts
            .bypass
    );
}

#[tokio::test]
async fn agent_list_includes_chat_for_agy_and_claude() {
    let reg = Registry::builtin().unwrap();
    let store = Store::open_in_memory().unwrap();
    let resp = handle_list(&reg, &store, 1).await;
    let items = resp.result.unwrap();
    let arr = items.as_array().unwrap();
    let agy = arr.iter().find(|x| x["id"] == "agy").unwrap();
    assert_eq!(agy["chat"]["protocol"], "acp");
    assert_eq!(agy["chat"]["ack_required"], false);

    let claude = arr.iter().find(|x| x["id"] == "claude").unwrap();
    assert_eq!(claude["chat"]["protocol"], "claude_stream");
    assert_eq!(claude["chat"]["ack_required"], true);
    assert_eq!(claude["chat"]["ack"], false);
    assert!(!claude["chat"]["models"].as_array().unwrap().is_empty());
    assert!(!claude["effort_values"].as_array().unwrap().is_empty());
    assert!(claude["docs_url"].as_str().unwrap().starts_with("https://"));
    assert!(agy["docs_url"].as_str().unwrap().starts_with("https://"));
}

#[tokio::test]
async fn agent_list_reads_models_and_efforts_from_cache_after_acp_connect() {
    use std::sync::Arc;
    use tokio::sync::broadcast;

    use crate::session::SessionManager;
    use crate::store::orchestrator::NewOrchestrator;

    let reg = Arc::new(Registry::builtin().unwrap());
    let store = Arc::new(Store::open_in_memory().unwrap());
    let (events, _) = broadcast::channel(8);
    let proj = store.insert_project("/tmp/repo", "repo").unwrap();
    let orch = store
        .insert_orchestrator(NewOrchestrator {
            project_id: proj.id,
            number: 1,
            slug: Some("chat"),
            agent: "agy",
            worktree_path: Some("/tmp/wt"),
            branch: Some("pandora/or1-chat"),
        })
        .unwrap();
    store.set_orchestrator_open_in(orch.id, "chat").unwrap();

    let (cr, cw, agent_task) = spawn_fake_agy_with_options();
    let mgr = SessionManager::new(Arc::clone(&store), Arc::clone(&reg), events);
    mgr.attach_duplex(orch.id, cr, cw).await.unwrap();
    agent_task.await.unwrap();

    let resp = handle_list(&reg, &store, 2).await;
    let items = resp.result.unwrap();
    let agy = items
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["id"] == "agy")
        .unwrap();
    assert_eq!(
        agy["chat"]["models"],
        json!([{ "id": "g4", "name": "Gemini 4" }])
    );
    assert_eq!(
        agy["chat"]["effort_values"],
        json!([{ "id": "low", "name": "Low" }, { "id": "med", "name": "Medium" }])
    );
}

fn spawn_fake_agy_with_options() -> (
    tokio::io::ReadHalf<tokio::io::DuplexStream>,
    tokio::io::WriteHalf<tokio::io::DuplexStream>,
    tokio::task::JoinHandle<()>,
) {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    let (client_io, agent_io) = tokio::io::duplex(64 * 1024);
    let (cr, cw) = tokio::io::split(client_io);
    let (ar, mut aw) = tokio::io::split(agent_io);
    let handle = tokio::spawn(async move {
        let mut reader = BufReader::new(ar);
        let mut line = String::new();
        reader.read_line(&mut line).await.unwrap();
        let init: serde_json::Value = serde_json::from_str(&line).unwrap();
        let r1 = json!({ "jsonrpc": "2.0", "id": init["id"], "result": { "protocolVersion": 1, "agentCapabilities": {} } });
        aw.write_all(format!("{r1}\n").as_bytes()).await.unwrap();
        line.clear();
        reader.read_line(&mut line).await.unwrap();
        let new_req: serde_json::Value = serde_json::from_str(&line).unwrap();
        let r2 = json!({
            "jsonrpc": "2.0",
            "id": new_req["id"],
            "result": {
                "sessionId": "s-cache",
                "configOptions": [
                    { "id": "model", "category": "model", "type": "select", "currentValue": "g4", "options": [{ "value": "g4", "name": "Gemini 4" }] },
                    { "id": "thought_level", "category": "thought_level", "type": "select", "currentValue": "med", "options": [{ "value": "low", "name": "Low" }, { "value": "med", "name": "Medium" }] }
                ]
            }
        });
        aw.write_all(format!("{r2}\n").as_bytes()).await.unwrap();
        aw.flush().await.unwrap();
    });
    (cr, cw, handle)
}

#[tokio::test]
async fn agent_status_list_returns_tracked_panes() {
    use std::collections::HashMap;
    use std::sync::Arc;
    use tokio::sync::{broadcast, mpsc, watch};

    use crate::pty::PtyManager;
    use crate::rpc_router;
    use crate::server::CoreState;
    use crate::status::rules::AgentState;
    use crate::status::tracker::Debouncer;

    let (events, _) = broadcast::channel(8);
    let (shutdown, _) = watch::channel(None);
    let pty = PtyManager::new(events.clone());
    let store = Arc::new(Store::open_in_memory().unwrap());
    let registry = Arc::new(Registry::builtin().unwrap());
    let state = CoreState::new(events, shutdown, pty, store, registry, std::env::temp_dir());

    state
        .status
        .track_pane(10, "claude".into(), Default::default());
    state
        .status
        .track_pane(5, "codex".into(), Default::default());
    let mut debouncer = Debouncer::new();
    state.status.observe_screen_at(
        5,
        "codex",
        AgentState::Done,
        &mut debouncer,
        std::time::Instant::now(),
    );

    let (tx, mut rx) = mpsc::channel(4);
    let mut attached = HashMap::new();
    let req = Request::new(7, "agent.status_list", json!({}));
    assert!(rpc_router::dispatch(&state, &tx, &req, &mut attached).await);

    let msg = rx.recv().await.unwrap();
    let Message::Response(resp) = msg else {
        panic!("expected response");
    };
    assert_eq!(resp.id, 7);
    assert_eq!(
        resp.result.unwrap(),
        json!([
            { "pane_id": 5, "agent": "codex", "state": "done" },
            { "pane_id": 10, "agent": "claude", "state": null }
        ])
    );
}

#[test]
fn agent_list_marks_gemini_shim_unverified_with_reason_and_no_bypass() {
    use crate::agents::detect::evaluate_version;

    let reg = Registry::builtin().unwrap();
    let gemini = reg.get("gemini").unwrap().clone();
    let det = evaluate_version(
        &gemini,
        PathBuf::from("gemini"),
        Some("0.66.0 (Antigravity 1.4.12)".to_owned()),
    );
    let item = build_agent_list_item(gemini.clone(), det, false, None);
    let val = serde_json::to_value(&item).unwrap();

    assert_eq!(val["id"], "gemini");
    assert_eq!(val["installed"], true);
    assert_eq!(val["matches"], false);
    assert_eq!(val["verified"], false);
    assert_eq!(val["version"], "0.66.0 (Antigravity 1.4.12)");
    assert!(val["unverified_reason"]
        .as_str()
        .is_some_and(|r| r.contains("shim")));

    let default_args = build_args(&gemini, &LaunchOptions::default()).unwrap();
    assert!(default_args.is_empty());
}
