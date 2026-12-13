use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::agents::StatusSpec;
use crate::CoreError;

const MAX_NON_EMPTY_LINES: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentState {
    Working,
    Blocked,
    Idle,
    Done,
}

#[derive(Debug, Clone, Default)]
pub struct StatusRules {
    pub blocked: Vec<Regex>,
    pub working: Vec<Regex>,
    pub idle: Vec<Regex>,
}

impl StatusRules {
    pub fn compile(spec: &StatusSpec) -> Result<Self, CoreError> {
        Ok(Self {
            blocked: compile_list(&spec.blocked, "blocked")?,
            working: compile_list(&spec.working, "working")?,
            idle: compile_list(&spec.idle, "idle")?,
        })
    }
}

fn compile_list(patterns: &[String], kind: &str) -> Result<Vec<Regex>, CoreError> {
    patterns
        .iter()
        .map(|p| {
            Regex::new(p)
                .map_err(|e| CoreError::Invalid(format!("invalid status.{kind} regex '{p}': {e}")))
        })
        .collect()
}

pub fn classify(rules: &StatusRules, lines: &[String]) -> Option<AgentState> {
    let tail: Vec<&str> = lines
        .iter()
        .map(String::as_str)
        .filter(|l| !l.trim().is_empty())
        .rev()
        .take(MAX_NON_EMPTY_LINES)
        .collect();

    if any_match(&rules.blocked, &tail) {
        Some(AgentState::Blocked)
    } else if any_match(&rules.working, &tail) {
        Some(AgentState::Working)
    } else if any_match(&rules.idle, &tail) {
        Some(AgentState::Idle)
    } else {
        None
    }
}

fn any_match(patterns: &[Regex], lines: &[&str]) -> bool {
    patterns
        .iter()
        .any(|re| lines.iter().any(|line| re.is_match(line)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_rules(blocked: &[&str], working: &[&str], idle: &[&str]) -> StatusRules {
        let spec = StatusSpec {
            blocked: blocked.iter().map(|s| (*s).to_owned()).collect(),
            working: working.iter().map(|s| (*s).to_owned()).collect(),
            idle: idle.iter().map(|s| (*s).to_owned()).collect(),
        };
        StatusRules::compile(&spec).unwrap()
    }

    #[test]
    fn priority_blocked_over_working_over_idle() {
        let rules = make_rules(&[r"Allow\?"], &[r"Thinking\.\.\."], &[r"^>\s*$"]);
        let lines = vec![
            "Thinking...".to_owned(),
            "Allow?".to_owned(),
            ">".to_owned(),
        ];
        assert_eq!(classify(&rules, &lines), Some(AgentState::Blocked));

        let working_and_idle = vec!["Thinking...".to_owned(), ">".to_owned()];
        assert_eq!(
            classify(&rules, &working_and_idle),
            Some(AgentState::Working)
        );

        let idle_only = vec!["done".to_owned(), ">".to_owned()];
        assert_eq!(classify(&rules, &idle_only), Some(AgentState::Idle));
    }

    #[test]
    fn only_last_40_non_empty_lines_checked() {
        let rules = make_rules(&[r"Allow\?"], &[], &[r"^>$"]);
        let mut lines = vec!["Allow?".to_owned()];
        for i in 0..40 {
            lines.push(format!("line {i}"));
            lines.push(String::new());
        }
        assert_eq!(classify(&rules, &lines), None);

        lines[1] = ">".to_owned();
        assert_eq!(classify(&rules, &lines), Some(AgentState::Idle));
    }

    #[test]
    fn returns_none_when_nothing_matches() {
        let rules = make_rules(&[r"Allow\?"], &[r"Working"], &[r"^>$"]);
        let lines = vec!["just some output".to_owned(), String::new()];
        assert_eq!(classify(&rules, &lines), None);
    }

    #[test]
    fn invalid_regex_returns_error() {
        let spec = StatusSpec {
            blocked: vec!["[unclosed".to_owned()],
            working: vec![],
            idle: vec![],
        };
        assert!(StatusRules::compile(&spec).is_err());
    }

    #[test]
    fn claude_chat_prose_does_not_trigger_blocked_or_working() {
        let reg = crate::agents::Registry::builtin().unwrap();
        let rules = reg.status_rules("claude").unwrap();

        let chat_line = vec!["I will proceed with the change".to_owned()];
        assert_eq!(classify(rules, &chat_line), None);

        let worked_line = vec!["✻ Worked for 4s".to_owned(), ">".to_owned()];
        assert_eq!(classify(rules, &worked_line), Some(AgentState::Idle));
    }
}
