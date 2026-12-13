use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use pandora_proto::Event;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use tokio::sync::broadcast;

use super::io::spawn_io_tasks;
use super::pane::{PaneInfo, PaneStatus};
use super::ring::{default_capacity, RingBuffer};
use crate::store::Store;
use crate::CoreError;

const OUTPUT_BROADCAST_CAP: usize = 256;

#[derive(Debug, Clone)]
pub struct SpawnSpec {
    pub command: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub cols: u16,
    pub rows: u16,
    pub env_overrides: BTreeMap<String, String>,
}

pub(super) struct PaneEntry {
    pub(super) info: PaneInfo,
    pub(super) scrollback: RingBuffer,
    pub(super) output_tx: broadcast::Sender<Vec<u8>>,
    master: Box<dyn MasterPty + Send>,
    pub(super) writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    #[cfg(windows)]
    pub(super) dsr_answered: bool,
}

pub(super) struct ManagerInner {
    next_id: u64,
    pub(super) panes: BTreeMap<u64, PaneEntry>,
}

#[derive(Clone)]
pub struct PtyManager {
    inner: Arc<Mutex<ManagerInner>>,
    events: broadcast::Sender<Event>,
    store: Option<Arc<Store>>,
}

impl PtyManager {
    pub fn new(events: broadcast::Sender<Event>) -> Self {
        Self {
            inner: Arc::new(Mutex::new(ManagerInner {
                next_id: 1,
                panes: BTreeMap::new(),
            })),
            events,
            store: None,
        }
    }

    pub fn with_store(
        events: broadcast::Sender<Event>,
        store: Arc<Store>,
    ) -> Result<Self, CoreError> {
        let next_id = store.max_pane_id()?.saturating_add(1).max(1);
        Ok(Self {
            inner: Arc::new(Mutex::new(ManagerInner {
                next_id,
                panes: BTreeMap::new(),
            })),
            events,
            store: Some(store),
        })
    }

    pub fn spawn(&self, spec: SpawnSpec) -> Result<u64, CoreError> {
        if spec.cols == 0 || spec.rows == 0 {
            return Err(CoreError::Pty("cols and rows must be > 0".into()));
        }
        let pair = native_pty_system()
            .openpty(pty_size(spec.cols, spec.rows))
            .map_err(|e| CoreError::Pty(e.to_string()))?;
        let child = pair
            .slave
            .spawn_command(build_command(&spec)?)
            .map_err(|e| CoreError::Pty(e.to_string()))?;
        drop(pair.slave);
        let (reader, writer) = master_io(&*pair.master)?;
        let killer = child.clone_killer();
        let id = self.register_pane(spec, pair.master, writer, killer)?;
        spawn_io_tasks(
            id,
            reader,
            child,
            &self.inner,
            &self.events,
            self.store.clone(),
        )?;
        Ok(id)
    }

    fn register_pane(
        &self,
        spec: SpawnSpec,
        master: Box<dyn MasterPty + Send>,
        writer: Box<dyn Write + Send>,
        killer: Box<dyn ChildKiller + Send + Sync>,
    ) -> Result<u64, CoreError> {
        let info = {
            let mut guard = self.lock_inner()?;
            let id = guard.next_id;
            guard.next_id += 1;
            let entry = build_pane_entry(id, spec, master, writer, killer);
            let info = entry.info.clone();
            guard.panes.insert(id, entry);
            info
        };
        if let Some(store) = &self.store {
            store.pane_upsert(&info)?;
        }
        Ok(info.id)
    }

    pub fn write(&self, id: u64, data: &[u8]) -> Result<(), CoreError> {
        let mut guard = self.lock_inner()?;
        let pane = guard.panes.get_mut(&id).ok_or(CoreError::NoSuchPane(id))?;
        pane.writer
            .write_all(data)
            .map_err(|e| CoreError::Pty(e.to_string()))?;
        pane.writer
            .flush()
            .map_err(|e| CoreError::Pty(e.to_string()))
    }

    pub fn resize(&self, id: u64, cols: u16, rows: u16) -> Result<(), CoreError> {
        if cols == 0 || rows == 0 {
            return Err(CoreError::Pty("cols and rows must be > 0".into()));
        }
        let info = {
            let mut guard = self.lock_inner()?;
            let pane = guard.panes.get_mut(&id).ok_or(CoreError::NoSuchPane(id))?;
            pane.master
                .resize(pty_size(cols, rows))
                .map_err(|e| CoreError::Pty(e.to_string()))?;
            pane.info.cols = cols;
            pane.info.rows = rows;
            pane.info.clone()
        };
        if let Some(store) = &self.store {
            store.pane_upsert(&info)?;
        }
        Ok(())
    }

