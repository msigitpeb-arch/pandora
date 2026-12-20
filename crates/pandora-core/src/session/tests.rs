mod acp_config_and_errors;
mod acp_flow;
mod auto_allow;
mod auto_title;
mod cancel_force_stop;
mod claude_dedupe;
mod claude_flow;
mod codex_flow;
mod orch_open_in;
mod switch_ack;
mod switch_agent;

use std::sync::Arc;
use std::time::Duration;

use pandora_proto::Event;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, ReadHalf, WriteHalf};
use tokio::sync::broadcast;

use super::item::{ItemKind, PermissionStatus, SessionState};
use super::process::build_structured_args;
use super::SessionManager;
use crate::agents::Registry;
use crate::store::orchestrator::NewOrchestrator;
use crate::store::Store;

pub(super) struct FakeAgent {
    pub reader: BufReader<ReadHalf<DuplexStream>>,
    pub writer: WriteHalf<DuplexStream>,
}

impl FakeAgent {
    pub async fn read_rpc(&mut self) -> Value {
        let mut line = String::new();
        let n = self.reader.read_line(&mut line).await.unwrap();
        assert!(n > 0, "unexpected eof from client");
        serde_json::from_str(&line).unwrap()
    }

    pub async fn write_rpc(&mut self, val: Value) {
        let mut line = serde_json::to_string(&val).unwrap();
        line.push('\n');
        self.writer.write_all(line.as_bytes()).await.unwrap();
        self.writer.flush().await.unwrap();
    }

    pub async fn handshake(&mut self, session_id: &str) {
        let init = self.read_rpc().await;
        assert_eq!(init["method"], "initialize");
        self.write_rpc(json!({
            "jsonrpc": "2.0",
            "id": init["id"],
            "result": { "protocolVersion": 1, "agentCapabilities": { "loadSession": true } }
        }))
        .await;
        let new_req = self.read_rpc().await;
        assert_eq!(new_req["method"], "session/new");
        self.write_rpc(json!({
            "jsonrpc": "2.0",
            "id": new_req["id"],
            "result": { "sessionId": session_id }
        }))
        .await;
    }

    pub async fn send_update(&mut self, update: Value) {
        self.write_rpc(json!({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": { "update": update }
        }))
        .await;
    }

    pub async fn send_text_chunk(&mut self, text: &str) {
        self.send_update(json!({
            "sessionUpdate": "agent_message_chunk",
            "content": { "type": "text", "text": text }
        }))
        .await;
    }

    pub async fn end_turn(&mut self, id: &Value, stop_reason: &str) {
        self.write_rpc(json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "stopReason": stop_reason }
        }))
        .await;
    }
}

pub(super) fn setup_chat_env(
    agent: &str,
) -> (Arc<Store>, Arc<Registry>, broadcast::Sender<Event>, i64) {
    let store = Arc::new(Store::open_in_memory().unwrap());
    let registry = Arc::new(Registry::builtin().unwrap());
    let (events, _) = broadcast::channel(64);
    let proj = store.insert_project("/tmp/repo", "repo").unwrap();
    let orch = store
        .insert_orchestrator(NewOrchestrator {
            project_id: proj.id,
            number: 1,
            slug: Some("chat"),
            agent,
            worktree_path: Some("/tmp/wt"),
            branch: Some("pandora/or1-chat"),
        })
        .unwrap();
    store.set_orchestrator_open_in(orch.id, "chat").unwrap();
    (store, registry, events, orch.id)
}

pub(super) fn split_acp_pair(
    agent: &str,
) -> (
    SessionManager,
    i64,
    ReadHalf<DuplexStream>,
    WriteHalf<DuplexStream>,
    FakeAgent,
) {
    let (store, registry, events, orch_id) = setup_chat_env(agent);
    let mgr = SessionManager::new(store, registry, events);
    let (client_io, agent_io) = tokio::io::duplex(64 * 1024);
    let (cr, cw) = tokio::io::split(client_io);
    let (ar, aw) = tokio::io::split(agent_io);
    let fake = FakeAgent {
        reader: BufReader::new(ar),
        writer: aw,
    };
    (mgr, orch_id, cr, cw, fake)
}

pub(super) async fn wait_for_idle(mgr: &SessionManager, orch_id: i64) {
    for _ in 0..50 {
        if mgr.history(orch_id).await.unwrap().state == SessionState::Idle {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("session did not reach idle");
}

pub(super) async fn wait_for_blocked(mgr: &SessionManager, orch_id: i64) -> String {
    for _ in 0..50 {
        let hist = mgr.history(orch_id).await.unwrap();
        if hist.state == SessionState::Blocked {
            for item in hist.items {
                if let ItemKind::Permission {
                    request_id,
                    status: PermissionStatus::Pending,
                    ..
                } = item.kind
                {
                    return request_id;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("session did not reach blocked");
}

#[test]
fn structured_launch_args_respect_bypass_setting() {
    let reg = Registry::builtin().unwrap();
    let agy = reg.get("agy").unwrap();
    let without = build_structured_args(agy, false).unwrap();
    assert_eq!(without, vec!["acp"]);

    let with_bypass = build_structured_args(agy, true).unwrap();
    assert_eq!(with_bypass, vec!["acp", "--dangerously-skip-permissions"]);
}
