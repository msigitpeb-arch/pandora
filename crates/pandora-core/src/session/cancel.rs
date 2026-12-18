use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use pandora_proto::Event;
use tokio::sync::{broadcast, Mutex, Notify};
use tokio::time::{sleep_until, Instant};

use super::adapter::SessionCapabilities;
use super::item::{SessionItem, SessionState};
use super::lifecycle::stop_session_handles;
use super::manager::{OrchestratorSession, SessionManager};
use super::turn::{emit_state, TurnBuffer};
use crate::store::Store;
use crate::CoreError;

pub(super) const CANCEL_GRACE: Duration = Duration::from_secs(5);

impl OrchestratorSession {
    pub(super) fn new(
        orch_id: i64,
        wt: Option<PathBuf>,
        items: Vec<SessionItem>,
        max_seq: i64,
    ) -> Self {
        Self {
            orch_id,
            state: Mutex::new(SessionState::Idle),
            buffer: Mutex::new(TurnBuffer::new(orch_id, wt, items, max_seq)),
            adapter: Mutex::new(None),
            caps: Mutex::new(SessionCapabilities::default()),
            child_task: Mutex::new(None),
            prompt_task: Mutex::new(None),
            event_loop_task: Mutex::new(None),
            cancel_task: Mutex::new(None),
            turn_notify: Notify::new(),
            turn_gen: AtomicU64::new(0),
            event_tx: Mutex::new(None),
            stderr: Mutex::new(None),
        }
    }

    pub(super) async fn begin_turn(&self) {
        self.turn_gen.fetch_add(1, Ordering::SeqCst);
        if let Some(handle) = self.cancel_task.lock().await.take() {
            handle.abort();
        }
    }
}

pub(super) async fn cancel_session(mgr: &SessionManager, orch_id: i64) -> Result<(), CoreError> {
    cancel_with_grace(mgr, orch_id, CANCEL_GRACE).await
}

pub(super) async fn cancel_with_grace(
    mgr: &SessionManager,
    orch_id: i64,
    grace: Duration,
) -> Result<(), CoreError> {
    let session = mgr.get_live_session(orch_id).await?;
    let req_ids = session
        .buffer
        .lock()
        .await
        .drain_pending_permissions(&mgr.store, &mgr.events);
    let adapter = session.adapter.lock().await.clone();
    if let Some(adapter) = adapter {
        for req_id in req_ids {
            let _ = adapter.reply_permission(&req_id, None).await;
        }
        if let Err(err) = adapter.cancel().await {
            tracing::warn!(orchestrator_id = orch_id, error = %err, "cancel signal failed");
        }
    }
    if !session.buffer.lock().await.is_turn_active() {
        return Ok(());
    }
    let turn_gen = session.turn_gen.load(Ordering::SeqCst);
    let store = Arc::clone(&mgr.store);
    let events = mgr.events.clone();
    let sess = Arc::clone(&session);
    let handle = tokio::spawn(async move {
        wait_and_force_stop(store, events, sess, turn_gen, grace).await;
    });
    if let Some(prev) = session.cancel_task.lock().await.replace(handle) {
        prev.abort();
    }
    Ok(())
}

async fn wait_and_force_stop(
    store: Arc<Store>,
    events: broadcast::Sender<Event>,
    session: Arc<OrchestratorSession>,
    turn_gen: u64,
    grace: Duration,
) {
    let deadline = Instant::now() + grace;
    loop {
        let notified = session.turn_notify.notified();
        tokio::pin!(notified);
        {
            let buf = session.buffer.lock().await;
            if session.turn_gen.load(Ordering::SeqCst) != turn_gen || !buf.is_turn_active() {
                return;
            }
        }
        tokio::select! {
            _ = &mut notified => {}
            _ = sleep_until(deadline) => break,
        }
    }
    if session.turn_gen.load(Ordering::SeqCst) != turn_gen {
        return;
    }
    if !session.buffer.lock().await.is_turn_active() {
        return;
    }
    stop_session_handles(&session).await;
    session.buffer.lock().await.cancel_turn(&store, &events);
    *session.state.lock().await = SessionState::Idle;
    emit_state(&events, session.orch_id, SessionState::Idle);
}
