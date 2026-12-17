use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Instant;

use pandora_proto::Event;
use tokio::sync::broadcast;

use super::adapter::AdapterEvent;
pub(crate) use super::item::{emit_item, emit_state, persist_item};
use super::item::{ItemKind, PermissionOption, PermissionStatus, SessionItem, SessionState};
use crate::store::Store;
use crate::CoreError;

pub(super) const AGENT_BUSY_MSG: &str =
    "The agent is still working. Wait for it to finish, then try again.";

pub(super) async fn record_user_prompt(
    store: &Store,
    events: &broadcast::Sender<Event>,
    buffer: &tokio::sync::Mutex<TurnBuffer>,
    orch_id: i64,
    text: &str,
    client_message_id: Option<String>,
) -> Result<String, CoreError> {
    let (item_id, is_first_user) = {
        let mut buf = buffer.lock().await;
        let had_user = buf
            .items()
            .iter()
            .any(|i| matches!(i.kind, ItemKind::User { .. }));
        let id = buf.push_user(store, events, text.to_owned(), client_message_id)?;
        (id, !had_user)
    };
    if is_first_user {
        crate::orch::title::apply_auto_title_if_pending(store, events, orch_id, text);
    }
    Ok(item_id)
}

pub struct TurnBuffer {
    pub(super) orch_id: i64,
    pub(super) worktree_path: Option<PathBuf>,
    next_seq: i64,
    pub(super) items: Vec<SessionItem>,
    pub(super) turn_indices: Vec<usize>,
    pending_perms: Vec<(usize, String)>,
    pub(super) last_emit: HashMap<String, Instant>,
    pub(super) dirty_emit: HashMap<String, usize>,
    pub(super) keyed_items: HashMap<String, usize>,
    turn_active: bool,
    turn_started_at: Option<Instant>,
}

impl TurnBuffer {
    pub fn new(
        orch_id: i64,
        worktree_path: Option<PathBuf>,
        items: Vec<SessionItem>,
        max_seq: i64,
    ) -> Self {
        Self {
            orch_id,
            worktree_path,
            next_seq: max_seq,
            items,
            turn_indices: Vec::new(),
            pending_perms: Vec::new(),
            last_emit: HashMap::new(),
            dirty_emit: HashMap::new(),
            keyed_items: HashMap::new(),
            turn_active: false,
            turn_started_at: None,
        }
    }

    pub fn is_turn_active(&self) -> bool {
        self.turn_active
    }

    pub fn items(&self) -> Vec<SessionItem> {
        self.items.clone()
    }

    pub fn push_user(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        text: String,
        client_message_id: Option<String>,
    ) -> Result<String, CoreError> {
        self.turn_active = true;
        self.turn_started_at = Some(Instant::now());
        let idx = self.push_item(ItemKind::User {
            text,
            client_message_id,
        });
        let item = self.items[idx].clone();
        persist_item(store, self.orch_id, &item)?;
        emit_item(events, self.orch_id, &item);
        Ok(item.item_id)
    }

    pub fn push_agent_switch(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        from: (String, Option<String>),
        to: (String, Option<String>),
    ) -> Result<String, CoreError> {
        let idx = self.push_item(ItemKind::AgentSwitch {
            from: from.0,
            to: to.0,
            from_model: from.1,
            to_model: to.1,
        });
        let item = self.items[idx].clone();
        persist_item(store, self.orch_id, &item)?;
        emit_item(events, self.orch_id, &item);
        Ok(item.item_id)
    }

    pub fn push_status(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        text: String,
    ) -> Result<String, CoreError> {
        let idx = self.push_item(ItemKind::Status { text });
        let item = self.items[idx].clone();
        persist_item(store, self.orch_id, &item)?;
        emit_item(events, self.orch_id, &item);
        Ok(item.item_id)
    }

    pub fn fail_turn(&mut self, store: &Store, events: &broadcast::Sender<Event>, message: String) {
        self.flush_turn(store, events);
        self.apply_simple(store, events, ItemKind::Error { message });
        if self.turn_active {
            let duration_ms = self.elapsed_turn_ms();
            let _ = self.apply_turn_end(store, events, "error".into(), duration_ms);
        }
    }

    pub(super) fn cancel_turn(&mut self, store: &Store, events: &broadcast::Sender<Event>) {
        if !self.turn_active {
            return;
        }
        let duration_ms = self.elapsed_turn_ms();
        let _ = self.apply_turn_end(store, events, "cancelled".into(), duration_ms);
    }

    fn elapsed_turn_ms(&self) -> u64 {
        self.turn_started_at
            .map(|t| t.elapsed().as_millis() as u64)
            .unwrap_or(0)
    }

    pub fn apply_event(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        ev: AdapterEvent,
    ) -> Option<SessionState> {
        match ev {
            AdapterEvent::PermissionRequest {
                request_id,
                title,
                options,
            } => self.apply_perm_req(events, request_id, title, options),
            AdapterEvent::TurnEnd {
                stop_reason,
                duration_ms,
            } => self.apply_turn_end(store, events, stop_reason, duration_ms),
            AdapterEvent::Error { message } => {
                self.fail_turn(store, events, message);
                Some(SessionState::Idle)
            }
            AdapterEvent::Exited { code } => self.apply_exited(store, events, code),
            AdapterEvent::InitModel { .. } => None,
            other => {
                self.apply_content_event(store, events, other);
                None
            }
        }
    }

