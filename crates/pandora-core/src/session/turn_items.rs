use std::time::{Duration, Instant};

use pandora_proto::Event;
use tokio::sync::broadcast;

use super::item::{emit_item, persist_item, ItemKind, PlanEntry, ToolStatus};
use super::paths::relativize_tool_title;
use super::turn::TurnBuffer;
use crate::store::Store;

const CHUNK_THROTTLE: Duration = Duration::from_millis(50);

impl TurnBuffer {
    pub fn flush_throttled(&mut self, events: &broadcast::Sender<Event>) {
        let dirty: Vec<usize> = self.dirty_emit.drain().map(|(_, idx)| idx).collect();
        for idx in dirty {
            if let Some(item) = self.items.get(idx) {
                emit_item(events, self.orch_id, item);
            }
        }
    }

    pub(super) fn upsert_keyed_agent(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        key: String,
        chunk: String,
        is_final: bool,
    ) {
        let idx = self.find_or_insert_keyed_agent(key, chunk, is_final);
        if !is_final {
            return self.emit_throttled(events, idx);
        }
        let item = &self.items[idx];
        self.dirty_emit.remove(&item.item_id);
        let _ = persist_item(store, self.orch_id, item);
        emit_item(events, self.orch_id, item);
    }

    fn find_or_insert_keyed_agent(&mut self, key: String, chunk: String, is_final: bool) -> usize {
        if let Some(idx) = self.keyed_items.get(&key).copied() {
            if let ItemKind::Agent { text } = &mut self.items[idx].kind {
                if is_final {
                    *text = chunk;
                } else {
                    text.push_str(&chunk);
                }
            }
            return idx;
        }
        if is_final {
            if let Some(idx) = self.unkeyed_agent_idx.take() {
                if self.turn_indices.last().copied() == Some(idx) {
                    if let ItemKind::Agent { text } = &mut self.items[idx].kind {
                        *text = chunk;
                    }
                    self.keyed_items.insert(key, idx);
                    return idx;
                }
            }
        }
        self.unkeyed_agent_idx = None;
        let idx = self.push_item(ItemKind::Agent { text: chunk });
        self.turn_indices.push(idx);
        self.keyed_items.insert(key, idx);
        idx
    }

    pub(super) fn append_chunk(
        &mut self,
        events: &broadcast::Sender<Event>,
        is_agent: bool,
        chunk: String,
    ) {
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
            self.unkeyed_agent_idx = if is_agent { Some(idx) } else { None };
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
    pub(super) fn apply_tool_call(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        tool_id: String,
        title: String,
        tool_kind: String,
        status: ToolStatus,
        detail: Option<String>,
    ) {
        let title = self.relativize_title(title);
        let idx = self.push_item(ItemKind::Tool {
            tool_id,
            title,
            tool_kind,
            status,
            detail,
        });
        self.turn_indices.push(idx);
        self.unkeyed_agent_idx = None;
        let item = &self.items[idx];
        if item.kind.is_final_for_persist() {
            let _ = persist_item(store, self.orch_id, item);
        }
        emit_item(events, self.orch_id, item);
    }

    pub(super) fn apply_tool_update(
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
        let new_title = new_title.map(|t| self.relativize_title(t));
        mutate_tool_item(&mut self.items[idx].kind, new_status, new_detail, new_title);
        let item = &self.items[idx];
        if item.kind.is_final_for_persist() {
            let _ = persist_item(store, self.orch_id, item);
        }
        emit_item(events, self.orch_id, item);
    }

    fn relativize_title(&self, title: String) -> String {
        match &self.worktree_path {
            Some(wt) => relativize_tool_title(&title, wt),
            None => title,
        }
    }

    pub(super) fn apply_plan(
        &mut self,
        events: &broadcast::Sender<Event>,
        new_entries: Vec<PlanEntry>,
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
            self.unkeyed_agent_idx = None;
            idx
        };
        emit_item(events, self.orch_id, &self.items[idx]);
    }

    pub(super) fn flush_turn(&mut self, store: &Store, events: &broadcast::Sender<Event>) {
        self.flush_throttled(events);
        self.unkeyed_agent_idx = None;
        for idx in self.turn_indices.drain(..) {
            if let Some(item) = self.items.get(idx) {
                let _ = persist_item(store, self.orch_id, item);
            }
        }
    }
}

fn mutate_tool_item(
    kind: &mut ItemKind,
    new_status: Option<ToolStatus>,
    new_detail: Option<String>,
    new_title: Option<String>,
) {
    if let ItemKind::Tool {
        title,
        status,
        detail,
        ..
    } = kind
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
}
