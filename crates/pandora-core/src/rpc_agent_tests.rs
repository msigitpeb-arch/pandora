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

struct FakeAgentHarness {
    dir: PathBuf,
    state: crate::server::CoreState,
    next_id: u64,
}

impl FakeAgentHarness {
    fn new(label: &str) -> Self {
        use std::sync::Arc;
        use tokio::sync::{broadcast, watch};

        let dir =
            std::env::temp_dir().join(format!("pandora-rpc-agent-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let agents_dir = dir.join("agents");
        std::fs::create_dir_all(&agents_dir).unwrap();
        write_fake_agent_specs(&agents_dir);

        let (events, _) = broadcast::channel(16);
        let (shutdown, _) = watch::channel(None);
        let store = Arc::new(Store::open_in_memory().unwrap());
        let pty = PtyManager::with_store(events.clone(), Arc::clone(&store)).unwrap();
        let registry = Arc::new(Registry::load(&dir).unwrap());
        let state =
            crate::server::CoreState::new(events, shutdown, pty, store, registry, dir.clone());
        Self {
            dir,
            state,
            next_id: 1,
        }
    }

    async fn dispatch(&mut self, params: serde_json::Value) -> Response {
        use std::collections::HashMap;
        use tokio::sync::mpsc;

        let id = self.next_id;
        self.next_id += 1;
        let req = Request::new(id, "agent.start", params);
        let (tx, mut rx) = mpsc::channel(4);
        let mut attached = HashMap::new();
        assert!(crate::rpc_router::dispatch(&self.state, &tx, &req, &mut attached).await);
        match rx.recv().await.unwrap() {
            Message::Response(resp) => resp,
            other => panic!("expected response, got {other:?}"),
        }
    }
}

impl Drop for FakeAgentHarness {
    fn drop(&mut self) {
        let _ = self.state.pty().kill_all();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn fake_binary_and_default_args(agents_dir: &std::path::Path) -> (&'static str, Vec<String>) {
    #[cfg(windows)]
    {
        let script = agents_dir.join("noop.cmd");
        std::fs::write(&script, "@echo off\r\nexit /b 0\r\n").unwrap();
        let args = vec![
            "/d".into(),
            "/q".into(),
            "/c".into(),
            script.to_string_lossy().into_owned(),
        ];
        ("cmd", args)
    }
    #[cfg(not(windows))]
    {
        let script = agents_dir.join("noop.sh");
        std::fs::write(&script, "#!/bin/sh\nexit 0\n").unwrap();
        ("sh", vec![script.to_string_lossy().into_owned()])
    }
}

fn write_fake_agent_specs(agents_dir: &std::path::Path) {
    let (bin, default_args) = fake_binary_and_default_args(agents_dir);
    let args_toml = default_args
        .iter()
        .map(|a| format!("{a:?}"))
        .collect::<Vec<_>>()
        .join(", ");
    let base = |id: &str| {
        format!("id = {id:?}\nname = {id:?}\nbinary = {bin:?}\nversion_pattern = \".*\"\ndefault_args = [{args_toml}]\n")
    };
    let resumable = format!(
        "{}[model]\nflag = \"--model\"\n[effort]\nflag = \"--effort\"\nvalues = [\"low\", \"high\"]\n[bypass]\nargs = [\"--yolo\"]\n[resume]\nlast = [\"--continue\"]\n",
        base("fake_resumable")
    );
    let empty_resume = format!(
        "{}[resume]\nby_id = [\"--resume\", \"{{id}}\"]\n",
        base("fake_empty_resume")
    );
    std::fs::write(agents_dir.join("fake_resumable.toml"), resumable).unwrap();
    std::fs::write(
        agents_dir.join("fake_no_resume.toml"),
        base("fake_no_resume"),
    )
    .unwrap();
    std::fs::write(agents_dir.join("fake_empty_resume.toml"), empty_resume).unwrap();
}

#[tokio::test]
async fn agent_start_resume_last_adds_flag_and_sets_resumed() {
    let mut h = FakeAgentHarness::new("resume-ok");
    let (_, default_args) = fake_binary_and_default_args(&h.dir.join("agents"));
    let resp = h
        .dispatch(json!({
            "agent": "fake_resumable",
            "cwd": h.dir,
            "model": "m1",
            "effort": "high",
            "bypass": true,
            "resume": "last"
        }))
        .await;
    assert!(resp.error.is_none(), "{:?}", resp.error);
    let result = resp.result.unwrap();
    assert_eq!(result["resumed"], true);
    let pane_id = result["pane_id"].as_u64().unwrap();
    let panes = h.state.pty().list().unwrap();
    let pane = panes.iter().find(|p| p.id == pane_id).unwrap();
    let mut expected = default_args;
    expected
        .extend(["--model", "m1", "--effort", "high", "--continue", "--yolo"].map(str::to_owned));
    assert_eq!(pane.args, expected);
}

#[tokio::test]
async fn agent_start_without_resume_keeps_args_and_sets_resumed_false() {
    let mut h = FakeAgentHarness::new("no-resume-opt");
    let (_, default_args) = fake_binary_and_default_args(&h.dir.join("agents"));
    let resp = h
        .dispatch(json!({
            "agent": "fake_resumable",
            "cwd": h.dir,
            "model": "m1",
            "effort": "low",
            "bypass": false
        }))
        .await;
    assert!(resp.error.is_none(), "{:?}", resp.error);
    let result = resp.result.unwrap();
    assert_eq!(result["resumed"], false);
    let pane_id = result["pane_id"].as_u64().unwrap();
    let panes = h.state.pty().list().unwrap();
    let pane = panes.iter().find(|p| p.id == pane_id).unwrap();
    let mut expected = default_args;
    expected.extend(["--model", "m1", "--effort", "low"].map(str::to_owned));
    assert_eq!(pane.args, expected);
}

#[tokio::test]
async fn agent_start_resume_unsupported_returns_error_without_spawning() {
    let mut h = FakeAgentHarness::new("resume-unsupported");
    for agent in ["fake_no_resume", "fake_empty_resume"] {
        let resp = h
            .dispatch(json!({ "agent": agent, "cwd": h.dir, "resume": "last" }))
            .await;
        assert!(resp.result.is_none());
        let err = resp.error.unwrap();
        assert_eq!(err.code, ErrorCode::InvalidMessage);
        assert!(
            err.message.contains("resume_unsupported"),
            "got: {}",
            err.message
        );
    }
    assert!(h.state.pty().list().unwrap().is_empty());
    assert!(h.state.store.list_panes().unwrap().is_empty());
}

#[tokio::test]
async fn agent_start_rejects_unknown_resume_value_as_invalid_params() {
    let mut h = FakeAgentHarness::new("resume-invalid");
    for bad in [json!("latest"), json!(""), json!(123)] {
        let resp = h
            .dispatch(json!({ "agent": "fake_resumable", "cwd": h.dir, "resume": bad }))
            .await;
        assert!(resp.result.is_none());
        let err = resp.error.unwrap();
        assert_eq!(err.code, ErrorCode::InvalidMessage);
        assert!(
            err.message.contains("invalid params"),
            "got: {}",
            err.message
        );
    }
    assert!(h.state.pty().list().unwrap().is_empty());
}