    fn apply_content_event(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        ev: AdapterEvent,
    ) {
        match ev {
            AdapterEvent::AgentChunk { text } => self.append_chunk(events, true, text),
            AdapterEvent::KeyedAgentChunk { key, text } => {
                self.upsert_keyed_agent(store, events, key, text, false)
            }
            AdapterEvent::KeyedAgentFinal { key, text } => {
                self.upsert_keyed_agent(store, events, key, text, true)
            }
            AdapterEvent::ThoughtChunk { text } => self.append_chunk(events, false, text),
            AdapterEvent::UserChunk { text } => self.apply_simple(
                store,
                events,
                ItemKind::User {
                    text,
                    client_message_id: None,
                },
            ),
            AdapterEvent::ToolCall {
                tool_id,
                title,
                tool_kind,
                status,
                detail,
            } => self.apply_tool_call(store, events, tool_id, title, tool_kind, status, detail),
            AdapterEvent::ToolUpdate {
                tool_id,
                status,
                detail,
                title,
            } => self.apply_tool_update(store, events, &tool_id, status, detail, title),
            AdapterEvent::Plan { entries } => self.apply_plan(events, entries),
            _ => {}
        }
    }

    fn apply_simple(&mut self, store: &Store, events: &broadcast::Sender<Event>, kind: ItemKind) {
        let idx = self.push_item(kind);
        let item = self.items[idx].clone();
        let _ = persist_item(store, self.orch_id, &item);
        emit_item(events, self.orch_id, &item);
    }

    fn apply_perm_req(
        &mut self,
        events: &broadcast::Sender<Event>,
        request_id: String,
        title: String,
        options: Vec<super::item::PermissionOption>,
    ) -> Option<SessionState> {
        let idx = self.push_item(ItemKind::Permission {
            request_id: request_id.clone(),
            title,
            options,
            status: PermissionStatus::Pending,
            chosen: None,
        });
        self.turn_indices.push(idx);
        self.pending_perms.push((idx, request_id));
        emit_item(events, self.orch_id, &self.items[idx]);
        Some(SessionState::Blocked)
    }

    fn apply_turn_end(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        stop_reason: String,
        duration_ms: u64,
    ) -> Option<SessionState> {
        if !self.turn_active {
            return Some(SessionState::Idle);
        }
        self.turn_active = false;
        self.turn_started_at = None;
        self.flush_turn(store, events);
        self.apply_simple(
            store,
            events,
            ItemKind::TurnEnd {
                stop_reason,
                duration_ms,
            },
        );
        Some(SessionState::Idle)
    }

    fn apply_exited(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        code: Option<i32>,
    ) -> Option<SessionState> {
        if self.turn_active {
            let msg = match code {
                Some(c) => format!("agent exited with code {c}"),
                None => "agent exited unexpectedly".into(),
            };
            self.fail_turn(store, events, msg);
        } else {
            self.flush_turn(store, events);
        }
        self.apply_simple(store, events, ItemKind::Exited { code });
        Some(SessionState::Exited)
    }

    pub fn resolve_permission(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        request_id: &str,
        option_id: Option<&str>,
    ) -> bool {
        if let Some(pos) = self
            .pending_perms
            .iter()
            .position(|(_, id)| id == request_id)
        {
            let (idx, _) = self.pending_perms.remove(pos);
            if let ItemKind::Permission {
                options,
                status,
                chosen,
                ..
            } = &mut self.items[idx].kind
            {
                *status = permission_status_for(options, option_id);
                *chosen = option_id.map(str::to_owned);
            }
            let item = self.items[idx].clone();
            let _ = persist_item(store, self.orch_id, &item);
            emit_item(events, self.orch_id, &item);
        }
        !self.pending_perms.is_empty()
    }

    pub fn drain_pending_permissions(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
    ) -> Vec<String> {
        let pending = std::mem::take(&mut self.pending_perms);
        let mut ids = Vec::with_capacity(pending.len());
        for (idx, req_id) in pending {
            if let ItemKind::Permission { status, chosen, .. } = &mut self.items[idx].kind {
                *status = PermissionStatus::Cancelled;
                *chosen = None;
            }
            let item = self.items[idx].clone();
            let _ = persist_item(store, self.orch_id, &item);
            emit_item(events, self.orch_id, &item);
            ids.push(req_id);
        }
        ids
    }

    pub(super) fn push_item(&mut self, kind: ItemKind) -> usize {
        self.next_seq += 1;
        let seq = self.next_seq;
        let item_id = format!("item-{seq}");
        let idx = self.items.len();
        self.items.push(SessionItem { item_id, seq, kind });
        idx
    }
}

fn permission_status_for(
    options: &[PermissionOption],
    option_id: Option<&str>,
) -> PermissionStatus {
    let Some(id) = option_id else {
        return PermissionStatus::Cancelled;
    };
    let kind = options.iter().find(|o| o.id == id).map(|o| o.kind.as_str());
    if matches!(kind, Some("reject_once" | "reject_always")) {
        PermissionStatus::Denied
    } else {
        PermissionStatus::Allowed
    }
}
