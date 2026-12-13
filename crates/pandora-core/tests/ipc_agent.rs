mod common;

use std::time::Duration;

use common::{connect_retry, rpc, rpc_params, shutdown_and_wait, ChildGuard, TestEnv};
use pandora_proto::Connection;
use serde_json::json;

async fn setup_missing_claude(label: &str) -> (TestEnv, ChildGuard, Connection) {
    let env = TestEnv::new(label);
    let agents_dir = env.home.join("agents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    std::fs::write(
        agents_dir.join("claude.toml"),
        r#"
id = "claude"
name = "Claude Missing"
binary = "pandora-no-such-binary"
version_pattern = "Claude"
"#,
    )
    .unwrap();
    let core = ChildGuard::new(env.spawn_core());
    let conn = connect_retry(&env.endpoint, Duration::from_secs(5)).await;
    (env, core, conn)
}

#[tokio::test]
async fn agent_list_ipc() {
    let (_env, mut core, mut conn) = setup_missing_claude("agent-list-ipc").await;

    let list_resp = rpc(&mut conn, 1, "agent.list").await;
    let list = list_resp.result.unwrap();
    let arr = list.as_array().unwrap();
    assert_eq!(arr.len(), 5);
    let claude = arr
        .iter()
        .find(|item| item["id"].as_str() == Some("claude"))
        .expect("claude missing from agent.list");
    assert_eq!(claude["name"].as_str(), Some("Claude Missing"));
    assert_eq!(claude["installed"].as_bool(), Some(false));

    shutdown_and_wait(conn, 2, &mut core).await;
}

#[tokio::test]
async fn agent_start_missing_binary_ipc() {
    let (_env, mut core, mut conn) = setup_missing_claude("agent-start-ipc").await;

    let start_resp = rpc_params(&mut conn, 1, "agent.start", json!({ "agent": "claude" })).await;
    assert!(start_resp.result.is_none());
    let err = start_resp.error.expect("expected error for missing binary");
    assert!(err.message.contains("not installed"));

    let status_resp = rpc_params(&mut conn, 2, "agent.status", json!({ "pane_id": 999_999 })).await;
    let status_val = status_resp.result.unwrap();
    assert!(status_val["state"].is_null());

    shutdown_and_wait(conn, 3, &mut core).await;
}
