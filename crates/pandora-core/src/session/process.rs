use std::collections::BTreeMap;
use std::path::Path;
use std::process::Stdio;

use tokio::process::{Child, ChildStdin, ChildStdout, Command};

use super::stderr::StderrBuffer;
use crate::agents::spec::Protocol;
use crate::agents::{build_args, AgentSpec, LaunchOptions, Resume};
use crate::rpc_agent::{find_binary_core, resolve_effective_agent_bypass};
use crate::store::Store;
use crate::CoreError;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct SpawnedProcess {
    pub child: Child,
    pub stdout: ChildStdout,
    pub stdin: ChildStdin,
    pub stderr: StderrBuffer,
    pub session_id: Option<String>,
}

pub fn build_structured_args(spec: &AgentSpec, bypass: bool) -> Result<Vec<String>, CoreError> {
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
    if bypass {
        let bypass_spec = spec.bypass.as_ref().ok_or_else(|| {
            CoreError::Invalid(format!("agent '{}' does not support bypass", spec.id))
        })?;
        args.extend(bypass_spec.args.iter().cloned());
    }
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
        extra_args: Vec::new(),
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
    let bypass = resolve_effective_agent_bypass(store, &spec.id, Some(orch_id));
    let (args, session_id) = resolve_launch_args(spec, model, effort, bypass, agent_session_id)?;
    let bin = find_binary_core(spec).await?;
    let env_map = build_session_env(store, orch_id);
    let mut cmd = build_command(&bin, &args, cwd, &env_map);
    let mut child = cmd.spawn().map_err(CoreError::Io)?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| CoreError::Invalid("failed to capture agent stdin".into()))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| CoreError::Invalid("failed to capture agent stdout".into()))?;
    let stderr = child
        .stderr
        .take()
        .map(|s| StderrBuffer::spawn_drain(orch_id, s))
        .unwrap_or_default();
    Ok(SpawnedProcess {
        child,
        stdout,
        stdin,
        stderr,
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
    match spec.structured.as_ref().map(|s| s.protocol) {
        Some(Protocol::ClaudeStream) => {
            let (sid, is_resume) = match agent_session_id {
                Some(id) => (id.to_owned(), true),
                None => (uuid::Uuid::new_v4().to_string(), false),
            };
            let args = build_claude_args(spec, model, effort, bypass, &sid, is_resume)?;
            Ok((args, Some(sid)))
        }
        Some(Protocol::CodexAppServer) => {
            let structured = spec.structured.as_ref().ok_or_else(|| {
                CoreError::Invalid(format!("agent '{}' has no [structured]", spec.id))
            })?;
            Ok((structured.args.clone(), None))
        }
        _ => Ok((build_structured_args(spec, bypass)?, None)),
    }
}

pub fn build_session_env(store: &Store, orch_id: i64) -> BTreeMap<String, String> {
    let base_path = std::env::var_os("PATH").map(|v| v.to_string_lossy().into_owned());
    let pandora_bin = crate::cli_env::pandora_cli_path();
    build_session_env_with_cli(store, orch_id, pandora_bin.as_deref(), base_path.as_deref())
}

fn build_session_env_with_cli(
    store: &Store,
    orch_id: i64,
    pandora_bin: Option<&Path>,
    base_path: Option<&str>,
) -> BTreeMap<String, String> {
    let mut env = BTreeMap::new();
    if let Ok(Some(orch)) = store.get_orchestrator(orch_id) {
        if let (Some(root_id), Ok(Some(worker))) =
            (orch.parent_id, store.get_worker_by_chat_orch(orch_id))
        {
            env.insert("PANDORA_ORCH_ID".into(), root_id.to_string());
            env.insert("PANDORA_ROLE".into(), "worker".into());
            env.insert("PANDORA_WORKER_ID".into(), worker.id.to_string());
            if let Some(task_id) = worker.task_id {
                env.insert("PANDORA_TASK_ID".into(), task_id.to_string());
            }
            crate::cli_env::apply_pandora_cli_env(&mut env, pandora_bin, base_path);
            return env;
        }
    }
    env.insert("PANDORA_ORCH_ID".into(), orch_id.to_string());
    env.insert("PANDORA_ROLE".into(), "orchestrator".into());
    crate::cli_env::apply_pandora_cli_env(&mut env, pandora_bin, base_path);
    env
}

fn build_command(
    bin: &Path,
    args: &[String],
    cwd: &Path,
    env_map: &BTreeMap<String, String>,
) -> Command {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .current_dir(cwd)
        .envs(env_map)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

#[cfg(test)]
mod tests {
    use super::{build_session_env, build_session_env_with_cli};
    use crate::store::orchestrator::NewOrchestrator;
    use crate::store::Store;

    fn orch_input<'a>(project_id: i64, number: i64, slug: &'a str) -> NewOrchestrator<'a> {
        NewOrchestrator {
            project_id,
            number,
            slug: Some(slug),
            agent: "claude",
            worktree_path: None,
            branch: None,
        }
    }

    fn setup_store_with_root() -> (Store, i64, i64) {
        let store = Store::open_in_memory().unwrap();
        let proj = store.insert_project("/tmp/repo", "repo").unwrap();
        let root = store
            .insert_orchestrator(orch_input(proj.id, 1, "root"))
            .unwrap();
        (store, proj.id, root.id)
    }

    #[test]
    fn build_session_env_root() {
        let (store, _, root_id) = setup_store_with_root();
        let env = build_session_env(&store, root_id);
        assert_eq!(env.get("PANDORA_ORCH_ID"), Some(&root_id.to_string()));
        assert_eq!(
            env.get("PANDORA_ROLE").map(String::as_str),
            Some("orchestrator")
        );
        assert!(!env.contains_key("PANDORA_WORKER_ID"));
        assert!(!env.contains_key("PANDORA_TASK_ID"));
    }

    #[test]
    fn build_session_env_child_without_worker() {
        let (store, proj_id, root_id) = setup_store_with_root();
        let child = store
            .insert_orchestrator_with_parent(orch_input(proj_id, 2, "plain-child"), Some(root_id))
            .unwrap();
        let env = build_session_env(&store, child.id);
        assert_eq!(env.get("PANDORA_ORCH_ID"), Some(&child.id.to_string()));
        assert_eq!(
            env.get("PANDORA_ROLE").map(String::as_str),
            Some("orchestrator")
        );
        assert!(!env.contains_key("PANDORA_WORKER_ID"));
        assert!(!env.contains_key("PANDORA_TASK_ID"));
    }

    #[test]
    fn build_session_env_child_with_worker() {
        let (store, proj_id, root_id) = setup_store_with_root();
        let child = store
            .insert_orchestrator_with_parent(orch_input(proj_id, 2, "worker-child"), Some(root_id))
            .unwrap();
        let task = store
            .insert_task(root_id, "Task 1", "spec", Some("claude"), "on_going")
            .unwrap();
        let worker = store
            .insert_worker(root_id, Some(task.id), "claude", None, "running")
            .unwrap();
        store
            .update_worker_chat_orch(worker.id, Some(child.id))
            .unwrap();

        let env = build_session_env(&store, child.id);
        assert_eq!(env.get("PANDORA_ORCH_ID"), Some(&root_id.to_string()));
        assert_eq!(env.get("PANDORA_ROLE").map(String::as_str), Some("worker"));
        assert_eq!(env.get("PANDORA_WORKER_ID"), Some(&worker.id.to_string()));
        assert_eq!(env.get("PANDORA_TASK_ID"), Some(&task.id.to_string()));
    }

    #[test]
    fn build_session_env_prepends_pandora_cli_when_present() {
        let (store, _, root_id) = setup_store_with_root();
        let dir = crate::cli_env::tests::TempDir::new();
        let bin_name = if cfg!(windows) {
            "pandora.exe"
        } else {
            "pandora"
        };
        let bin = dir.0.join(bin_name);
        std::fs::write(&bin, b"").unwrap();

        let env = build_session_env_with_cli(&store, root_id, Some(&bin), Some("/usr/bin"));
        let path_val = env.get("PATH").unwrap();
        let first = std::env::split_paths(path_val).next().unwrap();
        assert_eq!(first, dir.0);
        assert_eq!(
            env.get("PANDORA_CLI").map(String::as_str),
            Some(bin.to_string_lossy().as_ref())
        );
    }

    #[test]
    fn codex_launch_args_ignore_bypass_flag() {
        let reg = crate::agents::Registry::builtin().unwrap();
        let codex = reg.get("codex").unwrap();
        let (off, sid_off) = super::resolve_launch_args(codex, None, None, false, None).unwrap();
        let (on, sid_on) = super::resolve_launch_args(codex, None, None, true, None).unwrap();
        assert_eq!(off, vec!["app-server"]);
        assert_eq!(on, vec!["app-server"]);
        assert!(sid_off.is_none());
        assert!(sid_on.is_none());
    }
}
