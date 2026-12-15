mod common;

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use common::orch_setup::TempOrchEnv;
use pandora_core::agents::Registry;
use pandora_core::pty::PtyManager;
use pandora_core::server::{self, CoreState, Exit};
use pandora_core::store::Store;
use pandora_proto::{Event, Message, Request};
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinHandle;
use tokio::time::Instant;

struct ParallelHarness {
    env: TempOrchEnv,
    state: Arc<CoreState>,
    events_tx: broadcast::Sender<Event>,
    out_tx: mpsc::Sender<Message>,
    out_rx: mpsc::Receiver<Message>,
    attached: HashMap<u64, JoinHandle<()>>,
    next_id: u64,
}

impl ParallelHarness {
    fn new(label: &str) -> Self {
        let env = TempOrchEnv::new(label);
        register_fake_status_agent(&env.data_dir, "fake_a", "Fake Agent A");
        register_fake_status_agent(&env.data_dir, "fake_b", "Fake Agent B");
        let (events_tx, _) = broadcast::channel(128);
        let (shutdown_tx, _) = watch::channel(None::<Exit>);
        let store = Arc::new(Store::open(&env.data_dir.join("pandora.db")).unwrap());
        let pty = PtyManager::with_store(events_tx.clone(), Arc::clone(&store)).unwrap();
        let registry = Arc::new(Registry::load(&env.data_dir).unwrap());
        let state = Arc::new(CoreState::new(
            events_tx.clone(),
            shutdown_tx,
            pty,
            store,
            registry,
            env.data_dir.clone(),
        ));
        let (out_tx, out_rx) = mpsc::channel(64);
        Self {
            env,
            state,
            events_tx,
            out_tx,
            out_rx,
            attached: HashMap::new(),
            next_id: 1,
        }
    }

    async fn ok(&mut self, method: &str, params: Value) -> Value {
        let id = self.next_id;
        self.next_id += 1;
        let req = Request::new(id, method, params);
        let keep = server::dispatch(&self.state, &self.out_tx, &req, &mut self.attached).await;
        assert!(keep);
        match self.out_rx.recv().await.unwrap() {
            Message::Response(resp) => {
                assert!(resp.error.is_none(), "{method} failed: {:?}", resp.error);
                resp.result.unwrap()
            }
            other => panic!("expected response, got {other:?}"),
        }
    }

