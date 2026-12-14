use std::path::Path;
use std::process::Stdio;

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};

use crate::agents::spec::Protocol;
use crate::agents::{build_args, AgentSpec, LaunchOptions, Resume};
use crate::rpc_agent::{find_binary_core, resolve_agent_bypass};
use crate::store::Store;
use crate::CoreError;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct SpawnedProcess {
    pub child: Child,
    pub stdout: ChildStdout,
    pub stdin: ChildStdin,
    pub session_id: Option<String>,
}

pub fn build_structured_args(
    spec: &AgentSpec,
    model: Option<&str>,
    effort: Option<&str>,
    bypass: bool,
) -> Result<Vec<String>, CoreError> {
    let structured = spec
        .structured
        .as_ref()
        .ok_or_else(|| CoreError::Invalid(format!("agent '{}' has no [structured]", spec.id)))?;
    if structured.protocol == Protocol::ClaudeStream {
        return Err(CoreError::Invalid(
            "gunakan build_claude_args untuk claude_stream".into(),
        ));
    }
    let mut args = structured.args.clone();
    let opts = LaunchOptions {
        model: model.filter(|_| spec.model.is_some()).map(str::to_owned),
        effort: effort.filter(|_| spec.effort.is_some()).map(str::to_owned),
        bypass,
        resume: None,
    };
    args.extend(build_args(spec, &opts)?);
    Ok(args)
}

pub fn build_claude_args(
    spec: &AgentSpec,
    model: Option<&str>,
    effort: Option<&str>,
    bypass: bool,
    session_id: &str,
    is_resume: bool,
) -> Result<Vec<String>, CoreError> {
    let structured = spec
        .structured
        .as_ref()
        .ok_or_else(|| CoreError::Invalid(format!("agent '{}' has no [structured]", spec.id)))?;
    let mut args = structured.args.clone();
    let opts = LaunchOptions {
        model: model.filter(|_| spec.model.is_some()).map(str::to_owned),
        effort: effort.filter(|_| spec.effort.is_some()).map(str::to_owned),
        bypass,
        resume: is_resume.then(|| Resume::ById(session_id.to_owned())),
    };
    args.extend(build_args(spec, &opts)?);
    if !is_resume {
        args.push("--session-id".into());
        args.push(session_id.to_owned());
    }
    Ok(args)
}

pub async fn spawn_structured_process(
    store: &Store,
    spec: &AgentSpec,
    orch_id: i64,
    cwd: &Path,
    model: Option<&str>,
    effort: Option<&str>,
    agent_session_id: Option<&str>,
) -> Result<SpawnedProcess, CoreError> {
    let bypass = resolve_agent_bypass(store, &spec.id);
    let (args, session_id) = resolve_launch_args(spec, model, effort, bypass, agent_session_id)?;
    let bin = find_binary_core(&spec.id, &spec.binary).await?;
    let mut cmd = build_command(&bin, &args, orch_id, cwd);
    let mut child = cmd.spawn().map_err(CoreError::Io)?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| CoreError::Invalid("failed to capture agent stdin".into()))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| CoreError::Invalid("failed to capture agent stdout".into()))?;
    if let Some(stderr) = child.stderr.take() {
        tokio::spawn(drain_stderr(orch_id, stderr));
    }
    Ok(SpawnedProcess {
        child,
        stdout,
        stdin,
        session_id,
    })
}

fn resolve_launch_args(
    spec: &AgentSpec,
    model: Option<&str>,
    effort: Option<&str>,
    bypass: bool,
    agent_session_id: Option<&str>,
) -> Result<(Vec<String>, Option<String>), CoreError> {
    if spec.structured.as_ref().map(|s| s.protocol) == Some(Protocol::ClaudeStream) {
        let (sid, is_resume) = match agent_session_id {
            Some(id) => (id.to_owned(), true),
            None => (uuid::Uuid::new_v4().to_string(), false),
        };
        let args = build_claude_args(spec, model, effort, bypass, &sid, is_resume)?;
        return Ok((args, Some(sid)));
    }
    Ok((build_structured_args(spec, model, effort, bypass)?, None))
}

fn build_command(bin: &Path, args: &[String], orch_id: i64, cwd: &Path) -> Command {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .current_dir(cwd)
        .env("PANDORA_ORCH_ID", orch_id.to_string())
        .env("PANDORA_ROLE", "orchestrator")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

async fn drain_stderr(orch_id: i64, stderr: ChildStderr) {
    let mut lines = BufReader::new(stderr).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        tracing::debug!(orchestrator_id = orch_id, stderr = %line, "agent stderr");
    }
}
