mod common;

use common::{restart_and_reconnect, rpc, rpc_params, shell_cmd, start_core};
use pandora_proto::Connection;
use serde_json::{json, Value};

async fn seed_state_before_restart(conn: &mut Connection) -> (u64, Value) {
    let spawn1 = rpc_params(
        conn,
        1,
        "pane.spawn",
        json!({ "command": shell_cmd(), "args": [] }),
    )
    .await;
    let old_id = spawn1.result.unwrap()["id"].as_u64().unwrap();

    let layout_data = json!({ "panes": [old_id] });
    let set_layout = rpc_params(
        conn,
        2,
        "layout.set",
        json!({ "name": "main", "data": layout_data }),
    )
    .await;
    assert_eq!(set_layout.result, Some(json!({ "ok": true })));

    let set_setting = rpc_params(
        conn,
        3,
        "setting.set",
        json!({ "key": "theme", "value": "dark" }),
    )
    .await;
    assert_eq!(set_setting.result, Some(json!({ "ok": true })));
    (old_id, layout_data)
}

async fn verify_persisted_state(conn: &mut Connection, old_id: u64, layout_data: &Value) {
    let get_layout = rpc_params(conn, 5, "layout.get", json!({ "name": "main" })).await;
    assert_eq!(get_layout.result, Some(json!({ "data": layout_data })));

    let get_setting = rpc_params(conn, 6, "setting.get", json!({ "key": "theme" })).await;
    assert_eq!(get_setting.result, Some(json!({ "value": "dark" })));

    let list = rpc(conn, 7, "pane.list").await.result.unwrap();
    let old_pane = list
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"].as_u64() == Some(old_id))
        .expect("old pane missing after restart");
    assert!(old_pane["status"].get("exited").is_some());
}

#[tokio::test]
async fn restart_persists_layout_and_exited_panes() {
    let (env, mut first, mut conn) = start_core("persist").await;
    let (old_id, layout_data) = seed_state_before_restart(&mut conn).await;
    let mut conn2 = restart_and_reconnect(conn, 4, &mut first, &env.endpoint).await;

    verify_persisted_state(&mut conn2, old_id, &layout_data).await;

    let spawn2 = rpc_params(
        &mut conn2,
        8,
        "pane.spawn",
        json!({ "command": shell_cmd(), "args": [] }),
    )
    .await;
    let new_id = spawn2.result.unwrap()["id"].as_u64().unwrap();
    assert!(new_id > old_id);

    let shutdown = rpc(&mut conn2, 9, "shutdown").await;
    assert_eq!(shutdown.result, Some(json!({ "ok": true })));
}
