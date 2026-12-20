use std::collections::BTreeMap;

use serde_json::Value;

use crate::store::Store;

pub(crate) fn resolve_agent_bypass(store: &Store, agent_id: &str) -> bool {
    matches!(
        store.get_setting(&format!("agent.bypass.{agent_id}")),
        Ok(Some(Value::Bool(true)))
    )
}

pub(crate) fn resolve_effective_agent_bypass(
    store: &Store,
    agent_id: &str,
    orch_id: Option<i64>,
) -> bool {
    if resolve_agent_bypass(store, agent_id) {
        return true;
    }
    let Some(id) = orch_id else {
        return false;
    };
    let is_child = matches!(store.get_orchestrator(id), Ok(Some(o)) if o.parent_id.is_some());
    is_child && crate::orch::chat_dispatch::is_subagent_auto_allow(store)
}

pub(crate) fn resolve_agent_args(store: &Store, agent_id: &str) -> Vec<String> {
    let Ok(Some(Value::Array(items))) = store.get_setting(&format!("agent.args.{agent_id}")) else {
        return Vec::new();
    };
    items
        .into_iter()
        .filter_map(|v| match v {
            Value::String(s) if !s.is_empty() => Some(s),
            _ => None,
        })
        .collect()
}

pub(crate) fn resolve_agent_env(store: &Store, agent_id: &str) -> BTreeMap<String, String> {
    let Ok(Some(Value::Object(map))) = store.get_setting(&format!("agent.env.{agent_id}")) else {
        return BTreeMap::new();
    };
    map.into_iter()
        .filter_map(|(k, v)| match v {
            Value::String(val) if !k.trim().is_empty() => Some((k, val)),
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use serde_json::json;

    use super::{
        resolve_agent_args, resolve_agent_bypass, resolve_agent_env, resolve_effective_agent_bypass,
    };
    use crate::agents::{build_args, LaunchOptions, Registry};
    use crate::rpc_agent::build_start_config;
    use crate::store::orchestrator::NewOrchestrator;

    #[test]
    fn resolves_args_and_env_and_strips_bypass_when_disabled() {
        let store = crate::store::Store::open_in_memory().expect("open store");
        store
            .set_setting("agent.bypass.claude", &json!(false))
            .expect("set bypass");
        store
            .set_setting(
                "agent.args.claude",
                &json!([
                    "--verbose",
                    "--dangerously-skip-permissions",
                    "--max-turns",
                    "3"
                ]),
            )
            .expect("set args");
        store
            .set_setting(
                "agent.env.claude",
                &json!({"ANTHROPIC_BASE_URL": "https://example.invalid", " ": "skip", "NUM": 1}),
            )
            .expect("set env");

        assert_eq!(
            resolve_agent_args(&store, "claude"),
            vec![
                "--verbose",
                "--dangerously-skip-permissions",
                "--max-turns",
                "3"
            ]
        );
        let env = resolve_agent_env(&store, "claude");
        assert_eq!(env.len(), 1);
        assert_eq!(
            env.get("ANTHROPIC_BASE_URL").map(String::as_str),
            Some("https://example.invalid")
        );

        let opts = LaunchOptions {
            bypass: resolve_agent_bypass(&store, "claude"),
            ..Default::default()
        };
        let cfg = build_start_config(&store, PathBuf::from("."), "claude".into(), opts, 80, 24);
        assert!(!cfg.opts.bypass);
        assert_eq!(cfg.env_overrides, env);

        let reg = Registry::builtin().expect("builtin registry");
        let spec = reg.get("claude").expect("claude spec");
        let args = build_args(spec, &cfg.opts).expect("build args");
        assert_eq!(args, vec!["--verbose", "--max-turns", "3"]);

        store
            .set_setting("agent.bypass.claude", &json!(true))
            .expect("enable bypass");
        let bypass_opts = LaunchOptions {
            bypass: resolve_agent_bypass(&store, "claude"),
            ..Default::default()
        };
        let bypass_cfg = build_start_config(
            &store,
            PathBuf::from("."),
            "claude".into(),
            bypass_opts,
            80,
            24,
        );
        let bypass_args = build_args(spec, &bypass_cfg.opts).expect("build bypass args");
        assert_eq!(
            bypass_args,
            vec![
                "--dangerously-skip-permissions",
                "--verbose",
                "--max-turns",
                "3"
            ]
        );
    }

    #[test]
    fn effective_bypass_applies_auto_allow_only_to_child_orchestrator() {
        let store = crate::store::Store::open_in_memory().expect("open store");
        let proj = store.insert_project("/tmp/repo", "repo").expect("project");
        let root = store
            .insert_orchestrator(NewOrchestrator {
                project_id: proj.id,
                number: 1,
                slug: Some("root"),
                agent: "agy",
                worktree_path: Some("/tmp/wt-root"),
                branch: Some("main"),
            })
            .expect("root");
        let child = store
            .insert_orchestrator_with_parent(
                NewOrchestrator {
                    project_id: proj.id,
                    number: 2,
                    slug: Some("child"),
                    agent: "agy",
                    worktree_path: Some("/tmp/wt-root"),
                    branch: Some("main"),
                },
                Some(root.id),
            )
            .expect("child");

        assert!(!resolve_effective_agent_bypass(
            &store,
            "agy",
            Some(child.id)
        ));

        store
            .set_setting("orchestration.enabled", &json!(true))
            .expect("enable orch");
        assert!(!resolve_effective_agent_bypass(
            &store,
            "agy",
            Some(child.id)
        ));

        store
            .set_setting("orchestration.auto_allow_subagents", &json!(true))
            .expect("enable auto allow");
        assert!(resolve_effective_agent_bypass(
            &store,
            "agy",
            Some(child.id)
        ));
        assert!(!resolve_effective_agent_bypass(
            &store,
            "agy",
            Some(root.id)
        ));
        assert!(!resolve_effective_agent_bypass(&store, "agy", None));

        store
            .set_setting("orchestration.enabled", &json!(false))
            .expect("disable orch");
        assert!(!resolve_effective_agent_bypass(
            &store,
            "agy",
            Some(child.id)
        ));

        store
            .set_setting("agent.bypass.agy", &json!(true))
            .expect("enable agent bypass");
        assert!(resolve_effective_agent_bypass(&store, "agy", Some(root.id)));
        assert!(resolve_effective_agent_bypass(&store, "agy", None));
    }
}
