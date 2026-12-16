mod common;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use common::orch_setup::TempOrchEnv;
use common::{restart_and_reconnect, rpc_params, shutdown_and_wait, start_core};
use pandora_core::agents::Registry;
use pandora_core::events::notify;
use pandora_core::events::topics;
use pandora_core::pty::PtyManager;
use pandora_core::server::{self, CoreState, Exit};
use pandora_core::store::Store;
use pandora_proto::{connect, listen, Connection, ErrorCode, Event, Message, Response};
use serde_json::{json, Value};
use tokio::sync::{broadcast, watch};
use tokio::task::JoinHandle;
use tokio::time::Instant;

static EP_SEQ: AtomicU64 = AtomicU64::new(1);

struct LiveServer {
    _env: TempOrchEnv,
    endpoint: String,
    shutdown_tx: watch::Sender<Option<Exit>>,
    server_task: JoinHandle<()>,
    notifier_task: JoinHandle<()>,
}

impl LiveServer {
    async fn start(label: &str) -> Self {
        let env = TempOrchEnv::new(label);
        let pid = std::process::id();
        let seq = EP_SEQ.fetch_add(1, Ordering::Relaxed);
        #[cfg(windows)]
        let endpoint = format!("pandora-ev-test-{label}-{pid}-{seq}");
        // macOS TMPDIR is long enough to overflow sun_path (104 bytes).
        #[cfg(not(windows))]
        let endpoint = format!("/tmp/pandora-ev-{pid}-{seq}.sock");

        let listener = listen(&endpoint).await.unwrap();
        let (events_tx, _) = broadcast::channel(128);
        let (shutdown_tx, shutdown_rx) = watch::channel(None::<Exit>);
        let store = Arc::new(Store::open(&env.data_dir.join("pandora.db")).unwrap());
        let pty = PtyManager::with_store(events_tx.clone(), Arc::clone(&store)).unwrap();
        let registry = Arc::new(Registry::load(&env.data_dir).unwrap());
        let state = Arc::new(CoreState::new(
            events_tx.clone(),
            shutdown_tx.clone(),
            pty,
            Arc::clone(&store),
            registry,
            env.data_dir.clone(),
        ));

        let notifier_task = notify::spawn(store, events_tx, shutdown_rx.clone());
        let server_task = tokio::spawn(async move {
            let _ = server::serve(listener, state, shutdown_rx).await;
        });

        Self {
            _env: env,
            endpoint,
            shutdown_tx,
            server_task,
            notifier_task,
        }
    }

    async fn connect(&self) -> Connection {
        connect(&self.endpoint).await.unwrap()
    }

    async fn stop(self) {
        let _ = self.shutdown_tx.send(Some(Exit::Shutdown));
        let _ = self.server_task.await;
        let _ = self.notifier_task.await;
    }
}

async fn call_ok(conn: &mut Connection, id: u64, method: &str, params: Value) -> Value {
    let resp = rpc_params(conn, id, method, params).await;
    assert!(resp.error.is_none(), "{method} failed: {:?}", resp.error);
    resp.result.unwrap()
}

async fn call_err(conn: &mut Connection, id: u64, method: &str, params: Value) -> Response {
    let resp = rpc_params(conn, id, method, params).await;
    assert!(resp.error.is_some(), "{method} unexpectedly succeeded");
    resp
}

async fn collect_events(conn: &mut Connection, window: Duration) -> Vec<Event> {
    let mut out = Vec::new();
    let deadline = Instant::now() + window;
    loop {
        let rem = deadline.saturating_duration_since(Instant::now());
        if rem.is_zero() {
            break;
        }
        match tokio::time::timeout(rem, conn.recv()).await {
            Ok(Ok(Some(Message::Event(ev)))) => out.push(ev),
            _ => break,
        }
    }
    out
}

