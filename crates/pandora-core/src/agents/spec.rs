use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::CoreError;

#[derive(Debug, Default, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ChatMode {
    Transcript,
    #[default]
    Terminal,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Protocol {
    Acp,
    ClaudeStream,
    CodexAppServer,
}

impl Protocol {
    pub fn requires_ack(self) -> bool {
        matches!(self, Self::ClaudeStream | Self::CodexAppServer)
    }
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct StructuredModelSpec {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct StructuredSpec {
    pub protocol: Protocol,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub models: Vec<StructuredModelSpec>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct DesktopAppSpec {
    pub name: String,
    #[serde(default)]
    pub macos: Vec<String>,
    #[serde(default)]
    pub windows: Vec<String>,
    #[serde(default)]
    pub windows_msix: Vec<String>,
    #[serde(default)]
    pub linux: Vec<String>,
    pub bundled_cli: Option<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AgentSpec {
    pub id: String,
    pub name: String,
    pub binary: String,
    #[serde(default)]
    pub version_args: Vec<String>,
    pub version_pattern: String,
    #[serde(default)]
    pub default_args: Vec<String>,
    #[serde(default)]
    pub verified: bool,
    #[serde(default)]
    pub docs_url: String,
    #[serde(default)]
    pub notes: String,
    pub model: Option<ModelSpec>,
    pub effort: Option<EffortSpec>,
    pub bypass: Option<BypassSpec>,
    pub resume: Option<ResumeSpec>,
    pub skills: Option<SkillsSpec>,
    pub structured: Option<StructuredSpec>,
    #[serde(default)]
    pub chat: ChatMode,
    #[serde(default)]
    pub status: StatusSpec,
    #[serde(default)]
    pub desktop_apps: Vec<DesktopAppSpec>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ModelSpec {
    pub flag: String,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct EffortSpec {
    pub flag: Option<String>,
    pub args: Option<Vec<String>>,
    #[serde(default)]
    pub values: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct BypassSpec {
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ResumeSpec {
    #[serde(default)]
    pub last: Vec<String>,
    #[serde(default)]
    pub by_id: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct SkillsSpec {
    pub user_dir: String,
    pub project_dir: String,
    pub format: String,
}

#[derive(Debug, Default, Clone, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct StatusSpec {
    #[serde(default)]
    pub working: Vec<String>,
    #[serde(default)]
    pub blocked: Vec<String>,
    #[serde(default)]
    pub idle: Vec<String>,
}

impl AgentSpec {
    pub fn version_regex(&self) -> Result<Regex, CoreError> {
        Regex::new(&self.version_pattern)
            .map_err(|e| CoreError::Invalid(format!("invalid version_pattern: {e}")))
    }
}

pub fn parse(toml_str: &str) -> Result<AgentSpec, CoreError> {
    let spec: AgentSpec = toml::from_str(toml_str)
        .map_err(|e| CoreError::Invalid(format!("invalid agent spec: {e}")))?;
    validate_spec(&spec)?;
    Ok(spec)
}

pub fn parse_for_id(expected_id: &str, toml_str: &str) -> Result<AgentSpec, CoreError> {
    let spec = parse(toml_str)?;
    if spec.id != expected_id {
        return Err(CoreError::Invalid(format!(
            "agent id '{}' does not match filename '{}'",
            spec.id, expected_id
        )));
    }
    Ok(spec)
}

fn validate_spec(spec: &AgentSpec) -> Result<(), CoreError> {
    if spec.id.trim().is_empty() {
        return Err(CoreError::Invalid("agent id must not be empty".into()));
    }
    if spec.binary.trim().is_empty() {
        return Err(CoreError::Invalid("agent binary must not be empty".into()));
    }
    spec.version_regex()?;
    crate::status::StatusRules::compile(&spec.status)?;
    if let Some(effort) = &spec.effort {
        validate_effort(effort)?;
    }
    Ok(())
}

fn validate_effort(effort: &EffortSpec) -> Result<(), CoreError> {
    let has_flag = effort.flag.as_ref().is_some_and(|f| !f.trim().is_empty());
    let has_args = effort.args.as_ref().is_some_and(|a| !a.is_empty());
    match (has_flag, has_args) {
        (true, true) => Err(CoreError::Invalid(
            "effort cannot define both flag and args".into(),
        )),
        (false, false) => Err(CoreError::Invalid(
            "effort must define either flag or args".into(),
        )),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_fields() {
        let raw = r#"
id = "x"
name = "X"
binary = "x"
version_pattern = "x"
extra_key = 123
"#;
        assert!(parse(raw).is_err());
    }

    #[test]
    fn rejects_invalid_regex() {
        let raw = r#"
id = "x"
name = "X"
binary = "x"
version_pattern = "[unclosed"
"#;
        assert!(parse(raw).is_err());

        let bad_status = r#"
id = "x"
name = "X"
binary = "x"
version_pattern = "x"

[status]
working = ["[unclosed"]
"#;
        assert!(parse(bad_status).is_err());
    }

    #[test]
    fn rejects_empty_binary_and_mismatched_id() {
        let empty_bin = r#"
id = "x"
name = "X"
binary = "   "
version_pattern = "x"
"#;
        assert!(parse(empty_bin).is_err());

        let valid = r#"
id = "x"
name = "X"
binary = "x"
version_pattern = "x"
"#;
        assert!(parse_for_id("y", valid).is_err());
        assert!(parse_for_id("x", valid).is_ok());
    }
}
