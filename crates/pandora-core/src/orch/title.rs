use pandora_proto::Event;
use serde_json::json;
use tokio::sync::broadcast;

use crate::events::topics;
use crate::store::Store;

const MAX_TITLE_CHARS: usize = 48;

pub fn format_auto_title(raw: &str) -> String {
    let first_line = raw.trim().lines().next().unwrap_or("").trim();
    let collapsed = first_line.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = collapsed.chars();
    let capitalized = match chars.next() {
        Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
        None => return String::new(),
    };
    if capitalized.chars().count() > MAX_TITLE_CHARS {
        let prefix: String = capitalized.chars().take(MAX_TITLE_CHARS).collect();
        format!("{prefix}…")
    } else {
        capitalized
    }
}

pub fn apply_auto_title_if_pending(
    store: &Store,
    events: &broadcast::Sender<Event>,
    orch_id: i64,
    first_message: &str,
) {
    let key = format!("orch.{orch_id}.title_auto");
    let is_auto = matches!(
        store.get_setting(&key),
        Ok(Some(serde_json::Value::String(s))) if s == "1"
    );
    if !is_auto {
        return;
    }
    let title = format_auto_title(first_message);
    if title.is_empty() {
        return;
    }
    if store.set_orchestrator_title(orch_id, &title).is_ok() {
        let _ = store.delete_setting(&key);
        if let Ok(Some(orch)) = store.get_orchestrator(orch_id) {
            let _ = events.send(Event::new(
                topics::ORCH_CHANGED,
                json!({ "orchestrator": orch }),
            ));
        }
    }
}
