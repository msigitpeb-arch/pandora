use std::collections::HashSet;

use pandora_proto::Event;

use super::topics::is_known_topic;
use crate::CoreError;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EventFilter {
    pub topics: HashSet<String>,
    pub orchestrator_id: Option<i64>,
    pub pane_id: Option<u64>,
}

impl EventFilter {
    pub fn new(
        topics: Vec<String>,
        orchestrator_id: Option<i64>,
        pane_id: Option<u64>,
    ) -> Result<Self, CoreError> {
        for topic in &topics {
            if !is_known_topic(topic) {
                return Err(CoreError::Invalid(format!("unknown event topic: {topic}")));
            }
        }
        Ok(Self {
            topics: topics.into_iter().collect(),
            orchestrator_id,
            pane_id,
        })
    }

    pub fn matches(&self, event: &Event) -> bool {
        if !self.topics.is_empty() && !self.topics.contains(&event.topic) {
            return false;
        }
        if let Some(want) = self.orchestrator_id {
            if let Some(got) = event.data.get("orchestrator_id").and_then(|v| v.as_i64()) {
                if got != want {
                    return false;
                }
            }
        }
        if let Some(want) = self.pane_id {
            if let Some(got) = event.data.get("pane_id").and_then(|v| v.as_u64()) {
                if got != want {
                    return false;
                }
            }
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::events::topics;

    #[test]
    fn rejects_unknown_topic() {
        let err = EventFilter::new(vec!["nope".into()], None, None).unwrap_err();
        assert!(matches!(err, CoreError::Invalid(_)));
    }

    #[test]
    fn filters_by_topic_and_ids() {
        let filter = EventFilter::new(
            vec![topics::TASK_CHANGED.into(), topics::ENV_CHANGED.into()],
            Some(5),
            Some(9),
        )
        .unwrap();

        let match_task = Event::new(
            topics::TASK_CHANGED,
            json!({ "task_id": 1, "orchestrator_id": 5, "status": "ready" }),
        );
        let wrong_orch = Event::new(
            topics::TASK_CHANGED,
            json!({ "task_id": 1, "orchestrator_id": 6, "status": "ready" }),
        );
        let wrong_topic = Event::new(
            topics::STATUS_CHANGED,
            json!({ "pane_id": 9, "agent": "fake", "state": "idle" }),
        );
        let env_ev = Event::new(topics::ENV_CHANGED, json!({ "keys": ["PATH"] }));

        assert!(filter.matches(&match_task));
        assert!(!filter.matches(&wrong_orch));
        assert!(!filter.matches(&wrong_topic));
        assert!(filter.matches(&env_ev));
    }

    #[test]
    fn filters_by_pane_id_when_present() {
        let filter = EventFilter::new(vec![], None, Some(12)).unwrap();
        let ev_match = Event::new(topics::STATUS_CHANGED, json!({ "pane_id": 12 }));
        let ev_other = Event::new(topics::STATUS_CHANGED, json!({ "pane_id": 13 }));
        let ev_no_pane = Event::new(
            topics::CORE_STARTED,
            json!({ "at": 1, "after_restart": false }),
        );

        assert!(filter.matches(&ev_match));
        assert!(!filter.matches(&ev_other));
        assert!(filter.matches(&ev_no_pane));
    }
}
