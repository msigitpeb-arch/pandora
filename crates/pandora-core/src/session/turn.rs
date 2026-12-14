use std::collections::HashMap;
use std::time::{Duration, Instant};

use pandora_proto::Event;
use serde_json::json;
use tokio::sync::broadcast;

use super::adapter::AdapterEvent;
use super::item::{ItemKind, PermissionStatus, SessionItem, SessionState, ToolStatus};
use crate::events::topics;
use crate::store::Store;
use crate::CoreError;

const CHUNK_THROTTLE: Duration = Duration::from_millis(50);

pub struct TurnBuffer {
    orch_id: i64,
    next_seq: i64,
    items: Vec<SessionItem>,
    turn_indices: Vec<usize>,
    pending_perms: Vec<(usize, String)>,
    last_emit: HashMap<String, Instant>,
    dirty_emit: HashMap<String, usize>,
}

impl TurnBuffer {
    pub fn new(orch_id: i64, items: Vec<SessionItem>, max_seq: i64) -> Self {
        Self {
            orch_id,
            next_seq: max_seq,
            items,
            turn_indices: Vec::new(),
            pending_perms: Vec::new(),
            last_emit: HashMap::new(),
            dirty_emit: HashMap::new(),
        }
    }

    pub fn items(&self) -> Vec<SessionItem> {
        self.items.clone()
    }

    pub fn push_user(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        text: String,
    ) -> Result<String, CoreError> {
        let idx = self.push_item(ItemKind::User { text });
        let item = self.items[idx].clone();
        persist_item(store, self.orch_id, &item)?;
        emit_item(events, self.orch_id, &item);
        Ok(item.item_id)
    }

    pub fn apply_event(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        ev: AdapterEvent,
    ) -> Option<SessionState> {
        match ev {
            AdapterEvent::AgentChunk { text } => self.append_chunk(events, true, text),
            AdapterEvent::ThoughtChunk { text } => self.append_chunk(events, false, text),
            AdapterEvent::UserChunk { text } => self.apply_user_chunk(store, events, text),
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
            AdapterEvent::PermissionRequest {
                request_id,
                title,
                options,
            } => return self.apply_perm_req(events, request_id, title, options),
            AdapterEvent::TurnEnd {
                stop_reason,
                duration_ms,
            } => return self.apply_turn_end(store, events, stop_reason, duration_ms),
            AdapterEvent::Error { message } => {
                self.apply_simple(store, events, ItemKind::Error { message })
            }
            AdapterEvent::Exited { code } => return self.apply_exited(store, events, code),
        }
        None
    }