    pub fn kill(&self, id: u64) -> Result<(), CoreError> {
        let mut guard = self.lock_inner()?;
        let pane = guard.panes.get_mut(&id).ok_or(CoreError::NoSuchPane(id))?;
        if matches!(pane.info.status, PaneStatus::Running) {
            let res = pane.killer.kill();
            #[cfg(windows)]
            if let Err(err) = res {
                tracing::warn!(pane_id = id, error = %err, "killer returned error on windows");
                return Ok(());
            }
            #[cfg(not(windows))]
            res.map_err(|e| CoreError::Pty(e.to_string()))?;
        }
        Ok(())
    }

    pub fn remove(&self, id: u64) -> Result<(), CoreError> {
        let removed = {
            let mut guard = self.lock_inner()?;
            guard.panes.remove(&id)
        };
        if let Some(mut pane) = removed {
            if matches!(pane.info.status, PaneStatus::Running) {
                let _ = pane.killer.kill();
            }
            if let Some(store) = &self.store {
                store.pane_delete(id)?;
            }
            return Ok(());
        }
        if let Some(store) = &self.store {
            if store.pane_delete(id)? {
                return Ok(());
            }
        }
        Err(CoreError::NoSuchPane(id))
    }

    pub fn list(&self) -> Result<Vec<PaneInfo>, CoreError> {
        let guard = self.lock_inner()?;
        Ok(guard.panes.values().map(|p| p.info.clone()).collect())
    }

    pub fn attach(&self, id: u64) -> Result<(Vec<u8>, broadcast::Receiver<Vec<u8>>), CoreError> {
        let guard = self.lock_inner()?;
        let pane = guard.panes.get(&id).ok_or(CoreError::NoSuchPane(id))?;
        Ok((pane.scrollback.snapshot(), pane.output_tx.subscribe()))
    }

    pub fn kill_all(&self) -> Result<(), CoreError> {
        let mut guard = self.lock_inner()?;
        for pane in guard.panes.values_mut() {
            if matches!(pane.info.status, PaneStatus::Running) {
                let _ = pane.killer.kill();
            }
        }
        Ok(())
    }

    fn lock_inner(&self) -> Result<MutexGuard<'_, ManagerInner>, CoreError> {
        self.inner
            .lock()
            .map_err(|_| CoreError::Pty("pty manager lock poisoned".into()))
    }
}

type MasterIo = (Box<dyn Read + Send>, Box<dyn Write + Send>);

fn master_io(master: &dyn MasterPty) -> Result<MasterIo, CoreError> {
    let reader = master
        .try_clone_reader()
        .map_err(|e| CoreError::Pty(e.to_string()))?;
    let writer = master
        .take_writer()
        .map_err(|e| CoreError::Pty(e.to_string()))?;
    Ok((reader, writer))
}

fn pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn build_child_env(
    overrides: &BTreeMap<String, String>,
) -> Result<BTreeMap<String, String>, CoreError> {
    let mut env = crate::env::fresh_env()?;
    for (key, val) in overrides {
        #[cfg(windows)]
        if let Some(prev) = env.keys().find(|k| k.eq_ignore_ascii_case(key)).cloned() {
            env.remove(&prev);
        }
        env.insert(key.clone(), val.clone());
    }
    Ok(env)
}

fn build_pane_entry(
    id: u64,
    spec: SpawnSpec,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
) -> PaneEntry {
    let (output_tx, _) = broadcast::channel(OUTPUT_BROADCAST_CAP);
    PaneEntry {
        info: PaneInfo {
            id,
            command: spec.command,
            args: spec.args,
            cwd: spec.cwd,
            cols: spec.cols,
            rows: spec.rows,
            status: PaneStatus::Running,
        },
        scrollback: RingBuffer::new(default_capacity()),
        output_tx,
        master,
        writer,
        killer,
        #[cfg(windows)]
        dsr_answered: false,
    }
}

fn build_command(spec: &SpawnSpec) -> Result<CommandBuilder, CoreError> {
    let env = build_child_env(&spec.env_overrides)?;
    let mut cmd = CommandBuilder::new(&spec.command);
    cmd.args(&spec.args);
    cmd.cwd(&spec.cwd);
    cmd.env_clear();
    for (key, val) in &env {
        cmd.env(key, val);
    }
    Ok(cmd)
}
