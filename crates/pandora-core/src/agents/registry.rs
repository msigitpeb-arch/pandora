use std::collections::BTreeMap;
use std::path::Path;

use super::spec::{parse_for_id, AgentSpec};
use crate::status::StatusRules;
use crate::CoreError;

const BUILTIN_SPECS: &[(&str, &str)] = &[
    ("claude", include_str!("../../../../agents/claude.toml")),
    ("agy", include_str!("../../../../agents/agy.toml")),
    ("opencode", include_str!("../../../../agents/opencode.toml")),
    ("codex", include_str!("../../../../agents/codex.toml")),
    ("gemini", include_str!("../../../../agents/gemini.toml")),
];

#[derive(Debug, Clone)]
pub struct Registry {
    specs: BTreeMap<String, AgentSpec>,
    rules: BTreeMap<String, StatusRules>,
}

impl Registry {
    pub fn builtin() -> Result<Self, CoreError> {
        let mut specs = BTreeMap::new();
        let mut rules = BTreeMap::new();
        for (id, raw) in BUILTIN_SPECS {
            let spec = parse_for_id(id, raw)?;
            let compiled = StatusRules::compile(&spec.status)?;
            rules.insert(spec.id.clone(), compiled);
            specs.insert(spec.id.clone(), spec);
        }
        Ok(Self { specs, rules })
    }

    pub fn load(data_dir: &Path) -> Result<Self, CoreError> {
        let mut reg = Self::builtin()?;
        let override_dir = data_dir.join("agents");
        if override_dir.is_dir() {
            reg.load_overrides(&override_dir);
        }
        Ok(reg)
    }

    pub fn get(&self, id: &str) -> Option<&AgentSpec> {
        self.specs.get(id)
    }

    pub fn status_rules(&self, id: &str) -> Option<&StatusRules> {
        self.rules.get(id)
    }

    pub fn list(&self) -> Vec<&AgentSpec> {
        self.specs.values().collect()
    }

    fn load_overrides(&mut self, dir: &Path) {
        let entries = match std::fs::read_dir(dir) {
            Ok(e) => e,
            Err(err) => {
                tracing::warn!(dir = %dir.display(), error = %err, "failed to read agents dir");
                return;
            }
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("toml") {
                self.try_load_override(&path);
            }
        }
    }

    fn try_load_override(&mut self, path: &Path) {
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            return;
        };
        let content = match std::fs::read_to_string(path) {
            Ok(c) => c,
            Err(err) => {
                tracing::warn!(path = %path.display(), error = %err, "failed to read agent override");
                return;
            }
        };
        match parse_for_id(stem, &content) {
            Ok(spec) => {
                if let Ok(compiled) = StatusRules::compile(&spec.status) {
                    self.rules.insert(spec.id.clone(), compiled);
                    self.specs.insert(spec.id.clone(), spec);
                }
            }
            Err(err) => {
                tracing::warn!(path = %path.display(), error = %err, "skipping invalid agent override");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_loads_all_five_agents() {
        let reg = Registry::builtin().unwrap();
        let ids: Vec<&str> = reg.list().iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["agy", "claude", "codex", "gemini", "opencode"]);
    }

    #[test]
    fn override_replaces_builtin_and_skips_corrupt() {
        let tmp = std::env::temp_dir().join(format!("pandora-reg-test-{}", std::process::id()));
        let agents_dir = tmp.join("agents");
        std::fs::create_dir_all(&agents_dir).unwrap();
        std::fs::write(
            agents_dir.join("claude.toml"),
            r#"
id = "claude"
name = "Claude Custom"
binary = "claude"
version_pattern = "Claude"
"#,
        )
        .unwrap();
        std::fs::write(agents_dir.join("broken.toml"), "not valid toml [[[").unwrap();

        let reg = Registry::load(&tmp).unwrap();
        assert_eq!(reg.get("claude").unwrap().name, "Claude Custom");
        assert!(reg.get("broken").is_none());
        assert_eq!(reg.list().len(), 5);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
