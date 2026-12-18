use std::future::{poll_fn, Future};
use std::pin::Pin;
use std::task::Poll;

use pandora_proto::{ErrorBody, ErrorCode, Request, Response};
use serde::Deserialize;
use serde_json::json;

use super::sync::{eligible_agent_ids, sync_one};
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

    let futs: Vec<_> = specs
        .into_iter()
        .map(|spec| sync_one(store, spec, true))
        .collect();
    let agents = join_all_ordered(futs).await;

    match serde_json::to_value(json!({ "agents": agents })) {
        Ok(val) => Response::ok(req.id, val),
        Err(err) => Response::err(req.id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

async fn join_all_ordered<F: Future>(futs: Vec<F>) -> Vec<F::Output> {
    let mut slots: Vec<Option<F::Output>> = (0..futs.len()).map(|_| None).collect();
    let mut pinned: Vec<Pin<Box<F>>> = futs.into_iter().map(Box::pin).collect();
    poll_fn(|cx| {
        let mut pending = false;
        for (i, fut) in pinned.iter_mut().enumerate() {
            if slots[i].is_some() {
                continue;
            }
            match fut.as_mut().poll(cx) {
                Poll::Ready(val) => slots[i] = Some(val),
                Poll::Pending => pending = true,
            }
        }
        if pending {
            Poll::Pending
        } else {
            Poll::Ready(())
        }
    })
    .await;
    slots.into_iter().flatten().collect()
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

    #[tokio::test]
    async fn join_all_ordered_runs_in_parallel_and_preserves_order() {
        use std::time::{Duration, Instant};

        let start = Instant::now();
        let out = join_all_ordered(vec![
            Box::pin(async {
                tokio::time::sleep(Duration::from_millis(80)).await;
                "first"
            }) as Pin<Box<dyn Future<Output = &'static str> + Send>>,
            Box::pin(async {
                tokio::time::sleep(Duration::from_millis(80)).await;
                "second"
            }),
        ])
        .await;
        assert_eq!(out, vec!["first", "second"]);
        assert!(start.elapsed() < Duration::from_millis(150));
    }

    #[tokio::test]
    async fn refresh_models_all_eligible_preserves_spec_order() {
        let reg = Registry::builtin().unwrap();
        let store = Store::open_in_memory().unwrap();
        let expected_ids = eligible_agent_ids(&reg, &store);
        let req = Request::new(2, "agent.refresh_models", json!({}));
        let resp = handle_refresh(&reg, &store, &req).await;
        assert!(resp.error.is_none(), "unexpected error: {:?}", resp.error);
        let result = resp.result.unwrap();
        let ids: Vec<String> = result["agents"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a["id"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(ids, expected_ids);
    }
}