    fn apply_user_chunk(&mut self, store: &Store, events: &broadcast::Sender<Event>, text: String) {
        self.apply_simple(store, events, ItemKind::User { text });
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
        self.flush_turn(store, events);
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
            if let ItemKind::Permission { status, chosen, .. } = &mut self.items[idx].kind {
                *status = if option_id.is_some() {
                    PermissionStatus::Allowed
                } else {
                    PermissionStatus::Cancelled
                };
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

    pub fn flush_throttled(&mut self, events: &broadcast::Sender<Event>) {
        let dirty: Vec<usize> = self.dirty_emit.drain().map(|(_, idx)| idx).collect();
        for idx in dirty {
            if let Some(item) = self.items.get(idx) {
                emit_item(events, self.orch_id, item);
            }
        }
    }

    fn push_item(&mut self, kind: ItemKind) -> usize {
        self.next_seq += 1;
        let seq = self.next_seq;
        let item_id = format!("item-{seq}");
        let idx = self.items.len();
        self.items.push(SessionItem { item_id, seq, kind });
        idx
    }

    fn append_chunk(&mut self, events: &broadcast::Sender<Event>, is_agent: bool, chunk: String) {
        let last_matches = self.turn_indices.last().is_some_and(|&idx| {
            matches!(
                (&self.items[idx].kind, is_agent),
                (ItemKind::Agent { .. }, true) | (ItemKind::Thought { .. }, false)
            )
        });
        let idx = if last_matches {
            let idx = self.turn_indices[self.turn_indices.len() - 1];
            match &mut self.items[idx].kind {
                ItemKind::Agent { text } | ItemKind::Thought { text } => text.push_str(&chunk),
                _ => {}
            }
            idx
        } else {
            let kind = if is_agent {
                ItemKind::Agent { text: chunk }
            } else {
                ItemKind::Thought { text: chunk }
            };
            let idx = self.push_item(kind);
            self.turn_indices.push(idx);
            idx
        };
        self.emit_throttled(events, idx);
    }

    fn emit_throttled(&mut self, events: &broadcast::Sender<Event>, idx: usize) {
        let item = &self.items[idx];
        let now = Instant::now();
        let should_emit = self
            .last_emit
            .get(&item.item_id)
            .is_none_or(|prev| now.duration_since(*prev) >= CHUNK_THROTTLE);
        if should_emit {
            self.last_emit.insert(item.item_id.clone(), now);
            self.dirty_emit.remove(&item.item_id);
            emit_item(events, self.orch_id, item);
        } else {
            self.dirty_emit.insert(item.item_id.clone(), idx);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn apply_tool_call(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        tool_id: String,
        title: String,
        tool_kind: String,
        status: ToolStatus,
        detail: Option<String>,
    ) {
        let idx = self.push_item(ItemKind::Tool {
            tool_id,
            title,
            tool_kind,
            status,
            detail,
        });
        self.turn_indices.push(idx);
        let item = &self.items[idx];
        if item.kind.is_final_for_persist() {
            let _ = persist_item(store, self.orch_id, item);
        }
        emit_item(events, self.orch_id, item);
    }

    fn apply_tool_update(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        target_id: &str,
        new_status: Option<ToolStatus>,
        new_detail: Option<String>,
        new_title: Option<String>,
    ) {
        let found = self.items.iter().rposition(
            |it| matches!(&it.kind, ItemKind::Tool { tool_id, .. } if tool_id == target_id),
        );
        let Some(idx) = found else {
            return;
        };
        if let ItemKind::Tool {
            title,
            status,
            detail,
            ..
        } = &mut self.items[idx].kind
        {
            if let Some(s) = new_status {
                *status = s;
            }
            if let Some(t) = new_title {
                *title = t;
            }
            if let Some(d) = new_detail {
                *detail = Some(d);
            }
        }
        let item = &self.items[idx];
        if item.kind.is_final_for_persist() {
            let _ = persist_item(store, self.orch_id, item);
        }
        emit_item(events, self.orch_id, item);
    }

    fn apply_plan(
        &mut self,
        events: &broadcast::Sender<Event>,
        new_entries: Vec<super::item::PlanEntry>,
    ) {
        let existing = self
            .turn_indices
            .iter()
            .copied()
            .rev()
            .find(|&idx| matches!(self.items[idx].kind, ItemKind::Plan { .. }));
        let idx = if let Some(idx) = existing {
            if let ItemKind::Plan { entries } = &mut self.items[idx].kind {
                *entries = new_entries;
            }
            idx
        } else {
            let idx = self.push_item(ItemKind::Plan {
                entries: new_entries,
            });
            self.turn_indices.push(idx);
            idx
        };
        emit_item(events, self.orch_id, &self.items[idx]);
    }

    fn flush_turn(&mut self, store: &Store, events: &broadcast::Sender<Event>) {
        self.flush_throttled(events);
        for idx in self.turn_indices.drain(..) {
            if let Some(item) = self.items.get(idx) {
                let _ = persist_item(store, self.orch_id, item);
            }
        }
    }
}

pub(crate) fn persist_item(
    store: &Store,
    orch_id: i64,
    item: &SessionItem,
) -> Result<(), CoreError> {
    let val = serde_json::to_value(item).map_err(|e| CoreError::Store(e.to_string()))?;
    store.upsert_chat_item(
        orch_id,
        &item.item_id,
        item.seq,
        item.kind.kind_name(),
        &val,
    )
}

pub(crate) fn emit_item(events: &broadcast::Sender<Event>, orch_id: i64, item: &SessionItem) {
    let _ = events.send(Event::new(
        topics::SESSION_ITEM,
        json!({ "orchestrator_id": orch_id, "item": item }),
    ));
}

pub(crate) fn emit_state(events: &broadcast::Sender<Event>, orch_id: i64, state: SessionState) {
    let _ = events.send(Event::new(
        topics::SESSION_STATE,
        json!({ "orchestrator_id": orch_id, "state": state }),
    ));
}
