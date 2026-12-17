use serde_json::{json, Value};

use super::context::{build_context_prompt, clear_pending_context, has_pending_context};
use super::model_note::{clear_model_change, model_change_note};
use crate::orch::chat_dispatch::{is_orchestration_enabled, max_workers_limit};
use crate::store::orchestrator::Orchestrator;
use crate::store::Store;
use crate::CoreError;

fn brief_sent_key(orch_id: i64) -> String {
    format!("orch.{orch_id}.brief_sent")
}

fn is_brief_sent(store: &Store, orch_id: i64) -> bool {
    match store.get_setting(&brief_sent_key(orch_id)) {
        Ok(Some(Value::String(s))) => s == "1" || s == "true",
        Ok(Some(Value::Bool(b))) => b,
        _ => false,
    }
}

fn should_send_brief(store: &Store, orch: &Orchestrator) -> bool {
    orch.parent_id.is_none()
        && orch.is_orchestrator
        && is_orchestration_enabled(store)
        && !is_brief_sent(store, orch.id)
}

pub fn build_brief_block(max_workers: usize) -> String {
    format!(
        "[Workspace Orchestrator Context]\n\
         You are the workspace orchestrator. Coordinate work by delegating tasks to sub-agents instead of doing all implementation yourself.\n\
         Available CLI commands (the `pandora` CLI is already on your PATH):\n\
         - pandora task create \"<title>\" --spec \"<spec>\"\n\
         - pandora task dispatch <id> --agent <claude|agy|codex|opencode|gemini> --open-in chat\n\
         - pandora task list\n\
         - pandora inbox check\n\
         Constraints:\n\
         - At most {max_workers} sub-agents can run concurrently.\n\
         - Sub-agent reports (completions, questions, escalations) arrive automatically as messages in this chat.\n\
         - Sub-agents inherit their permission mode from Settings > Agents.\n\
         [End Workspace Orchestrator Context]"
    )
}

pub fn prepare_prompt(store: &Store, orch: &Orchestrator, text: &str) -> Result<String, CoreError> {
    let base = if has_pending_context(store, orch.id) {
        build_context_prompt(store, orch.id, &orch.agent, text)?
    } else if let Some(note) = model_change_note(store, &orch.agent, orch.id) {
        format!("{note}\n\n{text}")
    } else {
        text.to_owned()
    };
    if !should_send_brief(store, orch) {
        return Ok(base);
    }
    let brief = build_brief_block(max_workers_limit(store));
    Ok(format!("{brief}\n\n{base}"))
}

pub fn mark_prompt_sent(store: &Store, orch: &Orchestrator) {
    if has_pending_context(store, orch.id) {
        clear_pending_context(store, orch.id);
    }
    clear_model_change(store, orch.id);
    if should_send_brief(store, orch) {
        let _ = store.set_setting(&brief_sent_key(orch.id), &json!("1"));
    }
}
