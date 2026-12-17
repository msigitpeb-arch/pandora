use super::acp::AcpAdapter;
use super::adapter::SessionCapabilities;
use super::history::read_setting_str;
use crate::store::Store;
use crate::CoreError;

pub(super) async fn apply_saved_acp_options(
    store: &Store,
    orch_id: i64,
    agent_name: &str,
    acp: &AcpAdapter,
    caps: &mut SessionCapabilities,
) -> Result<Option<String>, CoreError> {
    let (model, notice) = resolve_saved_model(store, orch_id, agent_name, caps);
    let effort = resolve_saved_effort(store, orch_id, caps);
    if model.is_some() || effort.is_some() {
        *caps = acp.set_model(model.as_deref(), effort.as_deref()).await?;
    }
    Ok(notice)
}

fn current_model_display(caps: &SessionCapabilities) -> String {
    let Some(cur) = caps.current_model.as_deref() else {
        return "default".to_owned();
    };
    caps.models
        .iter()
        .find(|m| m.id == cur)
        .filter(|m| !m.name.is_empty())
        .map(|m| m.name.clone())
        .unwrap_or_else(|| cur.to_owned())
}

fn resolve_saved_model(
    store: &Store,
    orch_id: i64,
    agent_name: &str,
    caps: &SessionCapabilities,
) -> (Option<String>, Option<String>) {
    let key = format!("orch.{orch_id}.model");
    let Some(saved) = read_setting_str(store, &key).filter(|s| !s.is_empty()) else {
        return (None, None);
    };
    if caps.supports_dynamic_model
        && caps
            .models
            .iter()
            .any(|m| m.id == saved && m.unavailable.is_none())
    {
        return (Some(saved), None);
    }
    tracing::warn!(
        orchestrator_id = orch_id,
        model = %saved,
        "saved ACP model not in agent options; removing setting"
    );
    let _ = store.delete_setting(&key);
    let current = current_model_display(caps);
    let notice = format!("{agent_name} didn't accept model {saved}. Using {current} instead.");
    (None, Some(notice))
}

fn resolve_saved_effort(store: &Store, orch_id: i64, caps: &SessionCapabilities) -> Option<String> {
    let key = format!("orch.{orch_id}.effort");
    let saved = read_setting_str(store, &key).filter(|s| !s.is_empty())?;
    if caps.supports_dynamic_effort && caps.effort_values.iter().any(|e| e.id == saved) {
        return Some(saved);
    }
    tracing::warn!(
        orchestrator_id = orch_id,
        effort = %saved,
        "saved ACP effort not in agent options; removing setting"
    );
    let _ = store.delete_setting(&key);
    None
}
