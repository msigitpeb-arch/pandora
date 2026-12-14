use serde_json::json;

use super::super::SessionManager;
use super::{wait_for_idle, FakeAgent};
use crate::agents::Registry;
use crate::store::orchestrator::NewOrchestrator;
use crate::store::Store;
use std::sync::Arc;
use tokio::sync::broadcast;

async fn setup_with_title(
    title: &str,
    title_auto: bool,
) -> (
    SessionManager,
    i64,
    tokio::io::ReadHalf<tokio::io::DuplexStream>,
    tokio::io::WriteHalf<tokio::io::DuplexStream>,
    FakeAgent,
) {
    let store = Arc::new(Store::open_in_memory().unwrap());
    let registry = Arc::new(Registry::builtin().unwrap());
    let (events, _) = broadcast::channel(64);
    let proj = store.insert_project("/tmp/repo", "repo").unwrap();
    let orch = store
        .insert_orchestrator(NewOrchestrator {
            project_id: proj.id,
            number: 1,
            slug: Some("chat"),
            agent: "agy",
            worktree_path: Some("/tmp/wt"),
            branch: Some("pandora/or1-chat"),
        })
        .unwrap();
    store.set_orchestrator_open_in(orch.id, "chat").unwrap();
    store.set_orchestrator_title(orch.id, title).unwrap();
    if title_auto {
        store
            .set_setting(&format!("orch.{}.title_auto", orch.id), &json!("1"))
            .unwrap();
    }
    let mgr = SessionManager::new(store, registry, events);
    let (client_io, agent_io) = tokio::io::duplex(64 * 1024);
    let (cr, cw) = tokio::io::split(client_io);
    let (ar, aw) = tokio::io::split(agent_io);
    let fake = FakeAgent {
        reader: tokio::io::BufReader::new(ar),
        writer: aw,
    };
    (mgr, orch.id, cr, cw, fake)
}

#[tokio::test]
async fn auto_title_sets_first_line_capitalized_and_clears_flag() {
    let (mgr, orch_id, cr, cw, mut fake) = setup_with_title("or1", true).await;
    let t = tokio::spawn(async move {
        fake.handshake("s1").await;
        let p = fake.read_rpc().await;
        fake.end_turn(&p["id"], "end_turn").await;
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "  cek lu model apa?\nbaris dua".into())
        .await
        .unwrap();
    t.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let orch = mgr.store.get_orchestrator(orch_id).unwrap().unwrap();
    assert_eq!(orch.title.as_deref(), Some("Cek lu model apa?"));
    assert_eq!(
        mgr.store
            .get_setting(&format!("orch.{orch_id}.title_auto"))
            .unwrap(),
        None
    );
}

#[tokio::test]
async fn auto_title_truncates_60_chars_to_48_plus_ellipsis() {
    let (mgr, orch_id, cr, cw, mut fake) = setup_with_title("or1", true).await;
    let t = tokio::spawn(async move {
        fake.handshake("s1").await;
        let p = fake.read_rpc().await;
        fake.end_turn(&p["id"], "end_turn").await;
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    let long = "a".repeat(60);
    mgr.send(orch_id, long).await.unwrap();
    t.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let orch = mgr.store.get_orchestrator(orch_id).unwrap().unwrap();
    let title = orch.title.unwrap();
    assert_eq!(title, format!("A{}…", "a".repeat(47)));
    assert_eq!(title.chars().count(), 49);
}

#[tokio::test]
async fn auto_title_false_keeps_existing_title() {
    let (mgr, orch_id, cr, cw, mut fake) = setup_with_title("Judul Manual", false).await;
    let t = tokio::spawn(async move {
        fake.handshake("s1").await;
        let p = fake.read_rpc().await;
        fake.end_turn(&p["id"], "end_turn").await;
    });
    mgr.attach_duplex(orch_id, cr, cw).await.unwrap();
    mgr.send(orch_id, "pesan pertama".into()).await.unwrap();
    t.await.unwrap();
    wait_for_idle(&mgr, orch_id).await;

    let orch = mgr.store.get_orchestrator(orch_id).unwrap().unwrap();
    assert_eq!(orch.title.as_deref(), Some("Judul Manual"));
}
