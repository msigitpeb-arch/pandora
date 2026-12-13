use std::io::Read;
#[cfg(windows)]
use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use pandora_proto::Event;
use portable_pty::Child;
use serde_json::json;
use tokio::sync::{broadcast, mpsc};

use super::manager::ManagerInner;
#[cfg(windows)]
use super::manager::PaneEntry;
use super::pane::PaneStatus;
use crate::events::topics;
use crate::store::Store;
use crate::CoreError;

pub const BATCH_DELAY: Duration = Duration::from_millis(16);
pub const BATCH_MAX_BYTES: usize = 64 * 1024;
const READ_BUF_BYTES: usize = 8192;
const PIPE_CHANNEL_CAP: usize = 256;

pub(super) fn spawn_io_tasks(
    id: u64,
    reader: Box<dyn Read + Send>,
    child: Box<dyn Child + Send + Sync>,
    inner: &Arc<Mutex<ManagerInner>>,
    events: &broadcast::Sender<Event>,
    store: Option<Arc<Store>>,
) -> Result<(), CoreError> {
    let (tx, rx) = mpsc::channel(PIPE_CHANNEL_CAP);
    std::thread::Builder::new()
        .name(format!("pty-read-{id}"))
        .spawn(move || read_loop(reader, tx))
        .map_err(|e| CoreError::Pty(e.to_string()))?;

    tokio::spawn(flush_loop(id, rx, Arc::clone(inner)));

    let wait_inner = Arc::clone(inner);
    let wait_events = events.clone();
    std::thread::Builder::new()
        .name(format!("pty-wait-{id}"))
        .spawn(move || wait_child(id, child, wait_inner, wait_events, store))
        .map_err(|e| CoreError::Pty(e.to_string()))?;
    Ok(())
}

fn read_loop(mut reader: Box<dyn Read + Send>, tx: mpsc::Sender<Vec<u8>>) {
    let mut buf = [0u8; READ_BUF_BYTES];
    loop {
        match reader.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if tx.blocking_send(buf[..n].to_vec()).is_err() {
                    break;
                }
            }
        }
    }
}

async fn flush_loop(id: u64, mut rx: mpsc::Receiver<Vec<u8>>, inner: Arc<Mutex<ManagerInner>>) {
    let mut batch = Vec::new();
    let mut deadline: Option<tokio::time::Instant> = None;
    loop {
        tokio::select! {
            maybe = rx.recv() => match maybe {
                Some(chunk) => handle_chunk(id, &inner, &mut batch, &mut deadline, &chunk),
                None => {
                    flush_batch(id, &inner, &mut batch);
                    break;
                }
            },
            () = async {
                if let Some(until) = deadline {
                    tokio::time::sleep_until(until).await;
                }
            }, if deadline.is_some() => {
                flush_batch(id, &inner, &mut batch);
                deadline = None;
            }
        }
    }
}

fn handle_chunk(
    id: u64,
    inner: &Arc<Mutex<ManagerInner>>,
    batch: &mut Vec<u8>,
    deadline: &mut Option<tokio::time::Instant>,
    chunk: &[u8],
) {
    batch.extend_from_slice(chunk);
    if batch.len() >= BATCH_MAX_BYTES {
        flush_batch(id, inner, batch);
        *deadline = None;
    } else if deadline.is_none() {
        *deadline = Some(tokio::time::Instant::now() + BATCH_DELAY);
    }
}

fn flush_batch(id: u64, inner: &Arc<Mutex<ManagerInner>>, batch: &mut Vec<u8>) {
    if batch.is_empty() {
        return;
    }
    let data = std::mem::take(batch);
    let Ok(mut guard) = inner.lock() else {
        return;
    };
    if let Some(pane) = guard.panes.get_mut(&id) {
        #[cfg(windows)]
        let mut data = data;
        #[cfg(windows)]
        answer_initial_dsr(pane, &mut data);
        if data.is_empty() {
            return;
        }
        pane.scrollback.push(&data);
        pane.screen.process(&data);
        let _ = pane.output_tx.send(data);
    }
}

#[cfg(windows)]
fn answer_initial_dsr(pane: &mut PaneEntry, data: &mut Vec<u8>) {
    const DSR: &[u8] = b"\x1b[6n";
    if pane.dsr_answered {
        return;
    }
    if let Some(pos) = data.windows(DSR.len()).position(|w| w == DSR) {
        pane.dsr_answered = true;
        let _ = pane.writer.write_all(b"\x1b[1;1R");
        let _ = pane.writer.flush();
        data.drain(pos..pos + DSR.len());
    }
}

fn wait_child(
    id: u64,
    mut child: Box<dyn Child + Send + Sync>,
    inner: Arc<Mutex<ManagerInner>>,
    events: broadcast::Sender<Event>,
    store: Option<Arc<Store>>,
) {
    let code = match child.wait() {
        Ok(status) => Some(status.exit_code() as i32),
        Err(err) => {
            tracing::warn!(pane_id = id, error = %err, "wait on child failed");
            None
        }
    };
    if let Ok(mut guard) = inner.lock() {
        if let Some(pane) = guard.panes.get_mut(&id) {
            pane.info.status = PaneStatus::Exited { code };
        }
    }
    if let Some(store) = &store {
        if let Err(err) = store.pane_set_exited(id, code) {
            tracing::warn!(pane_id = id, error = %err, "failed to persist pane exit");
        }
    }
    let _ = events.send(Event::new(
        topics::PANE_EXITED,
        json!({ "id": id, "code": code }),
    ));
}
