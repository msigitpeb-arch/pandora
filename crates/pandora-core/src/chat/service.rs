use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use pandora_proto::Event;
use serde_json::json;
use tokio::sync::broadcast;
use tokio::time::MissedTickBehavior;

use super::claude::find_transcript;
use super::message::ChatMessage;
use super::tail::TranscriptTail;
use crate::events::topics;
use crate::pty::PtyManager;
use crate::status::StatusTracker;

pub const MAX_HISTORY_MESSAGES: usize = 2000;
pub const POLL_INTERVAL: Duration = Duration::from_millis(500);

#[derive(Default)]
struct PaneChatState {
    messages: VecDeque<ChatMessage>,
}

#[derive(Clone)]
pub struct ChatService {
    panes: Arc<Mutex<HashMap<u64, PaneChatState>>>,
    pty: PtyManager,
    status: StatusTracker,
    events: broadcast::Sender<Event>,
}

impl ChatService {
    pub fn new(pty: PtyManager, status: StatusTracker, events: broadcast::Sender<Event>) -> Self {
        Self {
            panes: Arc::new(Mutex::new(HashMap::new())),
            pty,
            status,
            events,
        }
    }

    pub fn track_pane(&self, pane_id: u64, cwd: PathBuf, started_after: SystemTime) {
        let Some(home) = dirs::home_dir() else {
            tracing::warn!(
                pane_id,
                "cannot track chat transcript: home dir unavailable"
            );
            return;
        };
        self.track_pane_with_home(pane_id, home, cwd, started_after);
    }

    pub fn track_pane_with_home(
        &self,
        pane_id: u64,
        home: PathBuf,
        cwd: PathBuf,
        started_after: SystemTime,
    ) {
        if let Ok(mut guard) = self.panes.lock() {
            guard.entry(pane_id).or_default();
        }
        let service = self.clone();
        let events_rx = self.events.subscribe();
        let poller = PanePoller {
            pane_id,
            home,
            cwd,
            started_after,
            service,
            tail: TailState::default(),
        };
        tokio::spawn(run_chat_poller(poller, events_rx));
    }

    pub fn history(&self, pane_id: u64) -> Option<Vec<ChatMessage>> {
        let guard = self.panes.lock().ok()?;
        let state = guard.get(&pane_id)?;
        Some(state.messages.iter().cloned().collect())
    }

    fn append_messages(&self, pane_id: u64, msgs: &[ChatMessage]) {
        if let Ok(mut guard) = self.panes.lock() {
            let state = guard.entry(pane_id).or_default();
            for msg in msgs {
                if state.messages.len() >= MAX_HISTORY_MESSAGES {
                    state.messages.pop_front();
                }
                state.messages.push_back(msg.clone());
            }
        }
    }
}

#[derive(Default)]
pub struct TailState {
    session_id: Option<String>,
    tail: Option<TranscriptTail>,
}

struct PanePoller {
    pane_id: u64,
    home: PathBuf,
    cwd: PathBuf,
    started_after: SystemTime,
    service: ChatService,
    tail: TailState,
}

impl PanePoller {
    fn poll(&mut self) {
        let status = &self.service.status;
        let pane_id = self.pane_id;
        let msgs = poll_transcript(
            &self.home,
            &self.cwd,
            self.started_after,
            &mut self.tail,
            || status.session_id(pane_id),
        );
        if msgs.is_empty() {
            return;
        }
        self.service.append_messages(self.pane_id, &msgs);
        let _ = self.service.events.send(Event::new(
            topics::CHAT_APPENDED,
            json!({ "pane_id": self.pane_id, "messages": msgs }),
        ));
    }
}

async fn run_chat_poller(mut poller: PanePoller, mut events_rx: broadcast::Receiver<Event>) {
    if poller
        .service
        .pty
        .is_exited(poller.pane_id)
        .unwrap_or(false)
    {
        poller.poll();
        return;
    }
    let mut ticker = tokio::time::interval(POLL_INTERVAL);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            _ = ticker.tick() => poller.poll(),
            ev = events_rx.recv() => match ev {
                Ok(event) if is_pane_exited(&event, poller.pane_id) => {
                    poller.poll();
                    break;
                }
                Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    }
}

pub fn poll_transcript(
    home: &Path,
    cwd: &Path,
    started_after: SystemTime,
    state: &mut TailState,
    mut get_session_id: impl FnMut() -> Option<String>,
) -> Vec<ChatMessage> {
    refresh_tail(home, cwd, started_after, state, &mut get_session_id);
    state
        .tail
        .as_mut()
        .and_then(|active| active.poll().ok())
        .unwrap_or_default()
}

fn refresh_tail(
    home: &Path,
    cwd: &Path,
    started_after: SystemTime,
    state: &mut TailState,
    get_session_id: &mut impl FnMut() -> Option<String>,
) {
    if let Some(sid) = get_session_id() {
        if state.session_id.as_deref() != Some(sid.as_str()) || state.tail.is_none() {
            state.session_id = Some(sid.clone());
            state.tail = find_transcript(home, cwd, Some(&sid), started_after).map(|path| {
                match state.tail.take() {
                    Some(existing) if existing.path == path => existing,
                    _ => TranscriptTail::new(path),
                }
            });
        }
    } else if state.tail.is_none() {
        state.tail = find_transcript(home, cwd, None, started_after).map(TranscriptTail::new);
    }
}

fn is_pane_exited(event: &Event, pane_id: u64) -> bool {
    event.topic == topics::PANE_EXITED
        && event.data.get("id").and_then(|v| v.as_u64()) == Some(pane_id)
}
