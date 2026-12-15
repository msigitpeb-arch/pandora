use std::collections::BTreeMap;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use pandora_proto::Event;
use portable_pty::{native_pty_system, ChildKiller, MasterPty};
use tokio::sync::broadcast;

use super::io::spawn_io_tasks;
use super::pane::{path_in_dir, PaneInfo, PaneStatus};
use super::ring::RingBuffer;
use super::screen::parser_lines;
use super::spawn::{build_command, build_pane_entry, master_io, pty_size};
use crate::store::Store;
use crate::CoreError;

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
    pub(super) screen: vt100::Parser,
    pub(super) output_tx: broadcast::Sender<Vec<u8>>,
    pub(super) master: Box<dyn MasterPty + Send>,
    pub(super) writer: Box<dyn Write + Send>,
    pub(super) killer: Box<dyn ChildKiller + Send + Sync>,
    pub(super) input_seen: bool,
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

    pub fn allocate_id(&self) -> Result<u64, CoreError> {
        let mut guard = self.lock_inner()?;
        let id = guard.next_id;
        guard.next_id += 1;
        Ok(id)
    }

    pub fn spawn(&self, spec: SpawnSpec) -> Result<u64, CoreError> {
        let id = self.allocate_id()?;
        self.spawn_with_id(id, spec)
    }

    pub fn spawn_with_id(&self, id: u64, spec: SpawnSpec) -> Result<u64, CoreError> {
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
        self.register_pane(id, spec, pair.master, writer, killer)?;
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
        id: u64,
        spec: SpawnSpec,
        master: Box<dyn MasterPty + Send>,
        writer: Box<dyn Write + Send>,
        killer: Box<dyn ChildKiller + Send + Sync>,
    ) -> Result<(), CoreError> {
        let info = {
            let mut guard = self.lock_inner()?;
            let entry = build_pane_entry(id, spec, master, writer, killer);
            let info = entry.info.clone();
            guard.panes.insert(id, entry);
            info
        };
        if let Some(store) = &self.store {
            store.pane_upsert(&info)?;
        }
        Ok(())
    }

    pub fn write(&self, id: u64, data: &[u8]) -> Result<(), CoreError> {
        let mut guard = self.lock_inner()?;
        let pane = guard.panes.get_mut(&id).ok_or(CoreError::NoSuchPane(id))?;
        pane.writer
            .write_all(data)
            .map_err(|e| CoreError::Pty(e.to_string()))?;
        pane.writer
            .flush()
            .map_err(|e| CoreError::Pty(e.to_string()))?;
        if !data.is_empty() {
            pane.input_seen = true;
        }
        Ok(())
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
            pane.screen.set_size(rows, cols);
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

    pub fn screen_lines(&self, id: u64) -> Result<Vec<String>, CoreError> {
        let guard = self.lock_inner()?;
        let pane = guard.panes.get(&id).ok_or(CoreError::NoSuchPane(id))?;
        Ok(parser_lines(&pane.screen))
    }

    pub fn screen(&self, id: u64) -> Result<(Vec<String>, u16, u16), CoreError> {
        let guard = self.lock_inner()?;
        let pane = guard.panes.get(&id).ok_or(CoreError::NoSuchPane(id))?;
        Ok((parser_lines(&pane.screen), pane.info.cols, pane.info.rows))
    }

    pub fn subscribe_output(&self, id: u64) -> Result<broadcast::Receiver<Vec<u8>>, CoreError> {
        let guard = self.lock_inner()?;
        let pane = guard.panes.get(&id).ok_or(CoreError::NoSuchPane(id))?;
        Ok(pane.output_tx.subscribe())
    }

    pub fn is_exited(&self, id: u64) -> Result<bool, CoreError> {
        let guard = self.lock_inner()?;
        let pane = guard.panes.get(&id).ok_or(CoreError::NoSuchPane(id))?;
        Ok(matches!(pane.info.status, PaneStatus::Exited { .. }))
    }

    pub fn input_seen(&self, id: u64) -> Result<bool, CoreError> {
        let guard = self.lock_inner()?;
        let pane = guard.panes.get(&id).ok_or(CoreError::NoSuchPane(id))?;
        Ok(pane.input_seen)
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

    pub fn remove_in_dir(&self, dir: &std::path::Path) -> Result<usize, CoreError> {
        let mut removed = Vec::new();
        {
            let mut guard = self.lock_inner()?;
            let ids: Vec<u64> = guard
                .panes
                .iter()
                .filter(|(_, p)| path_in_dir(&p.info.cwd, dir))
                .map(|(id, _)| *id)
                .collect();
            for id in ids {
                if let Some(pane) = guard.panes.remove(&id) {
                    removed.push((id, pane));
                }
            }
        }
        let mut killed_running = 0usize;
        for (id, mut pane) in removed {
            if matches!(pane.info.status, PaneStatus::Running) {
                let _ = pane.killer.kill();
                killed_running += 1;
            }
            if let Some(store) = &self.store {
                store.pane_delete(id)?;
            }
        }
        if let Some(store) = &self.store {
            for rec in store.list_panes()? {
                if path_in_dir(&rec.cwd, dir) {
                    store.pane_delete(rec.id)?;
                }
            }
        }
        Ok(killed_running)
    }

    fn lock_inner(&self) -> Result<MutexGuard<'_, ManagerInner>, CoreError> {
        self.inner
            .lock()
            .map_err(|_| CoreError::Pty("pty manager lock poisoned".into()))
    }
}
