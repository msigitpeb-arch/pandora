use super::history::{load_items_from_db, read_setting_str};
use super::item::{ItemKind, SessionItem};
use crate::store::Store;
use crate::CoreError;

pub(crate) const MAX_CONTEXT_CHARS: usize = 12_000;

pub(super) fn has_pending_context(store: &Store, orch_id: i64) -> bool {
    read_setting_str(store, &format!("orch.{orch_id}.pending_context")).as_deref() == Some("1")
}

pub(super) fn clear_pending_context(store: &Store, orch_id: i64) {
    let _ = store.delete_setting(&format!("orch.{orch_id}.pending_context"));
}

pub(super) fn build_context_prompt(
    store: &Store,
    orch_id: i64,
    active_agent: &str,
    new_text: &str,
) -> Result<String, CoreError> {
    let (items, _) = load_items_from_db(store, orch_id)?;
    let lines = format_history_lines(&items, active_agent);
    let selected = select_recent_lines(&lines, MAX_CONTEXT_CHARS);
    if selected.is_empty() {
        return Ok(new_text.to_owned());
    }
    Ok(format!(
        "Lanjutan percakapan dengan agent sebelumnya. Riwayat sebelumnya:\n{}\n\nPesan baru:\n{new_text}",
        selected.join("\n")
    ))
}

fn format_history_lines(items: &[SessionItem], fallback_agent: &str) -> Vec<String> {
    let mut current_agent = items
        .iter()
        .find_map(|it| match &it.kind {
            ItemKind::AgentSwitch { from, .. } => Some(from.as_str()),
            _ => None,
        })
        .unwrap_or(fallback_agent);
    let mut lines = Vec::new();
    for item in items {
        match &item.kind {
            ItemKind::User { text } => lines.push(format!("User: {text}")),
            ItemKind::Agent { text } => lines.push(format!("Agent ({current_agent}): {text}")),
            ItemKind::AgentSwitch { to, .. } => current_agent = to.as_str(),
            _ => {}
        }
    }
    lines
}

fn select_recent_lines(lines: &[String], max_chars: usize) -> Vec<String> {
    let mut picked = Vec::new();
    let mut total = 0usize;
    for line in lines.iter().rev() {
        let len = line.chars().count();
        let sep = usize::from(!picked.is_empty());
        if total + sep + len > max_chars {
            if picked.is_empty() {
                picked.push(tail_chars(line, max_chars));
            }
            break;
        }
        total += sep + len;
        picked.push(line.clone());
    }
    picked.reverse();
    picked
}

fn tail_chars(s: &str, max_chars: usize) -> String {
    let count = s.chars().count();
    if count <= max_chars {
        return s.to_owned();
    }
    s.chars().skip(count - max_chars).collect()
}