async fn wait_event<F>(conn: &mut Connection, timeout: Duration, mut pred: F) -> Event
where
    F: FnMut(&Event) -> bool,
{
    let deadline = Instant::now() + timeout;
    loop {
        let rem = deadline
            .checked_duration_since(Instant::now())
            .expect("timed out waiting for matching event");
        match tokio::time::timeout(rem, conn.recv()).await {
            Ok(Ok(Some(Message::Event(ev)))) if pred(&ev) => return ev,
            Ok(Ok(Some(_))) => continue,
            other => panic!("unexpected recv while waiting for event: {other:?}"),
        }
    }
}

#[tokio::test]
async fn subscribe_filters_by_topic_and_pane_id_and_compat_without_subscribe() {
    let srv = LiveServer::start("filter").await;
    let mut ctl = srv.connect().await;
    let mut conn_a = srv.connect().await;
    let mut conn_b = srv.connect().await;
    let mut conn_compat = srv.connect().await;

    let proj = call_ok(&mut ctl, 1, "project.add", json!({ "path": srv._env.repo })).await;
    let orch = call_ok(
        &mut ctl,
        2,
        "orch.create",
        json!({ "project_id": proj["id"], "agent": "fake", "title": "Main", "start": true }),
    )
    .await;
    let orch_id = orch["id"].as_i64().unwrap();
    let orch_pane = orch["pane_id"].as_u64().unwrap();

    call_ok(
        &mut conn_a,
        10,
        "subscribe",
        json!({ "topics": [topics::TASK_CHANGED] }),
    )
    .await;

    let task = call_ok(
        &mut ctl,
        3,
        "task.create",
        json!({ "orchestrator_id": orch_id, "title": "T1", "spec": "S1" }),
    )
    .await;
    let task_id = task["id"].as_i64().unwrap();
    let dispatched = call_ok(&mut ctl, 4, "task.dispatch", json!({ "task_id": task_id })).await;
    let worker_pane = dispatched["pane_id"].as_u64().unwrap();

    call_ok(
        &mut conn_b,
        20,
        "subscribe",
        json!({ "topics": [topics::STATUS_CHANGED], "pane_id": worker_pane }),
    )
    .await;

    call_ok(
        &mut ctl,
        5,
        "hook.report",
        json!({ "pane_id": orch_pane, "agent": "claude", "event": "Stop" }),
    )
    .await;
    call_ok(
        &mut ctl,
        6,
        "hook.report",
        json!({ "pane_id": worker_pane, "agent": "claude", "event": "PreToolUse" }),
    )
    .await;

    let ev_a = collect_events(&mut conn_a, Duration::from_millis(300)).await;
    assert!(!ev_a.is_empty());
    assert!(ev_a.iter().all(|e| e.topic == topics::TASK_CHANGED));

    let ev_b = collect_events(&mut conn_b, Duration::from_millis(300)).await;
    assert!(!ev_b.is_empty());
    assert!(ev_b.iter().all(|e| {
        e.topic == topics::STATUS_CHANGED && e.data["pane_id"].as_u64() == Some(worker_pane)
    }));

    let ev_compat = collect_events(&mut conn_compat, Duration::from_millis(300)).await;
    assert!(ev_compat.iter().any(|e| e.topic == topics::TASK_CHANGED));
    assert!(ev_compat.iter().any(|e| e.topic == topics::STATUS_CHANGED));

    srv.stop().await;
}

#[tokio::test]
async fn unknown_topic_returns_invalid() {
    let srv = LiveServer::start("invalid").await;
    let mut conn = srv.connect().await;
    let resp = call_err(
        &mut conn,
        1,
        "subscribe",
        json!({ "topics": ["not_a_real_topic"] }),
    )
    .await;
    assert_eq!(resp.error.unwrap().code, ErrorCode::InvalidMessage);
    srv.stop().await;
}

