mod common;

use std::collections::BTreeMap;
use std::time::Duration;

use common::{restart_and_reconnect, rpc, shutdown_and_wait, start_core, ChildGuard};
use pandora_core::watch;
use serde_json::json;
use tokio::sync::{broadcast, watch as tokio_watch};

#[tokio::test]
async fn single_instance_ping_and_shutdown() {
    let (env, mut first, mut conn) = start_core("shutdown").await;
    let ping = rpc(&mut conn, 1, "ping").await;
    assert_eq!(ping.result, Some(json!({ "pong": true })));

    let mut second = ChildGuard::new(env.spawn_core());
    assert_eq!(second.wait_exit(Duration::from_secs(5)), Some(3));

    shutdown_and_wait(conn, 2, &mut first).await;
}

#[tokio::test]
async fn restart_changes_pid_and_keeps_serving() {
    let (env, mut first, mut conn) = start_core("restart").await;
    let status1 = rpc(&mut conn, 1, "status").await.result.unwrap();
    let pid1 = status1["pid"].as_u64().unwrap();

    let mut conn2 = restart_and_reconnect(conn, 2, &mut first, &env.endpoint).await;
    let status2 = rpc(&mut conn2, 4, "status").await.result.unwrap();
    let pid2 = status2["pid"].as_u64().unwrap();
    assert_ne!(pid1, pid2);

    let shutdown = rpc(&mut conn2, 5, "shutdown").await;
    assert_eq!(shutdown.result, Some(json!({ "ok": true })));
}

#[tokio::test]
async fn env_watcher_emits_changed_keys_only() {
    let initial = BTreeMap::from([("KEEP".into(), "1".into()), ("VAR_A".into(), "old".into())]);
    let (events_tx, mut events_rx) = broadcast::channel(8);
    let (shutdown_tx, shutdown_rx) = tokio_watch::channel(None);

    let handle = tokio::spawn(watch::run_with_provider(
        initial,
        Duration::from_millis(30),
        events_tx,
        shutdown_rx,
        || {
            Ok(BTreeMap::from([
                ("KEEP".into(), "1".into()),
                ("VAR_A".into(), "new".into()),
                ("VAR_B".into(), "added".into()),
            ]))
        },
    ));

    let ev = tokio::time::timeout(Duration::from_secs(2), events_rx.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(ev.topic, "env_changed");
    assert_eq!(ev.data, json!({ "keys": ["VAR_A", "VAR_B"] }));

    let _ = shutdown_tx.send(Some(pandora_core::Exit::Shutdown));
    let _ = handle.await;
}
