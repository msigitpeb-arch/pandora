mod common;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use common::{rpc_params, shutdown_and_wait, start_core, wait_pane_output_contains};
use pandora_proto::Connection;
use serde_json::json;

async fn spawn_echo_pane(conn: &mut Connection) -> u64 {
    let (cmd, args) = if cfg!(windows) {
        ("cmd.exe", vec!["/c", "echo", "hello"])
    } else {
        ("sh", vec!["-c", "echo hello"])
    };
    let spawn = rpc_params(
        conn,
        1,
        "pane.spawn",
        json!({ "command": cmd, "args": args }),
    )
    .await;
    spawn.result.unwrap()["id"].as_u64().unwrap()
}

async fn assert_pane_listed(conn: &mut Connection, id: u64, pane_id: u64) {
    let list = rpc_params(conn, id, "pane.list", json!({})).await;
    let panes = list.result.unwrap();
    assert!(panes
        .as_array()
        .unwrap()
        .iter()
        .any(|p| p["id"].as_u64() == Some(pane_id)));
}

async fn attach_and_wait_hello(conn: &mut Connection, id: u64, pane_id: u64) {
    let attach = rpc_params(conn, id, "pane.attach", json!({ "id": pane_id })).await;
    let scrollback_b64 = attach.result.unwrap()["scrollback"]
        .as_str()
        .unwrap()
        .to_owned();
    let collected = STANDARD.decode(scrollback_b64).unwrap();
    wait_pane_output_contains(conn, pane_id, "hello", collected).await;
}

#[tokio::test]
async fn pane_ipc_spawn_attach_list_and_unknown_id() {
    let (_env, mut core, mut conn) = start_core("pane-ipc").await;
    let pane_id = spawn_echo_pane(&mut conn).await;
    assert_pane_listed(&mut conn, 2, pane_id).await;
    attach_and_wait_hello(&mut conn, 3, pane_id).await;

    let screen = rpc_params(&mut conn, 4, "pane.screen", json!({ "id": pane_id })).await;
    let screen_val = screen.result.unwrap();
    let lines = screen_val["lines"].as_array().unwrap();
    assert!(
        lines
            .iter()
            .any(|l| l.as_str().is_some_and(|s| s.contains("hello"))),
        "expected 'hello' in pane.screen lines: {lines:?}"
    );
    assert_eq!(screen_val["cols"].as_u64(), Some(80));
    assert_eq!(screen_val["rows"].as_u64(), Some(24));

    let missing = rpc_params(&mut conn, 5, "pane.kill", json!({ "id": 999_999 })).await;
    assert!(missing.error.is_some());

    shutdown_and_wait(conn, 6, &mut core).await;
}