    async fn wait_status(&mut self, pane_id: u64, expected: &str, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        loop {
            let res = self.ok("agent.status", json!({ "pane_id": pane_id })).await;
            if res["state"].as_str() == Some(expected) {
                return;
            }
            assert!(
                Instant::now() < deadline,
                "timed out waiting for {expected} on pane {pane_id}; status={res}"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

fn register_fake_status_agent(data_dir: &Path, id: &str, name: &str) {
    let agents_dir = data_dir.join("agents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    let (binary, default_args) = write_status_script(&agents_dir, id);
    let args_toml = default_args
        .iter()
        .map(|a| format!("{a:?}"))
        .collect::<Vec<_>>()
        .join(", ");
    let toml = format!(
        "id = {id:?}\nname = {name:?}\nbinary = {binary:?}\nversion_pattern = \".*\"\ndefault_args = [{args_toml}]\n\n[status]\nworking = [\"Running command\\\\.\\\\.\\\\.\"]\nblocked = [\"Allow tool\\\\? \\\\[y/n\\\\]\"]\nidle = [\"^>\\\\s*$\"]\n"
    );
    std::fs::write(agents_dir.join(format!("{id}.toml")), toml).unwrap();
}

#[cfg(windows)]
fn write_status_script(agents_dir: &Path, id: &str) -> (&'static str, Vec<String>) {
    let script = agents_dir.join(format!("{id}.cmd"));
    let body = "@echo off\r\nsetlocal enabledelayedexpansion\r\necho Running command...\r\n:loop\r\nset \"line=\"\r\nset /p \"line=\"\r\nif \"!line!\"==\"block\" echo Allow tool? [y/n]\r\nif \"!line!\"==\"idle\" (\r\n  for /l %%i in (1,1,26) do echo step %%i\r\n  echo ^>\r\n)\r\ngoto loop\r\n";
    std::fs::write(&script, body).unwrap();
    (
        "cmd",
        vec![
            "/d".into(),
            "/q".into(),
            "/k".into(),
            script.to_string_lossy().into_owned(),
        ],
    )
}

#[cfg(not(windows))]
fn write_status_script(agents_dir: &Path, id: &str) -> (&'static str, Vec<String>) {
    let script = agents_dir.join(format!("{id}.sh"));
    let body = "#!/bin/sh\necho 'Running command...'\nwhile IFS= read -r line; do\n  case \"$line\" in\n    *block*) echo 'Allow tool? [y/n]' ;;\n    *idle*)\n      i=1\n      while [ \"$i\" -le 26 ]; do\n        echo \"step $i\"\n        i=$((i + 1))\n      done\n      echo '>'\n      ;;\n  esac\ndone\n";
    std::fs::write(&script, body).unwrap();
    ("sh", vec![script.to_string_lossy().into_owned()])
}

fn find_status_state(list: &Value, pane_id: u64) -> Option<String> {
    list.as_array()?
        .iter()
        .find(|item| item["pane_id"].as_u64() == Some(pane_id))
        .and_then(|item| item["state"].as_str().map(str::to_owned))
}

async fn create_orch_worktree(
    h: &mut ParallelHarness,
    project_id: i64,
    name: &str,
) -> (i64, String) {
    let orch = h
        .ok(
            "orch.create",
            json!({ "project_id": project_id, "name": name, "branch": name, "start": false }),
        )
        .await;
    let id = orch["id"].as_i64().unwrap();
    let wt = orch["worktree_path"].as_str().unwrap().to_owned();
    assert!(Path::new(&wt).is_dir());
    (id, wt)
}

async fn start_agent_in_orch(h: &mut ParallelHarness, agent: &str, orch_id: i64) -> u64 {
    h.ok(
        "agent.start",
        json!({ "agent": agent, "orchestrator_id": orch_id }),
    )
    .await["pane_id"]
        .as_u64()
        .unwrap()
}

async fn verify_status_transitions(h: &mut ParallelHarness, p1: u64, p2: u64) {
    let timeout = Duration::from_secs(5);
    h.wait_status(p1, "working", timeout).await;
    h.wait_status(p2, "working", timeout).await;
    let list = h.ok("agent.status_list", json!({})).await;
    assert_eq!(find_status_state(&list, p1).as_deref(), Some("working"));
    assert_eq!(find_status_state(&list, p2).as_deref(), Some("working"));

    h.ok("pane.write", json!({ "id": p1, "data": "block\r" }))
        .await;
    h.wait_status(p1, "blocked", timeout).await;
    h.wait_status(p2, "working", timeout).await;

    h.ok("pane.write", json!({ "id": p1, "data": "idle\r" }))
        .await;
    h.wait_status(p1, "idle", timeout).await;
    h.wait_status(p2, "working", timeout).await;
}

async fn verify_orch_remove_cleanup(
    h: &mut ParallelHarness,
    project_id: i64,
    orches: [(i64, &str, u64); 2],
) {
    for (orch_id, _, _) in orches {
        h.ok("orch.remove", json!({ "id": orch_id, "force": true }))
            .await;
    }
    for (_, wt, _) in orches {
        assert!(!Path::new(wt).exists());
    }
    let panes = h.ok("pane.list", json!({})).await;
    assert!(panes.as_array().unwrap().is_empty());
    let remaining = h.ok("orch.list", json!({ "project_id": project_id })).await;
    assert!(remaining.as_array().unwrap().is_empty());
    for (_, _, pane_id) in orches {
        h.wait_status(pane_id, "done", Duration::from_secs(5)).await;
    }
}

#[tokio::test]
async fn parallel_agents_start_status_transitions_and_orch_remove_cleanup() {
    let mut h = ParallelHarness::new("parallel");
    let mut events_rx = h.events_tx.subscribe();
    let repo_path = h.env.repo.clone();
    let project_id = h.ok("project.add", json!({ "path": repo_path })).await["id"]
        .as_i64()
        .unwrap();

    let (o1_id, wt1) = create_orch_worktree(&mut h, project_id, "wt-a").await;
    let (o2_id, wt2) = create_orch_worktree(&mut h, project_id, "wt-b").await;
    assert_ne!(wt1, wt2);

    let p1 = start_agent_in_orch(&mut h, "fake_a", o1_id).await;
    let p2 = start_agent_in_orch(&mut h, "fake_b", o2_id).await;
    assert_ne!(p1, p2);

    verify_status_transitions(&mut h, p1, p2).await;
    verify_orch_remove_cleanup(&mut h, project_id, [(o1_id, &wt1, p1), (o2_id, &wt2, p2)]).await;

    let mut saw_status_changed = false;
    while let Ok(ev) = events_rx.try_recv() {
        if ev.topic == "status_changed" {
            saw_status_changed = true;
            break;
        }
    }
    assert!(saw_status_changed);
}
