use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use pandora_proto::{connect, listen, Connection, Message, Response};
use serde_json::json;
use tokio::sync::{mpsc, Notify};

use super::*;

fn test_endpoint(suffix: &str) -> String {
    if cfg!(windows) {
        format!("pandora-app-test-{}-{suffix}", std::process::id())
    } else {
        std::env::temp_dir()
            .join(format!(
                "pandora-app-test-{}-{suffix}.sock",
                std::process::id()
            ))
            .to_string_lossy()
            .into_owned()
    }
}

async fn handle_subscribe(conn: &mut Connection, at: u64, after_restart: bool) {
    let sub = match conn.recv().await.unwrap().unwrap() {
        Message::Request(r) => r,
        _ => panic!("expected subscribe"),
    };
    assert_eq!(sub.method, "subscribe");
    conn.send(&Message::Response(Response::ok(
        sub.id,
        json!({
            "topics": [],
            "last_core_start": { "at": at, "after_restart": after_restart }
        }),
    )))
    .await
    .unwrap();
}

async fn handle_single_rpc(conn: &mut Connection, expected_method: &str, result: Value) {
    let req = match conn.recv().await.unwrap().unwrap() {
        Message::Request(r) => r,
        _ => panic!("expected {expected_method}"),
    };
    assert_eq!(req.method, expected_method);
    conn.send(&Message::Response(Response::ok(req.id, result)))
        .await
        .unwrap();
}

fn event_sink() -> (EventSink, mpsc::UnboundedReceiver<Event>) {
    let (tx, rx) = mpsc::unbounded_channel();
    let sink: EventSink = Arc::new(move |ev| {
        let _ = tx.send(ev);
    });
    (sink, rx)
}

async fn recv_topic(rx: &mut mpsc::UnboundedReceiver<Event>, topic: &str) -> Event {
    tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let ev = rx.recv().await.expect("event channel closed");
            if ev.topic == topic {
                return ev;
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("timed out waiting for event {topic}"))
}

#[tokio::test]
async fn bridge_calls_rpc_and_forwards_events() {
    let ep = test_endpoint("rpc");
    let listener = listen(&ep).await.unwrap();
    let server = tokio::spawn(async move {
        let mut conn = listener.accept().await.unwrap();
        handle_single_rpc(
            &mut conn,
            "status",
            json!({ "version": env!("CARGO_PKG_VERSION") }),
        )
        .await;
        let sub = match conn.recv().await.unwrap().unwrap() {
            Message::Request(r) => r,
            _ => panic!("expected subscribe"),
        };
        assert_eq!(sub.method, "subscribe");
        conn.send(&Message::Response(Response::ok(
            sub.id,
            json!({ "ok": true }),
        )))
        .await
        .unwrap();

        let ping = match conn.recv().await.unwrap().unwrap() {
            Message::Request(r) => r,
            _ => panic!("expected ping"),
        };
        assert_eq!(ping.method, "ping");
        conn.send(&Message::Event(Event::new(
            "status_changed",
            json!({ "pane_id": 1, "state": "idle" }),
        )))
        .await
        .unwrap();
        conn.send(&Message::Response(Response::ok(
            ping.id,
            json!({ "pong": true }),
        )))
        .await
        .unwrap();
    });

    let bridge = CoreBridge::new(Some(ep));
    let (sink, mut rx) = event_sink();
    let res = bridge.call("ping", json!({}), sink).await.unwrap();
    assert_eq!(res, json!({ "pong": true }));
    let ev = rx.recv().await.unwrap();
    assert_eq!(ev.topic, "status_changed");
    bridge.disconnect().await;
    server.await.unwrap();
}

#[tokio::test]
async fn bridge_recovers_after_disconnect_and_emits_core_started() {
    let ep1 = test_endpoint("rec-1");
    let ep2 = test_endpoint("rec-2");
    let l1 = listen(&ep1).await.unwrap();
    let l2 = listen(&ep2).await.unwrap();
    let s1 = tokio::spawn(async move {
        let mut conn = l1.accept().await.unwrap();
        handle_subscribe(&mut conn, 100, false).await;
        handle_single_rpc(&mut conn, "ping", json!({ "pong": 1 })).await;
        drop(conn);
    });
    let s2 = tokio::spawn(async move {
        let mut conn = l2.accept().await.unwrap();
        handle_subscribe(&mut conn, 200, false).await;
        handle_single_rpc(&mut conn, "ping", json!({ "pong": 2 })).await;
    });

    let attempts = Arc::new(AtomicUsize::new(0));
    let attempts_ref = Arc::clone(&attempts);
    let ep1_c = ep1.clone();
    let ep2_c = ep2.clone();
    let connector: ConnectFn = Arc::new(move |_| {
        let n = attempts_ref.fetch_add(1, Ordering::SeqCst);
        let target = if n == 0 { ep1_c.clone() } else { ep2_c.clone() };
        Box::pin(async move {
            if n == 1 || n == 2 {
                return Err("core starting".into());
            }
            connect(&target).await.map_err(|e| e.to_string())
        })
    });
    let waiter: ConnectFn = Arc::new(|_| Box::pin(async { Err("unused".into()) }));
    let bridge = CoreBridge::with_connectors(
        Some(ep1),
        Duration::from_millis(10),
        Duration::from_millis(40),
        connector,
        waiter,
    );

    let (sink, mut rx) = event_sink();
    assert_eq!(
        bridge
            .call("ping", json!({}), Arc::clone(&sink))
            .await
            .unwrap(),
        json!({ "pong": 1 })
    );
    let first = recv_topic(&mut rx, "core_started").await;
    assert_eq!(first.data, json!({ "at": 100, "after_restart": false }));

    s1.await.unwrap();
    let _ = recv_topic(&mut rx, "core_disconnected").await;
    let recovered = recv_topic(&mut rx, "core_started").await;
    assert_eq!(recovered.data, json!({ "at": 200, "after_restart": false }));
    assert_eq!(attempts.load(Ordering::SeqCst), 4);
    assert_eq!(
        bridge.call("ping", json!({}), sink).await.unwrap(),
        json!({ "pong": 2 })
    );

    bridge.disconnect().await;
    s2.await.unwrap();
}

