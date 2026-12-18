use pandora_proto::Event;
use serde_json::json;

use super::adapter::SessionCapabilities;
use super::history::read_setting_str;
use super::item::SessionState;
use super::lifecycle::stop_session_handles;
use super::manager::{ensure_model_available, SessionManager};
use super::model_note::clear_model_change;
use super::models_cache::read_models_cache;
use crate::agents::spec::Protocol;
use crate::events::topics;
use crate::CoreError;

impl SessionManager {
    pub async fn switch_agent(
        &self,
        orch_id: i64,
        agent: &str,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<(), CoreError> {
        let orch = self.require_chat_orch(orch_id)?;
        self.validate_switch_target(agent)?;
        let session = self.get_or_create_session(&orch).await?;
        self.ensure_not_busy(&session).await?;
        if orch.agent == agent {
            return self.set_model(orch_id, model, effort).await;
        }
        if let Some(m) = model {
            if let Some(cache) = read_models_cache(&self.store, agent) {
                ensure_model_available(&cache.models, m)?;
            }
        }
        let from_model = session
            .caps
            .lock()
            .await
            .current_model
            .clone()
            .or_else(|| read_setting_str(&self.store, &format!("orch.{orch_id}.model")));
        stop_session_handles(&session).await;
        *session.caps.lock().await = SessionCapabilities::default();
        self.set_state(&session, SessionState::Idle).await;
        self.persist_switch(orch_id, agent, model, effort)?;
        session.buffer.lock().await.push_agent_switch(
            &self.store,
            &self.events,
            (orch.agent, from_model),
            (agent.to_owned(), model.map(str::to_owned)),
        )?;
        self.emit_orch_changed(orch_id);
        Ok(())
    }

    fn validate_switch_target(&self, agent: &str) -> Result<(), CoreError> {
        let spec = self
            .registry
            .get(agent)
            .ok_or_else(|| CoreError::Invalid(format!("unknown agent: {agent}")))?;
        #[cfg(not(test))]
        if crate::agents::resolve_binary(spec).is_none() {
            return Err(CoreError::Invalid(format!(
                "agent '{}' tidak terpasang",
                spec.id
            )));
        }
        let structured = spec.structured.as_ref().ok_or_else(|| {
            CoreError::Invalid(format!("agent '{}' does not support chat mode", spec.id))
        })?;
        if structured.protocol == Protocol::ClaudeStream {
            let ack = self
                .store
                .get_setting(&format!("agent.structured_ack.{agent}"))?;
            if ack != Some(serde_json::Value::Bool(true)) {
                return Err(CoreError::Invalid(
                    "Chat terstruktur Claude belum diaktifkan di halaman Agent".into(),
                ));
            }
        }
        Ok(())
    }

    fn persist_switch(
        &self,
        orch_id: i64,
        agent: &str,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<(), CoreError> {
        self.store.set_orchestrator_agent(orch_id, agent)?;
        self.store
            .set_orchestrator_agent_session_id(orch_id, None)?;
        self.store
            .delete_setting(&format!("orch.{orch_id}.model"))?;
        self.store
            .delete_setting(&format!("orch.{orch_id}.effort"))?;
        if let Some(m) = model {
            self.store
                .set_setting(&format!("orch.{orch_id}.model"), &json!(m))?;
        }
        if let Some(e) = effort {
            self.store
                .set_setting(&format!("orch.{orch_id}.effort"), &json!(e))?;
        }
        self.store
            .set_setting(&format!("orch.{orch_id}.pending_context"), &json!("1"))?;
        clear_model_change(&self.store, orch_id);
        Ok(())
    }

    fn emit_orch_changed(&self, orch_id: i64) {
        if let Ok(Some(orch)) = self.store.get_orchestrator(orch_id) {
            let _ = self.events.send(Event::new(
                topics::ORCH_CHANGED,
                json!({ "orchestrator": orch }),
            ));
        }
    }
}