#[tokio::test]
async fn hook_blocked_creates_deduped_notification_and_event() {
    let srv = LiveServer::start("blocked").await;
    let mut ctl = srv.connect().await;
    let mut sub = srv.connect().await;
    call_ok(
        &mut sub,
        1,
        "subscribe",
        json!({ "topics": [topics::NOTIFICATION] }),
    )
    .await;

    call_ok(
        &mut ctl,
        2,
        "hook.report",
        json!({ "pane_id": 42, "agent": "claude", "event": "Notification" }),
    )
    .await;
    let ev = wait_event(&mut sub, Duration::from_secs(2), |e| {
        e.topic == topics::NOTIFICATION
    })
    .await;
    assert_eq!(ev.data["kind"], "agent_blocked");
    assert_eq!(ev.data["action"], "open_pane");
    assert_eq!(ev.data["pane_id"], 42);

    call_ok(
        &mut ctl,
        3,
        "hook.report",
        json!({ "pane_id": 42, "agent": "claude", "event": "Notification" }),
    )
    .await;
    let extra = collect_events(&mut sub, Duration::from_millis(200)).await;
    assert!(extra.is_empty());

    let list = call_ok(
        &mut ctl,
        4,
        "notification.list",
        json!({ "unread_only": true }),
    )
    .await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    srv.stop().await;
}

#[tokio::test]
async fn inbox_question_and_done_create_notifications_and_mark_read() {
    let srv = LiveServer::start("inbox-notif").await;
    let mut ctl = srv.connect().await;

    let proj = call_ok(&mut ctl, 1, "project.add", json!({ "path": srv._env.repo })).await;
    let orch = call_ok(
        &mut ctl,
        2,
        "orch.create",
        json!({ "project_id": proj["id"], "agent": "fake", "title": "Main", "start": true }),
    )
    .await;
    let task = call_ok(
        &mut ctl,
        3,
        "task.create",
        json!({ "orchestrator_id": orch["id"], "title": "T1", "spec": "S1" }),
    )
    .await;
    let dispatched = call_ok(
        &mut ctl,
        4,
        "task.dispatch",
        json!({ "task_id": task["id"] }),
    )
    .await;
    let worker_id = dispatched["worker"]["id"].as_i64().unwrap();

    call_ok(
        &mut ctl,
        5,
        "inbox.post",
        json!({ "worker_id": worker_id, "kind": "question", "body": { "text": "secret?" } }),
    )
    .await;
    call_ok(
        &mut ctl,
        6,
        "inbox.post",
        json!({ "worker_id": worker_id, "kind": "worker_done", "body": { "summary": "ok" } }),
    )
    .await;

    let deadline = Instant::now() + Duration::from_secs(2);
    let items = loop {
        let res = call_ok(
            &mut ctl,
            7,
            "notification.list",
            json!({ "unread_only": true }),
        )
        .await;
        let arr = res.as_array().unwrap();
        if arr.len() >= 2 || Instant::now() >= deadline {
            break arr.clone();
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    };
    assert_eq!(items.len(), 2);
    assert!(items
        .iter()
        .any(|n| n["kind"] == "question" && n["action"] == "reply"));
    assert!(items
        .iter()
        .any(|n| n["kind"] == "review" && n["action"] == "review"));
    assert!(items
        .iter()
        .all(|n| !n["title"].as_str().unwrap().contains("secret?")));

    let ids: Vec<i64> = items.iter().map(|n| n["id"].as_i64().unwrap()).collect();
    let marked = call_ok(&mut ctl, 8, "notification.mark_read", json!({ "ids": ids })).await;
    assert_eq!(marked["updated"], 2);

    let after = call_ok(
        &mut ctl,
        9,
        "notification.list",
        json!({ "unread_only": true }),
    )
    .await;
    assert_eq!(after.as_array().unwrap().len(), 0);

    srv.stop().await;
}

#[tokio::test]
async fn restart_sets_after_restart_in_subscribe_response() {
    let (env, mut first, mut conn) = start_core("ev-restart").await;
    let sub1 = rpc_params(&mut conn, 1, "subscribe", json!({})).await;
    let r1 = sub1.result.unwrap();
    assert_eq!(r1["last_core_start"]["after_restart"], false);

    let mut conn2 = restart_and_reconnect(conn, 2, &mut first, &env.endpoint).await;
    let sub2 = rpc_params(&mut conn2, 3, "subscribe", json!({})).await;
    let r2 = sub2.result.unwrap();
    assert_eq!(r2["last_core_start"]["after_restart"], true);

    shutdown_and_wait(conn2, 4, &mut first).await;
}
