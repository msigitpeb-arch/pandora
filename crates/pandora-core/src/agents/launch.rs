use super::spec::{AgentSpec, EffortSpec};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resume {
    Last,
    ById(String),
}

#[derive(Debug, Default, Clone)]
pub struct LaunchOptions {
    pub model: Option<String>,
    pub effort: Option<String>,
    pub bypass: bool,
    pub resume: Option<Resume>,
    pub extra_args: Vec<String>,
}

pub fn strip_bypass_args(spec: &AgentSpec, extra_args: &[String]) -> Vec<String> {
    let Some(bypass) = &spec.bypass else {
        return extra_args.to_vec();
    };
    let bypass_args = &bypass.args;
    if bypass_args.is_empty() {
        return extra_args.to_vec();
    }
    let eq_two = (bypass_args.len() == 2).then(|| format!("{}={}", bypass_args[0], bypass_args[1]));
    let eq_one_prefix = (bypass_args.len() == 1).then(|| format!("{}=", bypass_args[0]));
    let mut out = Vec::with_capacity(extra_args.len());
    let mut i = 0;
    while let Some(arg) = extra_args.get(i) {
        if extra_args
            .get(i..)
            .is_some_and(|rest| rest.starts_with(bypass_args))
        {
            i += bypass_args.len();
            continue;
        }
        if eq_two.as_deref() == Some(arg.as_str())
            || eq_one_prefix.as_deref().is_some_and(|p| arg.starts_with(p))
        {
            i += 1;
            continue;
        }
        out.push(arg.clone());
        i += 1;
    }
    out
}

pub fn build_args(spec: &AgentSpec, opts: &LaunchOptions) -> Result<Vec<String>, CoreError> {
    let mut args = spec.default_args.clone();
    if let Some(model) = &opts.model {
        let resolved = if spec.id == "agy" {
            crate::models_sync::probe_agy::resolve_agy_launch_model(model, opts.effort.as_deref())
        } else {
            model.clone()
        };
        push_model(spec, &resolved, &mut args)?;
    }
    if let Some(effort) = &opts.effort {
        push_effort(spec, effort, &mut args)?;
    }
    if let Some(resume) = &opts.resume {
        push_resume(spec, resume, &mut args)?;
    }
    if opts.bypass {
        let bypass = spec.bypass.as_ref().ok_or_else(|| {
            CoreError::Invalid(format!("agent '{}' does not support bypass", spec.id))
        })?;
        args.extend(bypass.args.iter().cloned());
    }
    args.extend(strip_bypass_args(spec, &opts.extra_args));
    Ok(args)
}

fn push_model(spec: &AgentSpec, model: &str, args: &mut Vec<String>) -> Result<(), CoreError> {
    validate_value("model", model)?;
    let model_spec = spec.model.as_ref().ok_or_else(|| {
        CoreError::Invalid(format!("agent '{}' does not support --model", spec.id))
    })?;
    args.push(model_spec.flag.clone());
    args.push(model.to_owned());
    Ok(())
}

fn push_effort(spec: &AgentSpec, effort: &str, args: &mut Vec<String>) -> Result<(), CoreError> {
    validate_value("effort", effort)?;
    let effort_spec = spec.effort.as_ref().ok_or_else(|| {
        CoreError::Invalid(format!("agent '{}' does not support effort", spec.id))
    })?;
    validate_effort_value(spec, effort_spec, effort)?;
    if let Some(flag) = &effort_spec.flag {
        args.push(flag.clone());
        args.push(effort.to_owned());
    } else if let Some(template) = &effort_spec.args {
        for item in template {
            args.push(item.replace("{value}", effort));
        }
    }
    Ok(())
}

fn validate_effort_value(
    spec: &AgentSpec,
    effort_spec: &EffortSpec,
    effort: &str,
) -> Result<(), CoreError> {
    if !effort_spec.values.is_empty() && !effort_spec.values.iter().any(|v| v == effort) {
        return Err(CoreError::Invalid(format!(
            "invalid effort '{}' for agent '{}'; allowed: {}",
            effort,
            spec.id,
            effort_spec.values.join(", ")
        )));
    }
    Ok(())
}

fn resume_unsupported(agent_id: &str) -> CoreError {
    CoreError::Invalid(format!(
        "resume_unsupported: agent '{agent_id}' does not support resume"
    ))
}

fn push_resume(spec: &AgentSpec, resume: &Resume, args: &mut Vec<String>) -> Result<(), CoreError> {
    let resume_spec = spec
        .resume
        .as_ref()
        .ok_or_else(|| resume_unsupported(&spec.id))?;
    match resume {
        Resume::Last => {
            if resume_spec.last.is_empty() {
                return Err(resume_unsupported(&spec.id));
            }
            args.extend(resume_spec.last.iter().cloned());
        }
        Resume::ById(id) => {
            if resume_spec.by_id.is_empty() {
                return Err(resume_unsupported(&spec.id));
            }
            validate_value("resume id", id)?;
            for item in &resume_spec.by_id {
                args.push(item.replace("{id}", id));
            }
        }
    }
    Ok(())
}

