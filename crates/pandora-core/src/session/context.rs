use super::history::{load_items_from_db, read_setting_str};
use super::item::{ItemKind, SessionItem};
use crate::store::Store;
use crate::CoreError;

pub(crate) const MAX_CONTEXT_CHARS: usize = 12_000;
pub(crate) const MAX_MESSAGE_CHARS: usize = 8_000;
const TRUNCATE_MARKER: &str = "[…dipotong]";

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
    let entries = format_history_lines(&items, active_agent);
    let selected = select_context_lines(&entries, MAX_CONTEXT_CHARS);
    if selected.is_empty() {
        return Ok(new_text.to_owned());
    }
    let me = speaker_label(active_agent, active_model(store, orch_id).as_deref());
    Ok(format!(
        "[Pandora: conversation so far]\n\
         Pandora keeps this chat's history when the user switches agents or models. \
         Each earlier reply is labeled with the agent and model that wrote it.\n\
         You are now {me}. Replies from other agents or models were not written by you: \
         use them as context, but don't correct, disown, or apologize for them. \
         If the user asks which agent or model you are, answer only for yourself.\n\n\
         {}\n[End of conversation so far]\n\nNew message from the user:\n{new_text}",
        selected.join("\n")
    ))
}

pub(super) fn active_model(store: &Store, orch_id: i64) -> Option<String> {
    read_setting_str(store, &format!("orch.{orch_id}.model"))
}

pub(super) fn speaker_label(agent: &str, model: Option<&str>) -> String {
    let name = match agent {
        "agy" => "Antigravity",
        "opencode" => "OpenCode",
        "claude" => "Claude",
        "codex" => "Codex",
        "gemini" => "Gemini CLI",
        other => other,
    };
    match model.filter(|m| !m.is_empty()) {
        Some(m) => format!("{name} (model {m})"),
        None => name.to_owned(),
    }
}

fn first_speaker<'a>(items: &'a [SessionItem], fallback: &'a str) -> (&'a str, Option<&'a str>) {
    items
        .iter()
        .find_map(|it| match &it.kind {
            ItemKind::AgentSwitch {
                from, from_model, ..
            } => Some((from.as_str(), from_model.as_deref())),
            _ => None,
        })
        .unwrap_or((fallback, None))
}

fn format_history_lines(items: &[SessionItem], fallback_agent: &str) -> Vec<(bool, String)> {
    let (mut agent, mut model) = first_speaker(items, fallback_agent);
    let mut lines = Vec::new();
    for item in items {
        match &item.kind {
            ItemKind::User { text, .. } => {
                let body = truncate_message(text, MAX_MESSAGE_CHARS);
                lines.push((true, format!("User: {body}")));
            }
            ItemKind::Agent { text } => {
                let body = truncate_message(text, MAX_MESSAGE_CHARS);
                lines.push((false, format!("{}: {body}", speaker_label(agent, model))));
            }
            ItemKind::AgentSwitch { to, to_model, .. } => {
                agent = to.as_str();
                model = to_model.as_deref();
            }
            _ => {}
        }
    }
    lines
}

fn mark_mandatory_entries(entries: &[(bool, String)]) -> Vec<bool> {
    let mut included = vec![false; entries.len()];
    if let Some(first_user) = entries.iter().position(|(is_user, _)| *is_user) {
        included[first_user] = true;
    }
    if let Some(last_user) = entries.iter().rposition(|(is_user, _)| *is_user) {
        for flag in &mut included[last_user..] {
            *flag = true;
        }
    } else if let Some(last) = included.last_mut() {
        *last = true;
    }
    included
}

fn fill_remaining_entries(entries: &[(bool, String)], included: &mut [bool], max_chars: usize) {
    let mut total: usize = entries
        .iter()
        .enumerate()
        .filter(|(i, _)| included[*i])
        .map(|(_, (_, line))| line.chars().count())
        .sum();
    let mandatory_count = included.iter().filter(|f| **f).count();
    total += mandatory_count.saturating_sub(1);
    if total > max_chars {
        return;
    }
    for i in (0..entries.len()).rev() {
        if included[i] {
            continue;
        }
        let len = entries[i].1.chars().count();
        if total + 1 + len <= max_chars {
            included[i] = true;
            total += 1 + len;
        }
    }
}

fn select_context_lines(entries: &[(bool, String)], max_chars: usize) -> Vec<String> {
    if entries.is_empty() || max_chars == 0 {
        return Vec::new();
    }
    let mut included = mark_mandatory_entries(entries);
    fill_remaining_entries(entries, &mut included, max_chars);
    let mut out: Vec<String> = entries
        .iter()
        .enumerate()
        .filter(|(i, _)| included[*i])
        .map(|(_, (_, line))| line.clone())
        .collect();
    fit_within_budget(&mut out, max_chars);
    out
}

fn fit_within_budget(lines: &mut [String], max_chars: usize) {
    let sep = lines.len().saturating_sub(1);
    let total: usize = lines.iter().map(|s| s.chars().count()).sum::<usize>() + sep;
    if total <= max_chars || lines.is_empty() {
        return;
    }
    let avail = max_chars.saturating_sub(sep);
    let per_line = (avail / lines.len()).max(1);
    for line in lines.iter_mut() {
        if line.chars().count() > per_line {
            *line = truncate_message(line, per_line);
        }
    }
}

fn truncate_message(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_owned();
    }
    let marker_len = TRUNCATE_MARKER.chars().count();
    if max_chars <= marker_len {
        return TRUNCATE_MARKER.chars().take(max_chars).collect();
    }
    let keep = max_chars - marker_len;
    let mut out: String = s.chars().take(keep).collect();
    out.push_str(TRUNCATE_MARKER);
    out
}
