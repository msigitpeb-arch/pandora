use serde::Serialize;

use super::adapter::ModelOption;
use super::item::{SessionItem, SessionState};
use super::manager::SessionManager;
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, Serialize)]
pub struct SessionHistory {
    pub items: Vec<SessionItem>,
    pub state: SessionState,
    pub models: Vec<ModelOption>,
    pub current_model: Option<String>,
    pub effort_values: Vec<ModelOption>,
    pub current_effort: Option<String>,
}

pub(super) async fn load_session_history(
    mgr: &SessionManager,
    orch_id: i64,
) -> Result<SessionHistory, CoreError> {
    let orch = mgr
        .store
        .get_orchestrator(orch_id)?
        .ok_or_else(|| CoreError::Invalid(format!("no such orchestrator: {orch_id}")))?;
    let (spec_models, spec_efforts) = spec_defaults(mgr, &orch.agent);
    let saved_model = read_setting_str(&mgr.store, &format!("orch.{orch_id}.model"));
    let saved_effort = read_setting_str(&mgr.store, &format!("orch.{orch_id}.effort"));
    if let Some(session) = mgr.sessions.lock().await.get(&orch_id).cloned() {
        let items = session.buffer.lock().await.items();
        let state = *session.state.lock().await;
        let caps = session.caps.lock().await.clone();
        return Ok(SessionHistory {
            items,
            state,
            models: if caps.models.is_empty() {
                spec_models
            } else {
                caps.models
            },
            current_model: caps.current_model.or(saved_model),
            effort_values: if caps.effort_values.is_empty() {
                spec_efforts
            } else {
                caps.effort_values
            },
            current_effort: caps.current_effort.or(saved_effort),
        });
    }
    let (items, _) = load_items_from_db(&mgr.store, orch_id)?;
    Ok(SessionHistory {
        items,
        state: SessionState::Idle,
        models: spec_models,
        current_model: saved_model,
        effort_values: spec_efforts,
        current_effort: saved_effort,
    })
}

fn spec_defaults(mgr: &SessionManager, agent: &str) -> (Vec<ModelOption>, Vec<ModelOption>) {
    let spec = mgr.registry.get(agent);
    let efforts = spec
        .and_then(|s| s.effort.as_ref())
        .map(|e| {
            e.values
                .iter()
                .map(|v| ModelOption {
                    id: v.clone(),
                    name: v.clone(),
                })
                .collect()
        })
        .unwrap_or_default();
    let models = spec
        .and_then(|s| s.structured.as_ref())
        .map(|st| {
            st.models
                .iter()
                .map(|m| ModelOption {
                    id: m.id.clone(),
                    name: m.name.clone(),
                })
                .collect()
        })
        .unwrap_or_default();
    (models, efforts)
}

pub(super) fn read_setting_str(store: &Store, key: &str) -> Option<String> {
    match store.get_setting(key) {
        Ok(Some(serde_json::Value::String(s))) => Some(s),
        _ => None,
    }
}

pub(super) fn load_items_from_db(
    store: &Store,
    orch_id: i64,
) -> Result<(Vec<SessionItem>, i64), CoreError> {
    let rows = store.list_chat_items(orch_id)?;
    let max_seq = store.max_chat_item_seq(orch_id)?;
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        if let Ok(item) = serde_json::from_value::<SessionItem>(row.data) {
            items.push(item);
        }
    }
    Ok((items, max_seq))
}
