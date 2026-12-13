mod common;

use std::time::Duration;

use common::{connect_retry, rpc, rpc_params, shutdown_and_wait, ChildGuard, TestEnv};
use serde_json::json;

#[tokio::test]
async fn agent_list_and_start_missing_binary_ipc() {
    let env = TestEnv::new("agent-ipc");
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

    let mut core = ChildGuard::new(env.spawn_core());
    let mut conn = connect_retry(&env.endpoint, Duration::from_secs(5)).await;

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

    let start_resp = rpc_params(&mut conn, 2, "agent.start", json!({ "agent": "claude" })).await;
    assert!(start_resp.result.is_none());
    let err = start_resp.error.expect("expected error for missing binary");
    assert!(err.message.contains("not installed"));

    shutdown_and_wait(conn, 3, &mut core).await;
}