fn validate_value(label: &str, val: &str) -> Result<(), CoreError> {
    if val.is_empty() {
        return Err(CoreError::Invalid(format!("{label} must not be empty")));
    }
    if val.starts_with('-') {
        return Err(CoreError::Invalid(format!(
            "{label} must not start with '-'"
        )));
    }
    if val.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(CoreError::Invalid(format!(
            "{label} must not contain whitespace or control characters"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::Registry;

    #[test]
    fn claude_model_and_effort() {
        let reg = Registry::builtin().unwrap();
        let claude = reg.get("claude").unwrap();
        let args = build_args(
            claude,
            &LaunchOptions {
                model: Some("opus".into()),
                effort: Some("high".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(args, vec!["--model", "opus", "--effort", "high"]);
    }

    #[test]
    fn claude_bypass_appends_flag() {
        let reg = Registry::builtin().unwrap();
        let claude = reg.get("claude").unwrap();
        let args = build_args(
            claude,
            &LaunchOptions {
                model: Some("opus".into()),
                effort: Some("high".into()),
                bypass: true,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            args,
            vec![
                "--model",
                "opus",
                "--effort",
                "high",
                "--dangerously-skip-permissions"
            ]
        );
    }

    #[test]
    fn codex_effort_template_and_resume_by_id() {
        let reg = Registry::builtin().unwrap();
        let codex = reg.get("codex").unwrap();

        let args = build_args(
            codex,
            &LaunchOptions {
                effort: Some("high".into()),
                resume: Some(Resume::ById("sess-42".into())),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            args,
            vec!["-c", "model_reasoning_effort=high", "resume", "sess-42"]
        );
    }

    #[test]
    fn rejects_invalid_model_and_effort() {
        let reg = Registry::builtin().unwrap();
        let claude = reg.get("claude").unwrap();
        for bad in ["", "-x", "a b", "x\ny"] {
            let err = build_args(
                claude,
                &LaunchOptions {
                    model: Some(bad.into()),
                    ..Default::default()
                },
            );
            assert!(err.is_err(), "expected error for model {bad:?}");
        }

        let bad_effort = build_args(
            claude,
            &LaunchOptions {
                effort: Some("ultra".into()),
                ..Default::default()
            },
        );
        assert!(bad_effort.is_err());
    }

    #[test]
    fn rejects_unsupported_model_flag() {
        let reg = Registry::builtin().unwrap();
        let opencode = reg.get("opencode").unwrap();
        let unsupported = build_args(
            opencode,
            &LaunchOptions {
                model: Some("gpt-5".into()),
                ..Default::default()
            },
        );
        assert!(unsupported.is_err());
    }

    #[test]
    fn resume_last_appends_flags_and_preserves_other_options() {
        let reg = Registry::builtin().unwrap();
        let claude = reg.get("claude").unwrap();
        let args = build_args(
            claude,
            &LaunchOptions {
                model: Some("opus".into()),
                effort: Some("high".into()),
                bypass: true,
                resume: Some(Resume::Last),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            args,
            vec![
                "--model",
                "opus",
                "--effort",
                "high",
                "--continue",
                "--dangerously-skip-permissions"
            ]
        );
    }

    #[test]
    fn resume_last_rejects_missing_or_empty_resume_spec() {
        let mut spec = crate::agents::parse(
            r#"
id = "no_resume"
name = "No Resume"
binary = "no-resume"
version_pattern = ".*"
"#,
        )
        .unwrap();
        let err = build_args(
            &spec,
            &LaunchOptions {
                resume: Some(Resume::Last),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(err.to_string().contains("resume_unsupported"));

        spec.resume = Some(crate::agents::ResumeSpec {
            last: Vec::new(),
            by_id: vec!["--resume".into(), "{id}".into()],
        });
        let empty_err = build_args(
            &spec,
            &LaunchOptions {
                resume: Some(Resume::Last),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(empty_err.to_string().contains("resume_unsupported"));
    }

    #[test]
    fn extra_args_preserve_custom_flags_and_strip_bypass_flags() {
        let reg = Registry::builtin().unwrap();

        let claude = reg.get("claude").unwrap();
        let claude_args = build_args(
            claude,
            &LaunchOptions {
                bypass: false,
                extra_args: vec![
                    "--verbose".into(),
                    "--dangerously-skip-permissions".into(),
                    "--dangerously-skip-permissions=true".into(),
                    "--max-turns".into(),
                    "5".into(),
                ],
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(claude_args, vec!["--verbose", "--max-turns", "5"]);

        let gemini = reg.get("gemini").unwrap();
        let gemini_args = build_args(
            gemini,
            &LaunchOptions {
                bypass: false,
                extra_args: vec![
                    "--approval-mode".into(),
                    "yolo".into(),
                    "--approval-mode=yolo".into(),
                    "--approval-mode".into(),
                    "default".into(),
                ],
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(gemini_args, vec!["--approval-mode", "default"]);

        let gemini_bypass = build_args(
            gemini,
            &LaunchOptions {
                bypass: true,
                extra_args: vec!["--approval-mode".into(), "yolo".into(), "--debug".into()],
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(gemini_bypass, vec!["--approval-mode", "yolo", "--debug"]);
    }
}
