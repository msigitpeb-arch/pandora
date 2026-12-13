use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde_json::json;
use tokio::sync::watch;
use tokio::time::{Instant, MissedTickBehavior};

use crate::chat::{ChatKind, ChatService};
use crate::pty::PtyManager;
use crate::server::CoreState;
use crate::store::orchestrator::Orchestrator;
use crate::store::Store;
use crate::CoreError;

pub const HANDOFF_PROMPT: &str = "Pandora: agent orchestrator akan diganti. Tulis ringkasan serah terima ke .pandora/handoff.md (tujuan, daftar task dan statusnya, keputusan penting, langkah berikutnya). Jangan lakukan hal lain.";
pub const NEW_ORCH_PROMPT: &str = "Kamu orchestrator baru untuk worktree ini. Baca .pandora/handoff.md lalu lanjutkan dari sana. Worker yang sedang jalan tetap berjalan.";
pub const POLL_INTERVAL: Duration = Duration::from_millis(500);
pub const STABLE_DURATION: Duration = Duration::from_secs(1);

#[derive(Clone, Default)]
pub struct SwitchCoordinator {
    active: Arc<Mutex<HashMap<i64, watch::Sender<bool>>>>,
}

impl SwitchCoordinator {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn try_begin(&self, orch_id: i64) -> Result<watch::Receiver<bool>, CoreError> {
        let mut guard = self
            .active
            .lock()
            .map_err(|_| CoreError::Invalid("handoff lock poisoned".into()))?;
        if guard.contains_key(&orch_id) {
            return Err(CoreError::Invalid("handoff already in progress".into()));
        }
        let (tx, rx) = watch::channel(false);
        guard.insert(orch_id, tx);
        Ok(rx)
    }

    pub fn cancel(&self, orch_id: i64) -> Result<(), CoreError> {
        let guard = self
            .active
            .lock()
            .map_err(|_| CoreError::Invalid("handoff lock poisoned".into()))?;
        let tx = guard
            .get(&orch_id)
            .ok_or_else(|| CoreError::Invalid("no active handoff for orchestrator".into()))?;
        let _ = tx.send(true);
        Ok(())
    }

    fn finish(&self, orch_id: i64) {
        if let Ok(mut guard) = self.active.lock() {
            guard.remove(&orch_id);
        }
    }
}

pub(super) struct ActiveGuard {
    pub(super) coordinator: SwitchCoordinator,
    pub(super) orch_id: i64,
}

impl Drop for ActiveGuard {
    fn drop(&mut self) {
        self.coordinator.finish(self.orch_id);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileObs {
    pub len: u64,
    pub mtime: SystemTime,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HandoffWaitOutcome {
    Ready,
    Timeout,
    Cancelled,
}

#[derive(Debug, Clone)]
pub struct StabilityCheck {
    started_at: SystemTime,
    stable_for: Duration,
    first_seen: Option<(FileObs, Instant)>,
}

impl StabilityCheck {
    pub fn new(started_at: SystemTime, stable_for: Duration) -> Self {
        Self {
            started_at,
            stable_for,
            first_seen: None,
        }
    }

    pub fn step(&mut self, obs: Option<FileObs>, now: Instant) -> bool {
        let Some(obs) = obs.filter(|o| o.len > 0 && o.mtime >= self.started_at) else {
            self.first_seen = None;
            return false;
        };
        match self.first_seen {
            Some((prev, since)) if prev == obs => now.duration_since(since) >= self.stable_for,
            _ => {
                self.first_seen = Some((obs, now));
                false
            }
        }
    }
}

pub fn probe_file(path: &Path) -> Option<FileObs> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let mtime = meta.modified().ok()?;
    Some(FileObs {
        len: meta.len(),
        mtime,
    })
}

pub fn is_chat_empty(state: &CoreState, orch: &Orchestrator) -> bool {
    let Some(pane_id) = orch.pane_id.and_then(|id| u64::try_from(id).ok()) else {
        return true;
    };
    match state.chat.history(pane_id) {
        Some(msgs) => !msgs.iter().any(|m| matches!(m.kind, ChatKind::User { .. })),
        None => !state.pty.input_seen(pane_id).unwrap_or(false),
    }
}

pub fn archive_chat(
    chat: &ChatService,
    pty: &PtyManager,
    store: &Store,
    orch_id: i64,
    agent: &str,
    pane_id: u64,
) -> Result<(), CoreError> {
    let (mode, messages) = match chat.history(pane_id) {
        Some(msgs) => (
            "transcript",
            serde_json::to_value(msgs)
                .map_err(|e| CoreError::Store(format!("serialize chat history: {e}")))?,
        ),
        None => {
            let lines = pty.screen_lines(pane_id).unwrap_or_default();
            ("terminal", json!({ "screen": lines }))
        }
    };
    store.insert_chat_archive(orch_id, agent, mode, &messages)?;
    Ok(())
}

pub async fn wait_for_stable_handoff(
    path: &Path,
    started_at: SystemTime,
    timeout: Duration,
    cancel_rx: &mut watch::Receiver<bool>,
) -> HandoffWaitOutcome {
    let deadline = Instant::now() + timeout;
    let mut check = StabilityCheck::new(started_at, STABLE_DURATION);
    let mut ticker = tokio::time::interval(POLL_INTERVAL);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            biased;
            res = cancel_rx.changed() => {
                if res.is_err() || *cancel_rx.borrow() {
                    return HandoffWaitOutcome::Cancelled;
                }
            }
            _ = tokio::time::sleep_until(deadline) => {
                return HandoffWaitOutcome::Timeout;
            }
            _ = ticker.tick() => {
                if check.step(probe_file(path), Instant::now()) {
                    return HandoffWaitOutcome::Ready;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stability_check_rejects_missing_empty_or_stale_file() {
        let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(100);
        let before = t0 - Duration::from_secs(1);
        let after = t0 + Duration::from_secs(1);
        let base = Instant::now();
        let mut check = StabilityCheck::new(t0, Duration::from_secs(1));

        assert!(!check.step(None, base));
        assert!(!check.step(
            Some(FileObs {
                len: 0,
                mtime: after
            }),
            base
        ));
        assert!(!check.step(
            Some(FileObs {
                len: 10,
                mtime: before
            }),
            base
        ));
    }

    #[test]
    fn stability_check_requires_elapsed_stable_duration() {
        let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(100);
        let after = t0 + Duration::from_secs(1);
        let base = Instant::now();
        let mut check = StabilityCheck::new(t0, Duration::from_secs(1));
        let obs1 = FileObs {
            len: 10,
            mtime: after,
        };

        assert!(!check.step(Some(obs1), base));
        assert!(!check.step(Some(obs1), base + Duration::from_millis(500)));
        assert!(check.step(Some(obs1), base + Duration::from_secs(1)));
    }

    #[test]
    fn stability_check_resets_when_size_or_mtime_changes() {
        let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(100);
        let m1 = t0 + Duration::from_secs(1);
        let m2 = t0 + Duration::from_secs(2);
        let base = Instant::now();
        let mut check = StabilityCheck::new(t0, Duration::from_secs(1));

        assert!(!check.step(Some(FileObs { len: 10, mtime: m1 }), base));
        assert!(!check.step(
            Some(FileObs { len: 20, mtime: m2 }),
            base + Duration::from_millis(800)
        ));
        assert!(!check.step(
            Some(FileObs { len: 20, mtime: m2 }),
            base + Duration::from_millis(1500)
        ));
        assert!(check.step(
            Some(FileObs { len: 20, mtime: m2 }),
            base + Duration::from_millis(1800)
        ));
    }
}
