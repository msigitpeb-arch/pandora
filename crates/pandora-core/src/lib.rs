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
pub mod attach;
pub mod chat;
pub mod cli;
pub mod cli_env;
pub mod env;
pub mod events;
pub mod fs_ops;
pub mod git_ops;
pub mod hook;
pub mod lock;
pub mod log;
pub mod login_env;
pub mod models_sync;
pub mod orch;
pub mod paths;
pub mod project;
pub mod pty;
pub mod rpc_agent;
mod rpc_agent_list;
mod rpc_agent_settings;
pub mod rpc_attach;
pub mod rpc_chat;
pub mod rpc_events;
pub mod rpc_fs;
pub mod rpc_git;
pub mod rpc_hook;
pub mod rpc_kv;
pub mod rpc_pane;
pub mod rpc_preflight;
pub mod rpc_project;
mod rpc_router;
pub mod rpc_skills;
pub mod server;
pub mod session;
pub mod skills;
pub mod status;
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
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("{0}")]
    Invalid(String),
}

impl From<rusqlite::Error> for CoreError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Store(err.to_string())
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct RunOptions {
    pub after_restart: bool,
}

pub async fn run(opts: RunOptions) -> Result<Exit, CoreError> {
    let data_dir = paths::data_dir()?;
    let _lock = acquire_lock(data_dir.clone(), opts.after_restart).await?;
    let store = Arc::new(store::Store::open(&data_dir.join("pandora.db"))?);
    let _ = store.mark_running_panes_exited()?;
    let initial_env = env::fresh_env()?;
    let listener = listen(&default_endpoint()?).await?;

    let (events_tx, _) = broadcast::channel(64);
    let (shutdown_tx, shutdown_rx) = tokio_watch::channel(None);
    let pty = pty::PtyManager::with_store(events_tx.clone(), Arc::clone(&store))?;
    let state = build_state(
        &data_dir,
        &events_tx,
        &shutdown_tx,
        &pty,
        Arc::clone(&store),
        opts.after_restart,
    )?;

    let notifier = events::notify::spawn(store, events_tx.clone(), shutdown_rx.clone());
    let _ = events_tx.send(pandora_proto::Event::new(
        events::topics::CORE_STARTED,
        serde_json::json!({
            "at": state.started_unix(),
            "after_restart": opts.after_restart,
        }),
    ));
    let watcher = tokio::spawn(watch::run(initial_env, events_tx, shutdown_rx.clone()));
    let model_sync = tokio::spawn(models_sync::run(
        Arc::clone(&state.registry),
        Arc::clone(&state.store),
        shutdown_rx.clone(),
    ));
    let ctrl_c = spawn_ctrl_c(shutdown_tx.clone());

    tracing::info!(pid = std::process::id(), "pandora-core started");
    let result = server::serve(listener, Arc::clone(&state), shutdown_rx).await;
    state.fs_watch.stop_all();
    state.sessions.shutdown_all().await;
    let _ = pty.kill_all();
    stop_tasks(shutdown_tx, ctrl_c, watcher, model_sync, notifier).await;
    result
}

fn build_state(
    data_dir: &std::path::Path,
    events_tx: &broadcast::Sender<pandora_proto::Event>,
    shutdown_tx: &tokio_watch::Sender<Option<Exit>>,
    pty: &pty::PtyManager,
    store: Arc<store::Store>,
    after_restart: bool,
) -> Result<Arc<server::CoreState>, CoreError> {
    let registry = Arc::new(agents::Registry::load(data_dir)?);
    Ok(Arc::new(
        server::CoreState::new(
            events_tx.clone(),
            shutdown_tx.clone(),
            pty.clone(),
            store,
            registry,
            data_dir.to_path_buf(),
        )
        .with_after_restart(after_restart),
    ))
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
    model_sync: JoinHandle<()>,
    notifier: JoinHandle<()>,
) {
    let _ = shutdown_tx.send(Some(Exit::Shutdown));
    ctrl_c.abort();
    let _ = watcher.await;
    let _ = model_sync.await;
    let _ = notifier.await;
}
