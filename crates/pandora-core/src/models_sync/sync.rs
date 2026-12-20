use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::watch;
use tokio::time::MissedTickBehavior;

use super::login_stamp::login_stamp;
use super::{probe_agy, probe_claude, probe_codex, probe_opencode, ProbeResult, EFFORT_LEVELS};
use crate::agents::{detect, AgentSpec, Registry};
use crate::rpc_agent::read_structured_ack;
use crate::server::Exit;
use crate::session::adapter::ModelOption;
use crate::session::models_cache::{available_model_count, ModelsCache};
use crate::store::Store;

pub const SYNC_TTL_SECS: u64 = 15 * 60;
const LOGIN_CHECK_SECS: u64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelsMeta {
    pub cli_version: Option<String>,
    pub synced_at_unix: u64,
    pub source: String,
    #[serde(default)]
    pub login_stamp: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct AgentSyncStatus {
    pub id: String,
    pub ok: bool,
    pub models_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn sync_interval() -> Duration {
    let secs = std::env::var("PANDORA_MODEL_SYNC_SECS")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(SYNC_TTL_SECS);
    Duration::from_secs(secs)
}

pub fn should_sync(meta: Option<&ModelsMeta>, cli_version: Option<&str>, now_unix: u64) -> bool {
    let Some(meta) = meta else {
        return true;
    };
    if meta.cli_version.as_deref() != cli_version {
        return true;
    }
    now_unix.saturating_sub(meta.synced_at_unix) >= SYNC_TTL_SECS
}

pub fn is_probe_enabled(agent_id: &str, claude_ack: bool) -> bool {
    match agent_id {
        "agy" | "opencode" | "codex" => true,
        "claude" => claude_ack,
        _ => false,
    }
}

pub fn eligible_agent_ids(registry: &Registry, store: &Store) -> Vec<String> {
    let claude_ack = read_structured_ack(store, "claude");
    registry
        .list()
        .into_iter()
        .filter(|spec| is_probe_enabled(&spec.id, claude_ack))
        .map(|spec| spec.id.clone())
        .collect()
}

pub async fn run(
    registry: Arc<Registry>,
    store: Arc<Store>,
    mut shutdown_rx: watch::Receiver<Option<Exit>>,
) {
    if std::env::var("PANDORA_MODEL_SYNC").is_ok_and(|v| v == "off") {
        return;
    }
    let mut ticker = tokio::time::interval(sync_interval());
    ticker.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut login_ticker = tokio::time::interval(Duration::from_secs(LOGIN_CHECK_SECS));
    login_ticker.set_missed_tick_behavior(MissedTickBehavior::Delay);

    loop {
        tokio::select! {
            changed = shutdown_rx.changed() => {
                if changed.is_err() || shutdown_rx.borrow().is_some() {
                    break;
                }
            }
            _ = ticker.tick() => {
                tokio::select! {
                    changed = shutdown_rx.changed() => {
                        if changed.is_err() || shutdown_rx.borrow().is_some() {
                            break;
                        }
                    }
                    _ = sync_all_stale(&registry, &store) => {}
                }
            }
            _ = login_ticker.tick() => sync_login_changed(&registry, &store).await,
        }
    }
}

async fn sync_all_stale(registry: &Registry, store: &Store) {
    for id in eligible_agent_ids(registry, store) {
        let Some(spec) = registry.get(&id).cloned() else {
            continue;
        };
        let _ = sync_one(store, spec, false).await;
    }
}

/// Re-syncs agents whose login files changed (sign-in, sign-out, account switch).
/// The new stamp is recorded first so a failing probe is not retried every minute.
async fn sync_login_changed(registry: &Registry, store: &Store) {
    for id in eligible_agent_ids(registry, store) {
        let Some(mut meta) = read_models_meta(store, &id) else {
            continue;
        };
        let stamp = login_stamp(&id);
        if meta.login_stamp == stamp {
            continue;
        }
        meta.login_stamp = stamp;
        write_models_meta(store, &id, &meta);
        if let Some(spec) = registry.get(&id).cloned() {
            let _ = sync_one(store, spec, true).await;
        }
    }
}

pub async fn sync_one(store: &Store, spec: AgentSpec, force: bool) -> AgentSyncStatus {
    let id = spec.id.clone();
    let claude_ack = read_structured_ack(store, "claude");
    if !is_probe_enabled(&id, claude_ack) {
        return AgentSyncStatus {
            id,
            ok: false,
            models_count: 0,
            error: Some("model probe disabled for agent".to_owned()),
        };
    }

    let spec_clone = spec.clone();
    let det = match tokio::task::spawn_blocking(move || detect(&spec_clone)).await {
        Ok(det) => det,
        Err(err) => {
            return AgentSyncStatus {
                id,
                ok: false,
                models_count: 0,
                error: Some(format!("detect failed: {err}")),
            };
        }
    };
    let Some(bin) = det.path.filter(|_| det.installed) else {
        return AgentSyncStatus {
            id,
            ok: false,
            models_count: 0,
            error: Some("binary not found".to_owned()),
        };
    };

    let now = now_unix();
    if !force {
        let meta = read_models_meta(store, &id);
        if !should_sync(meta.as_ref(), det.version.as_deref(), now) {
            let count = read_cached_count(store, &id);
            return AgentSyncStatus {
                id,
                ok: true,
                models_count: count,
                error: None,
            };
        }
    }

    let login = login_stamp(&id);
    match run_agent_probe(&id, &bin, det.version.as_deref()).await {
        Ok(res) => {
            let count = available_model_count(&res.models);
            let meta = ModelsMeta {
                cli_version: det.version,
                synced_at_unix: now,
                source: "cli".to_owned(),
                login_stamp: login,
            };
            save_probe_result(store, &id, res, &meta);
            AgentSyncStatus {
                id,
                ok: true,
                models_count: count,
                error: None,
            }
        }
        Err(err) => {
            tracing::warn!(agent = %id, error = %err, "model sync probe failed");
            AgentSyncStatus {
                id,
                ok: false,
                models_count: 0,
                error: Some(err),
            }
        }
    }
}

async fn run_agent_probe(
    agent_id: &str,
    bin: &Path,
    cli_version: Option<&str>,
) -> Result<ProbeResult, String> {
    match agent_id {
        "agy" => probe_agy::probe(bin).await,
        "opencode" => probe_opencode::probe(bin, cli_version).await,
        "codex" => probe_codex::probe(bin).await,
        "claude" => probe_claude::probe(bin).await,
        _ => Err(format!("unsupported probe agent: {agent_id}")),
    }
}

fn save_probe_result(store: &Store, agent_id: &str, res: ProbeResult, meta: &ModelsMeta) {
    let hint = res
        .update_hint
        .map_or(serde_json::Value::Null, serde_json::Value::String);
    let _ = store.set_setting(&format!("agent.{agent_id}.update_hint"), &hint);
    let effort_values = merge_effort_values(&res.model_efforts);
    let cache = ModelsCache {
        models: res.models,
        effort_values,
        model_efforts: res.model_efforts,
    };
    if let Ok(val) = serde_json::to_value(cache) {
        let _ = store.set_setting(&format!("agent.{agent_id}.models_cache"), &val);
    }
    write_models_meta(store, agent_id, meta);
}

fn write_models_meta(store: &Store, agent_id: &str, meta: &ModelsMeta) {
    if let Ok(val) = serde_json::to_value(meta) {
        let _ = store.set_setting(&format!("agent.{agent_id}.models_meta"), &val);
    }
}

fn merge_effort_values(model_efforts: &BTreeMap<String, Vec<ModelOption>>) -> Vec<ModelOption> {
    let mut by_id: HashMap<String, ModelOption> = HashMap::new();
    let mut extra_order: Vec<String> = Vec::new();
    for opts in model_efforts.values() {
        for opt in opts {
            if !by_id.contains_key(&opt.id) {
                by_id.insert(opt.id.clone(), opt.clone());
                if !EFFORT_LEVELS.contains(&opt.id.as_str()) {
                    extra_order.push(opt.id.clone());
                }
            }
        }
    }
    let mut out = Vec::with_capacity(by_id.len());
    for &level in EFFORT_LEVELS {
        if let Some(opt) = by_id.remove(level) {
            out.push(opt);
        }
    }
    for id in extra_order {
        if let Some(opt) = by_id.remove(&id) {
            out.push(opt);
        }
    }
    out
}

fn read_models_meta(store: &Store, agent_id: &str) -> Option<ModelsMeta> {
    let val = store
        .get_setting(&format!("agent.{agent_id}.models_meta"))
        .ok()??;
    serde_json::from_value(val).ok()
}

fn read_cached_count(store: &Store, agent_id: &str) -> usize {
    store
        .get_setting(&format!("agent.{agent_id}.models_cache"))
        .ok()
        .flatten()
        .and_then(|v| serde_json::from_value::<ModelsCache>(v).ok())
        .map(|c| available_model_count(&c.models))
        .unwrap_or(0)
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_decision_respects_missing_meta_version_change_and_ttl() {
        assert!(should_sync(None, Some("1.0.0"), 1_000));

        let meta = ModelsMeta {
            cli_version: Some("1.0.0".into()),
            synced_at_unix: 1_000,
            source: "cli".into(),
            login_stamp: None,
        };
        assert!(should_sync(Some(&meta), Some("1.0.1"), 1_050));
        assert!(should_sync(Some(&meta), None, 1_050));
        assert!(!should_sync(
            Some(&meta),
            Some("1.0.0"),
            1_000 + SYNC_TTL_SECS - 1
        ));
        assert!(should_sync(
            Some(&meta),
            Some("1.0.0"),
            1_000 + SYNC_TTL_SECS
        ));
    }

    #[test]
    fn claude_is_included_by_default_and_excluded_when_turned_off() {
        let reg = Registry::builtin().unwrap();
        let store = Store::open_in_memory().unwrap();

        let ids = eligible_agent_ids(&reg, &store);
        assert!(ids.contains(&"claude".to_owned()));
        assert!(!ids.contains(&"gemini".to_owned()));
        assert!(ids.contains(&"agy".to_owned()));
        assert!(ids.contains(&"opencode".to_owned()));
        assert!(ids.contains(&"codex".to_owned()));

        store
            .set_setting("agent.structured_ack.claude", &serde_json::json!(false))
            .unwrap();
        let ids_turned_off = eligible_agent_ids(&reg, &store);
        assert!(!ids_turned_off.contains(&"claude".to_owned()));
    }
}
