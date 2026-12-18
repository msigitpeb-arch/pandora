use serde_json::json;

use super::super::item::{ItemKind, SessionItem};
use super::claude_flow::{
    assert_single_agent_text, read_claude_user, send_assistant_text, send_claude_result,
    send_stream_event,
};
use super::{split_acp_pair, wait_for_idle, FakeAgent};

pub(super) async fn send_text_delta_at(agent: &mut FakeAgent, index: u64, text: &str) {
    send_stream_event(
        agent,
        json!({
            "type": "content_block_delta",
            "index": index,
            "delta": { "type": "text_delta", "text": text }
        }),
    )
    .await;
}

async fn send_thinking_then_text_stream(agent: &mut FakeAgent) {
    send_stream_event(
        agent,
        json!({ "type": "message_start", "message": { "id": "msg-1" } }),
    )
    .await;
    send_stream_event(
        agent,
        json!({ "type": "content_block_start", "index": 0, "content_block": { "type": "thinking" } }),
    )
    .await;
    send_stream_event(
        agent,
        json!({ "type": "content_block_delta", "index": 0, "delta": { "type": "thinking_delta", "thinking": "hmm" } }),
    )
    .await;
    send_stream_event(
        agent,
        json!({ "type": "content_block_start", "index": 1, "content_block": { "type": "text" } }),
    )
    .await;
    send_text_delta_at(agent, 1, "Halo ").await;
    send_text_delta_at(agent, 1, "dunia").await;
}

async fn run_halo_turn<F, Fut>(script: F) -> Vec<SessionItem>
where
    F: FnOnce(FakeAgent) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = ()> + Send,
{
    let (mgr, orch_id, cr, cw, mut agent) = split_acp_pair("claude");
    let agent_task = tokio::spawn(async move {
        read_claude_user(&mut agent, "halo").await;
        script(agent).await;
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "halo".into()).await.unwrap();
    agent_task.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;
    mgr.history(orch_id).await.unwrap().items
}

#[tokio::test]
async fn claude_thinking_then_text_split_assistant_dedupes_agent() {
    let items = run_halo_turn(|mut agent| async move {
        send_thinking_then_text_stream(&mut agent).await;
        agent
            .write_rpc(json!({
                "type": "assistant",
                "message": { "id": "msg-1", "content": [{ "type": "thinking", "thinking": "hmm" }] }
            }))
            .await;
        send_assistant_text(&mut agent, "msg-1", "Halo dunia!").await;
        send_stream_event(&mut agent, json!({ "type": "message_stop" })).await;
        send_claude_result(&mut agent, 30, Some("end_turn")).await;
    })
    .await;
    assert_single_agent_text(&items, "Halo dunia!");
    assert!(items
        .iter()
        .any(|it| matches!(it.kind, ItemKind::Thought { .. })));
}

#[tokio::test]
async fn claude_thinking_then_text_combined_assistant_dedupes_agent() {
    let items = run_halo_turn(|mut agent| async move {
        send_thinking_then_text_stream(&mut agent).await;
        agent
            .write_rpc(json!({
                "type": "assistant",
                "message": {
                    "id": "msg-1",
                    "content": [
                        { "type": "thinking", "thinking": "hmm" },
                        { "type": "text", "text": "Halo dunia!" }
                    ]
                }
            }))
            .await;
        send_stream_event(&mut agent, json!({ "type": "message_stop" })).await;
        send_claude_result(&mut agent, 30, Some("end_turn")).await;
    })
    .await;
    assert_single_agent_text(&items, "Halo dunia!");
}

#[tokio::test]
async fn claude_unkeyed_delta_then_final_dedupes_agent() {
    let items = run_halo_turn(|mut agent| async move {
        send_text_delta_at(&mut agent, 0, "Halo ").await;
        send_assistant_text(&mut agent, "msg-1", "Halo dunia!").await;
        send_claude_result(&mut agent, 20, Some("end_turn")).await;
    })
    .await;
    assert_single_agent_text(&items, "Halo dunia!");
}
