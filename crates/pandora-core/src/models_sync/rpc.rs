use pandora_proto::{ErrorBody, ErrorCode, Request, Response};
use serde::Deserialize;
use serde_json::json;

use super::sync::{eligible_agent_ids, sync_one, AgentSyncStatus};
use crate::agents::Registry;
use crate::store::Store;

#[derive(Default, Deserialize)]
struct RefreshParams {
    agent_id: Option<String>,
}

pub async fn handle_refresh(registry: &Registry, store: &Store, req: &Request) -> Response {
    let params = match parse_refresh_params(req) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    let specs = match resolve_target_specs(registry, store, params.agent_id.as_deref(), req.id) {
        Ok(s) => s,
        Err(resp) => return resp,
    };

    let mut handles = Vec::with_capacity(specs.len());
    for spec in specs {
        let store_ref = store;
        handles.push(sync_one(store_ref, spec, true));
    }

    let mut agents: Vec<AgentSyncStatus> = Vec::with_capacity(handles.len());
    for fut in handles {
        agents.push(fut.await);
    }

    match serde_json::to_value(json!({ "agents": agents })) {
        Ok(val) => Response::ok(req.id, val),
        Err(err) => Response::err(req.id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

fn parse_refresh_params(req: &Request) -> Result<RefreshParams, Response> {
    if req.params.is_null() {
        return Ok(RefreshParams::default());
    }
    serde_json::from_value(req.params.clone()).map_err(|err| {
        Response::err(
            req.id,
            ErrorBody::new(ErrorCode::InvalidMessage, format!("invalid params: {err}")),
        )
    })
}

fn resolve_target_specs(
    registry: &Registry,
    store: &Store,
    agent_id: Option<&str>,
    req_id: u64,
) -> Result<Vec<crate::agents::AgentSpec>, Response> {
    if let Some(id) = agent_id {
        let spec = registry.get(id).cloned().ok_or_else(|| {
            Response::err(
                req_id,
                ErrorBody::new(ErrorCode::InvalidMessage, format!("unknown agent: {id}")),
            )
        })?;
        return Ok(vec![spec]);
    }
    let ids = eligible_agent_ids(registry, store);
    Ok(ids
        .into_iter()
        .filter_map(|id| registry.get(&id).cloned())
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn refresh_models_unknown_agent_returns_invalid() {
        let reg = Registry::builtin().unwrap();
        let store = Store::open_in_memory().unwrap();
        let req = Request::new(
            1,
            "agent.refresh_models",
            json!({ "agent_id": "nonexistent" }),
        );
        let resp = handle_refresh(&reg, &store, &req).await;
        assert!(resp.result.is_none());
        let err = resp.error.unwrap();
        assert_eq!(err.code, ErrorCode::InvalidMessage);
        assert!(err.message.contains("unknown agent"));
    }
}
