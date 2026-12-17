use super::acp::AcpAdapter;
use super::adapter::SessionCapabilities;
use super::history::read_setting_str;
use crate::store::Store;
use crate::CoreError;

pub(super) async fn apply_saved_acp_options(
    store: &Store,
    orch_id: i64,
    acp: &AcpAdapter,
    caps: &mut SessionCapabilities,
) -> Result<(), CoreError> {
    let model = resolve_saved_model(store, orch_id, caps);
    let effort = resolve_saved_effort(store, orch_id, caps);
    if model.is_some() || effort.is_some() {
        *caps = acp.set_model(model.as_deref(), effort.as_deref()).await?;
    }
    Ok(())
}

fn resolve_saved_model(store: &Store, orch_id: i64, caps: &SessionCapabilities) -> Option<String> {
    let key = format!("orch.{orch_id}.model");
    let saved = read_setting_str(store, &key).filter(|s| !s.is_empty())?;
    if caps.supports_dynamic_model
        && caps
            .models
            .iter()
            .any(|m| m.id == saved && m.unavailable.is_none())
    {
        return Some(saved);
    }
    tracing::warn!(
        orchestrator_id = orch_id,
        model = %saved,
        "saved ACP model not in agent options; removing setting"
    );
    let _ = store.delete_setting(&key);
    None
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
