use pandora_proto::{ErrorBody, ErrorCode, Request, Response};
use serde::Serialize;

use super::desktop::{detect_desktop_apps, DesktopAppInfo};
use super::{detect, AgentSpec, Registry};
use crate::models_sync::sync::ModelsMeta;
use crate::session::models_cache::{
    available_model_count, read_models_cache, read_update_hint, ModelsCache,
};
use crate::store::Store;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CliInstallInfo {
    pub installed: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bundled_app: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ModelsInstallInfo {
    pub count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced_at_unix: Option<u64>,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct AgentInstallInfo {
    pub id: String,
    pub cli: CliInstallInfo,
    pub desktop_apps: Vec<DesktopAppInfo>,
    pub models: ModelsInstallInfo,
}

pub async fn handle_rpc(registry: &Registry, store: &Store, req: &Request) -> Response {
    let handles: Vec<_> = registry
        .list()
        .into_iter()
        .cloned()
        .map(|spec| {
            let models = build_models_info(store, &spec);
            tokio::task::spawn_blocking(move || build_agent_install_info(&spec, models))
        })
        .collect();

    let mut items = Vec::with_capacity(handles.len());
    for handle in handles {
        match handle.await {
            Ok(item) => items.push(item),
            Err(err) => {
                return Response::err(req.id, ErrorBody::new(ErrorCode::Internal, err.to_string()));
            }
        }
    }
    match serde_json::to_value(items) {
        Ok(val) => Response::ok(req.id, val),
        Err(err) => Response::err(req.id, ErrorBody::new(ErrorCode::Internal, err.to_string())),
    }
}

pub fn build_agent_install_info(spec: &AgentSpec, models: ModelsInstallInfo) -> AgentInstallInfo {
    let det = detect(spec);
    let cli = CliInstallInfo {
        installed: det.installed,
        version: det.version,
        path: det.path.map(|p| p.to_string_lossy().into_owned()),
        bundled_app: det.bundled_app,
    };
    let desktop_apps = detect_desktop_apps(spec);
    AgentInstallInfo {
        id: spec.id.clone(),
        cli,
        desktop_apps,
        models,
    }
}

pub fn build_models_info(store: &Store, spec: &AgentSpec) -> ModelsInstallInfo {
    let cache = read_models_cache(store, &spec.id);
    let meta = read_models_meta(store, &spec.id);
    let update_hint = read_update_hint(store, &spec.id);
    resolve_models_info(spec, cache.as_ref(), meta.as_ref(), update_hint)
}

fn resolve_models_info(
    spec: &AgentSpec,
    cache: Option<&ModelsCache>,
    meta: Option<&ModelsMeta>,
    update_hint: Option<String>,
) -> ModelsInstallInfo {
    if let Some(meta) = meta {
        return ModelsInstallInfo {
            count: cache.map(|c| available_model_count(&c.models)).unwrap_or(0),
            synced_at_unix: Some(meta.synced_at_unix),
            source: meta.source.clone(),
            update_hint,
        };
    }
    if let Some(cached) = cache.filter(|c| !c.models.is_empty()) {
        return ModelsInstallInfo {
            count: available_model_count(&cached.models),
            synced_at_unix: None,
            source: "session".to_owned(),
            update_hint,
        };
    }
    let builtin_count = spec
        .structured
        .as_ref()
        .map(|s| s.models.len())
        .unwrap_or(0);
    ModelsInstallInfo {
        count: builtin_count,
        synced_at_unix: None,
        source: "builtin".to_owned(),
        update_hint,
    }
}

fn read_models_meta(store: &Store, agent_id: &str) -> Option<ModelsMeta> {
    let val = store
        .get_setting(&format!("agent.{agent_id}.models_meta"))
        .ok()??;
    serde_json::from_value(val).ok()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::session::adapter::ModelOption;

    #[tokio::test]
    async fn agent_install_info_returns_expected_shape_and_sources() {
        let reg = Registry::builtin().unwrap();
        let store = Store::open_in_memory().unwrap();

        let cache = ModelsCache {
            models: vec![
                ModelOption::new("m1", "Model 1"),
                ModelOption::new("m2", "Model 2"),
            ],
            ..ModelsCache::default()
        };
        store
            .set_setting(
                "agent.agy.models_cache",
                &serde_json::to_value(&cache).unwrap(),
            )
            .unwrap();
        store
            .set_setting(
                "agent.agy.models_meta",
                &json!({
                    "cli_version": "1.0.0",
                    "synced_at_unix": 1_700_000_000_u64,
                    "source": "cli"
                }),
            )
            .unwrap();

        store
            .set_setting(
                "agent.codex.models_cache",
                &serde_json::to_value(&cache).unwrap(),
            )
            .unwrap();

        let req = Request::new(1, "agent.install_info", json!({}));
        let resp = handle_rpc(&reg, &store, &req).await;
        let arr = resp.result.unwrap();
        let list = arr.as_array().unwrap();
        assert_eq!(list.len(), 5);

        let agy = list.iter().find(|x| x["id"] == "agy").unwrap();
        assert!(agy["cli"].is_object());
        assert!(agy["desktop_apps"].is_array());
        assert_eq!(agy["models"]["count"], 2);
        assert_eq!(agy["models"]["synced_at_unix"], 1_700_000_000_u64);
        assert_eq!(agy["models"]["source"], "cli");

        let codex = list.iter().find(|x| x["id"] == "codex").unwrap();
        assert_eq!(codex["models"]["count"], 2);
        assert!(codex["models"]["synced_at_unix"].is_null());
        assert_eq!(codex["models"]["source"], "session");

        let claude = list.iter().find(|x| x["id"] == "claude").unwrap();
        assert_eq!(claude["models"]["source"], "builtin");
        assert!(claude["models"]["count"].as_u64().unwrap() >= 1);
        assert!(claude["models"].get("update_hint").is_none());
    }

    #[test]
    fn models_info_excludes_unavailable_from_count_and_serializes_update_hint() {
        let reg = Registry::builtin().unwrap();
        let store = Store::open_in_memory().unwrap();
        let spec = reg.get("claude").unwrap();

        let cache = ModelsCache {
            models: vec![
                ModelOption::new("sonnet", "Sonnet 5"),
                ModelOption {
                    id: "cc-update-required-1".into(),
                    name: "Opus 5.5".into(),
                    unavailable: Some("Update to 2.1.280+ to use Opus 5.5".into()),
                },
            ],
            ..ModelsCache::default()
        };
        store
            .set_setting(
                "agent.claude.models_cache",
                &serde_json::to_value(&cache).unwrap(),
            )
            .unwrap();
        store
            .set_setting(
                "agent.claude.models_meta",
                &json!({
                    "cli_version": "2.1.250",
                    "synced_at_unix": 1_700_000_000_u64,
                    "source": "cli"
                }),
            )
            .unwrap();
        store
            .set_setting(
                "agent.claude.update_hint",
                &json!("Update to 2.1.280+ to use Opus 5.5"),
            )
            .unwrap();

        let info = build_models_info(&store, spec);
        assert_eq!(info.count, 1);
        assert_eq!(
            info.update_hint.as_deref(),
            Some("Update to 2.1.280+ to use Opus 5.5")
        );
        let serialized = serde_json::to_value(&info).unwrap();
        assert_eq!(
            serialized["update_hint"],
            "Update to 2.1.280+ to use Opus 5.5"
        );
    }
}
