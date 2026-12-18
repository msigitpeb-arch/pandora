use serde_json::json;

use super::context::speaker_label;
use super::history::read_setting_str;
use crate::store::Store;
use crate::CoreError;

fn note_key(orch_id: i64) -> String {
    format!("orch.{orch_id}.model_changed_from")
}

/// Saves the chat's model and remembers the model the earlier replies came from,
/// so the next prompt can tell the new model those replies were not its own.
pub(super) fn record_model_change(
    store: &Store,
    orch_id: i64,
    model: &str,
    live_model: Option<String>,
) -> Result<(), CoreError> {
    let model_key = format!("orch.{orch_id}.model");
    let previous = live_model.or_else(|| read_setting_str(store, &model_key));
    store.set_setting(&model_key, &json!(model))?;
    let Some(previous) = previous.filter(|p| p != model) else {
        return Ok(());
    };
    match read_setting_str(store, &note_key(orch_id)) {
        Some(original) if original == model => store.delete_setting(&note_key(orch_id))?,
        Some(_) => {}
        None => store.set_setting(&note_key(orch_id), &json!(previous))?,
    }
    Ok(())
}

pub(super) fn model_change_note(store: &Store, agent: &str, orch_id: i64) -> Option<String> {
    let from = read_setting_str(store, &note_key(orch_id))?;
    let to = read_setting_str(store, &format!("orch.{orch_id}.model"));
    let me = speaker_label(agent, to.as_deref());
    Some(format!(
        "[Pandora: the user switched this chat's model. Replies before this message were \
         written by model {from}. You are now {me}. Don't correct, disown, or apologize for \
         those replies; if asked which model you are, answer only for yourself.]"
    ))
}

pub(super) fn clear_model_change(store: &Store, orch_id: i64) {
    let _ = store.delete_setting(&note_key(orch_id));
}
