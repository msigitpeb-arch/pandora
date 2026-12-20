use pandora_proto::Event;
use tokio::sync::broadcast;

use super::item::PermissionOption;
use super::manager::{reply_session_permission, OrchestratorSession};
use crate::orch::chat_dispatch::is_subagent_auto_allow;
use crate::store::Store;

pub(super) fn pick_auto_allow_option(options: &[PermissionOption]) -> Option<&str> {
    options
        .iter()
        .find(|o| o.kind == "allow_once")
        .or_else(|| options.iter().find(|o| o.kind.starts_with("allow_")))
        .map(|o| o.id.as_str())
}

fn is_child_orchestrator(store: &Store, orch_id: i64) -> bool {
    matches!(
        store.get_orchestrator(orch_id),
        Ok(Some(orch)) if orch.parent_id.is_some()
    )
}

pub(super) async fn try_auto_allow(
    store: &Store,
    events: &broadcast::Sender<Event>,
    session: &OrchestratorSession,
    request_id: &str,
    options: &[PermissionOption],
) -> bool {
    if !is_subagent_auto_allow(store) || !is_child_orchestrator(store, session.orch_id) {
        return false;
    }
    let Some(option_id) = pick_auto_allow_option(options) else {
        return false;
    };
    match reply_session_permission(store, events, session, request_id, Some(option_id)).await {
        Ok(()) => {
            tracing::info!(
                orchestrator_id = session.orch_id,
                request_id = %request_id,
                option_id = %option_id,
                "auto-allowed sub-agent permission request"
            );
            true
        }
        Err(err) => {
            tracing::warn!(
                orchestrator_id = session.orch_id,
                request_id = %request_id,
                error = %err,
                "auto-allow permission reply failed"
            );
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::pick_auto_allow_option;
    use crate::session::item::PermissionOption;

    fn opt(id: &str, kind: &str) -> PermissionOption {
        PermissionOption {
            id: id.into(),
            name: id.into(),
            kind: kind.into(),
        }
    }

    #[test]
    fn prefers_allow_once_over_other_allow_kinds() {
        let options = vec![
            opt("always", "allow_always"),
            opt("once", "allow_once"),
            opt("deny", "reject_once"),
        ];
        assert_eq!(pick_auto_allow_option(&options), Some("once"));
    }

    #[test]
    fn falls_back_to_first_allow_prefix_when_no_allow_once() {
        let options = vec![
            opt("deny", "reject_once"),
            opt("always", "allow_always"),
            opt("session", "allow_session"),
        ];
        assert_eq!(pick_auto_allow_option(&options), Some("always"));
    }

    #[test]
    fn returns_none_when_no_allow_option_exists() {
        let options = vec![opt("deny", "reject_once"), opt("never", "reject_always")];
        assert_eq!(pick_auto_allow_option(&options), None);
        assert_eq!(pick_auto_allow_option(&[]), None);
    }
}
