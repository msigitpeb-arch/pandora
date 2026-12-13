#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use pandora_proto::{default_endpoint, listen, ProtoError};
use thiserror::Error;
use tokio::sync::{broadcast, watch as tokio_watch};
use tokio::task::JoinHandle;

pub mod agents;
pub mod cli;
pub mod env;
pub mod lock;
pub mod log;
pub mod paths;
pub mod project;
pub mod pty;
pub mod rpc_agent;
pub mod rpc_kv;
pub mod rpc_pane;
pub mod rpc_project;
pub mod server;
pub mod store;
pub mod watch;

pub use server::Exit;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("pandora-core is already running")]
    AlreadyRunning,
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("protocol error: {0}")]
    Proto(#[from] ProtoError),
    #[error("environment error: {0}")]
    Env(String),
    #[error("pty error: {0}")]
    Pty(String),
    #[error("no such pane: {0}")]
    NoSuchPane(u64),
    #[error("store error: {0}")]
    Store(String),
    #[error("git error: {0}")]
    Git(String),
    #[error("{0}")]
    Invalid(String),
}

impl From<rusqlite::Error> for CoreError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Store(err.to_string())
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct RunOptions {
    pub after_restart: bool,
}

pub async fn run(opts: RunOptions) -> Result<Exit, CoreError> {
    let data_dir = paths::data_dir()?;
    let db_path = data_dir.join("pandora.db");
    let _lock = acquire_lock(data_dir.clone(), opts.after_restart).await?;
    let store = Arc::new(store::Store::open(&db_path)?);
    let _ = store.mark_running_panes_exited()?;
    let initial_env = env::fresh_env()?;
    let listener = listen(&default_endpoint()?).await?;

    let (events_tx, _) = broadcast::channel(64);
    let (shutdown_tx, shutdown_rx) = tokio_watch::channel(None);
    let pty = pty::PtyManager::with_store(events_tx.clone(), Arc::clone(&store))?;
    let registry = Arc::new(agents::Registry::load(&data_dir)?);
    let state = Arc::new(server::CoreState::new(
        events_tx.clone(),
        shutdown_tx.clone(),
        pty.clone(),
        store,
        registry,
        data_dir,
    ));

    let watcher = tokio::spawn(watch::run(initial_env, events_tx, shutdown_rx.clone()));
    let ctrl_c = spawn_ctrl_c(shutdown_tx.clone());

    tracing::info!(pid = std::process::id(), "pandora-core started");
    let result = server::serve(listener, state, shutdown_rx).await;
    let _ = pty.kill_all();
    stop_tasks(shutdown_tx, ctrl_c, watcher).await;
    result
}

async fn acquire_lock(
    data_dir: PathBuf,
    after_restart: bool,
) -> Result<lock::InstanceLock, CoreError> {
    let wait = if after_restart {
        Duration::from_secs(5)
    } else {
        Duration::ZERO
    };
    tokio::task::spawn_blocking(move || lock::acquire(&data_dir, wait))
        .await
        .map_err(|err| CoreError::Io(std::io::Error::other(err)))?
}

fn spawn_ctrl_c(shutdown_tx: tokio_watch::Sender<Option<Exit>>) -> JoinHandle<()> {
    tokio::spawn(async move {
        if tokio::signal::ctrl_c().await.is_ok() {
            let _ = shutdown_tx.send(Some(Exit::Shutdown));
        }
    })
}

async fn stop_tasks(
    shutdown_tx: tokio_watch::Sender<Option<Exit>>,
    ctrl_c: JoinHandle<()>,
    watcher: JoinHandle<()>,
) {
    let _ = shutdown_tx.send(Some(Exit::Shutdown));
    ctrl_c.abort();
    let _ = watcher.await;
}
