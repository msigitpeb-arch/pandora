use std::future::Future;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use tokio::sync::watch;
use tokio::task::JoinHandle;

pub const DEFAULT_INITIAL_BACKOFF: Duration = Duration::from_millis(250);
pub const DEFAULT_MAX_BACKOFF: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub struct Backoff {
    current: Duration,
    max: Duration,
}

impl Default for Backoff {
    fn default() -> Self {
        Self::new(DEFAULT_INITIAL_BACKOFF, DEFAULT_MAX_BACKOFF)
    }
}

impl Backoff {
    pub fn new(initial: Duration, max: Duration) -> Self {
        Self {
            current: initial.min(max),
            max,
        }
    }

    pub fn next_delay(&mut self) -> Duration {
        let delay = self.current.min(self.max);
        self.current = delay.saturating_mul(2).min(self.max);
        delay
    }
}

struct ActiveRecovery {
    id: u64,
    handle: JoinHandle<()>,
}

struct RecoveryGuard {
    ctrl: Weak<RecoveryController>,
    id: u64,
}

impl Drop for RecoveryGuard {
    fn drop(&mut self) {
        if let Some(ctrl) = self.ctrl.upgrade() {
            let mut guard = ctrl.active.lock().unwrap_or_else(|e| e.into_inner());
            if guard.as_ref().is_some_and(|a| a.id == self.id) {
                *guard = None;
            }
        }
    }
}

pub struct RecoveryController {
    shutdown_tx: watch::Sender<bool>,
    shutting_down: AtomicBool,
    next_id: AtomicU64,
    active: Mutex<Option<ActiveRecovery>>,
}

impl Default for RecoveryController {
    fn default() -> Self {
        Self::new()
    }
}

impl RecoveryController {
    pub fn new() -> Self {
        let (shutdown_tx, _) = watch::channel(false);
        Self {
            shutdown_tx,
            shutting_down: AtomicBool::new(false),
            next_id: AtomicU64::new(1),
            active: Mutex::new(None),
        }
    }

    pub fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::SeqCst)
    }

    pub fn shutdown(&self) {
        self.shutting_down.store(true, Ordering::SeqCst);
        let _ = self.shutdown_tx.send(true);
        self.cancel();
    }

    pub fn cancel(&self) {
        let active = self
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        if let Some(item) = active {
            item.handle.abort();
        }
    }

    pub fn try_spawn<F, Fut>(self: &Arc<Self>, spawn_fn: F) -> bool
    where
        F: FnOnce(watch::Receiver<bool>) -> Fut + Send + 'static,
        Fut: Future<Output = ()> + Send + 'static,
    {
        if self.is_shutting_down() {
            return false;
        }
        let mut guard = self.active.lock().unwrap_or_else(|e| e.into_inner());
        if self.is_shutting_down() || guard.is_some() {
            return false;
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let shutdown_rx = self.shutdown_tx.subscribe();
        let cleanup = RecoveryGuard {
            ctrl: Arc::downgrade(self),
            id,
        };
        let handle = tokio::spawn(async move {
            let _cleanup = cleanup;
            spawn_fn(shutdown_rx).await;
        });
        *guard = Some(ActiveRecovery { id, handle });
        true
    }
}

pub async fn sleep_or_shutdown(
    delay: Duration,
    shutdown_rx: &mut watch::Receiver<bool>,
) -> bool {
    if *shutdown_rx.borrow() {
        return false;
    }
    tokio::select! {
        _ = tokio::time::sleep(delay) => !*shutdown_rx.borrow(),
        changed = shutdown_rx.changed() => {
            let _ = changed;
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use tokio::sync::Notify;

    use super::*;

    #[test]
    fn backoff_doubles_and_caps_at_max() {
        let mut backoff = Backoff::default();
        let seq: Vec<u64> = (0..7)
            .map(|_| backoff.next_delay().as_millis() as u64)
            .collect();
        assert_eq!(seq, vec![250, 500, 1000, 2000, 4000, 5000, 5000]);
    }

    #[tokio::test]
    async fn single_flight_guard_blocks_concurrent_recovery() {
        let ctrl = Arc::new(RecoveryController::new());
        let gate = Arc::new(Notify::new());
        let started = Arc::new(Notify::new());
        let runs = Arc::new(AtomicU64::new(0));

        let g1 = Arc::clone(&gate);
        let s1 = Arc::clone(&started);
        let r1 = Arc::clone(&runs);
        assert!(ctrl.try_spawn(move |_| async move {
            r1.fetch_add(1, Ordering::SeqCst);
            s1.notify_one();
            g1.notified().await;
        }));
        started.notified().await;

        let r2 = Arc::clone(&runs);
        assert!(!ctrl.try_spawn(move |_| async move {
            r2.fetch_add(1, Ordering::SeqCst);
        }));
        assert_eq!(runs.load(Ordering::SeqCst), 1);

        gate.notify_one();
        tokio::time::sleep(Duration::from_millis(20)).await;
        assert!(ctrl.try_spawn(|_| async {}));
    }

    #[tokio::test]
    async fn shutdown_interrupts_backoff_and_blocks_new_recovery() {
        let (tx, mut rx) = watch::channel(false);
        let sleep_task = tokio::spawn(async move { sleep_or_shutdown(Duration::from_secs(60), &mut rx).await });
        tokio::time::sleep(Duration::from_millis(10)).await;
        let _ = tx.send(true);
        assert!(!tokio::time::timeout(Duration::from_secs(1), sleep_task)
            .await
            .unwrap()
            .unwrap());

        struct DropNotify(Arc<Notify>);
        impl Drop for DropNotify {
            fn drop(&mut self) {
                self.0.notify_one();
            }
        }

        let ctrl = Arc::new(RecoveryController::new());
        let stopped = Arc::new(Notify::new());
        let guard_notify = Arc::clone(&stopped);
        assert!(ctrl.try_spawn(move |mut rx| async move {
            let _drop = DropNotify(guard_notify);
            let _ = sleep_or_shutdown(Duration::from_secs(60), &mut rx).await;
        }));
        tokio::time::sleep(Duration::from_millis(10)).await;
        ctrl.shutdown();
        tokio::time::timeout(Duration::from_secs(1), stopped.notified())
            .await
            .unwrap();
        assert!(ctrl.is_shutting_down());
        assert!(!ctrl.try_spawn(|_| async {}));
    }
}