#[tokio::test]
async fn bridge_shutdown_stops_recovery_without_reconnecting() {
    let ep = test_endpoint("shutdown-stop");
    let listener = listen(&ep).await.unwrap();
    let server = tokio::spawn(async move {
        let mut conn = listener.accept().await.unwrap();
        handle_subscribe(&mut conn, 10, false).await;
        handle_single_rpc(&mut conn, "ping", json!({ "pong": true })).await;
        drop(conn);
    });

    let retries = Arc::new(AtomicUsize::new(0));
    let retried = Arc::new(Notify::new());
    let retries_ref = Arc::clone(&retries);
    let retried_ref = Arc::clone(&retried);
    let connector: ConnectFn = Arc::new(move |target| {
        let n = retries_ref.fetch_add(1, Ordering::SeqCst);
        let notify = Arc::clone(&retried_ref);
        Box::pin(async move {
            if n == 0 {
                return connect(&target).await.map_err(|e| e.to_string());
            }
            notify.notify_one();
            Err("still down".into())
        })
    });
    let waiter: ConnectFn = Arc::new(|_| Box::pin(async { Err("unused".into()) }));
    let bridge = CoreBridge::with_connectors(
        Some(ep),
        Duration::from_millis(10),
        Duration::from_millis(20),
        connector,
        waiter,
    );

    let (sink, mut rx) = event_sink();
    bridge.call("ping", json!({}), sink).await.unwrap();
    server.await.unwrap();
    let _ = recv_topic(&mut rx, "core_disconnected").await;
    tokio::time::timeout(Duration::from_secs(2), retried.notified())
        .await
        .unwrap();

    bridge.shutdown();
    let count_at_shutdown = retries.load(Ordering::SeqCst);
    tokio::time::sleep(Duration::from_millis(80)).await;
    assert_eq!(retries.load(Ordering::SeqCst), count_at_shutdown);
}

#[tokio::test]
async fn bridge_manual_reconnect_emits_after_restart_and_cancels_auto_recovery() {
    let ep1 = test_endpoint("restart-1");
    let ep2 = test_endpoint("restart-2");
    let l1 = listen(&ep1).await.unwrap();
    let l2 = listen(&ep2).await.unwrap();
    let s1 = tokio::spawn(async move {
        let mut conn = l1.accept().await.unwrap();
        handle_subscribe(&mut conn, 100, false).await;
        handle_single_rpc(&mut conn, "restart", json!({ "ok": true })).await;
        drop(conn);
    });
    let s2 = tokio::spawn(async move {
        let mut conn = l2.accept().await.unwrap();
        handle_subscribe(&mut conn, 300, true).await;
        handle_single_rpc(&mut conn, "status", json!({ "pid": 42 })).await;
    });

    let connect_calls = Arc::new(AtomicUsize::new(0));
    let connect_calls_ref = Arc::clone(&connect_calls);
    let ep2_w = ep2.clone();
    let connector: ConnectFn = Arc::new(move |target| {
        connect_calls_ref.fetch_add(1, Ordering::SeqCst);
        Box::pin(async move { connect(&target).await.map_err(|e| e.to_string()) })
    });
    let waiter: ConnectFn = Arc::new(move |_| {
        let target = ep2_w.clone();
        Box::pin(async move { connect(&target).await.map_err(|e| e.to_string()) })
    });
    let bridge = CoreBridge::with_connectors(
        Some(ep1),
        Duration::from_millis(250),
        Duration::from_secs(5),
        connector,
        waiter,
    );

    let (sink, mut rx) = event_sink();
    bridge
        .call("restart", json!({}), Arc::clone(&sink))
        .await
        .unwrap();
    bridge.disconnect().await;
    bridge.reconnect(Arc::clone(&sink)).await.unwrap();
    let status = bridge.call("status", json!({}), sink).await.unwrap();
    assert_eq!(status, json!({ "pid": 42 }));

    let mut restarted = recv_topic(&mut rx, "core_started").await;
    if restarted.data["at"] == 100 {
        restarted = recv_topic(&mut rx, "core_started").await;
    }
    assert_eq!(restarted.data, json!({ "at": 300, "after_restart": true }));
    assert_eq!(connect_calls.load(Ordering::SeqCst), 1);

    bridge.disconnect().await;
    s1.await.unwrap();
    s2.await.unwrap();
}

#[tokio::test]
async fn bridge_shutdown_core_without_active_connection_is_noop() {
    let connector: ConnectFn = Arc::new(|_| Box::pin(async { Err("unused".into()) }));
    let waiter: ConnectFn = Arc::new(|_| Box::pin(async { Err("unused".into()) }));
    let bridge = CoreBridge::with_connectors(
        None,
        Duration::from_millis(10),
        Duration::from_millis(20),
        connector,
        waiter,
    );
    tokio::time::timeout(Duration::from_millis(200), bridge.shutdown_core())
        .await
        .expect("shutdown_core should not hang");
}

#[test]
fn rpc_timeout_for_uses_extended_timeout_for_model_sync() {
    assert_eq!(
        rpc_timeout_for("agent.refresh_models"),
        Duration::from_secs(90)
    );
    assert_eq!(
        rpc_timeout_for("agent.install_info"),
        Duration::from_secs(15)
    );
    assert_eq!(rpc_timeout_for("session.send"), Duration::from_secs(15));
}
