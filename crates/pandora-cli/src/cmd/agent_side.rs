use std::path::PathBuf;

use serde_json::{json, Value};

use super::render;
use crate::cli::{HandoffCmd, InboxCmd, TaskCmd, TopCmd, WorkerCmd};
use crate::client::{call, CliError};
use crate::output::{self, str_field};

pub async fn run(cmd: TopCmd, json: bool) -> Result<(), CliError> {
    match cmd {
        TopCmd::Task { cmd } => run_task(cmd, json).await,
        TopCmd::Worker { cmd } => run_worker(cmd, json).await,
        TopCmd::Inbox { cmd } => run_inbox(cmd, json).await,
        TopCmd::Handoff { cmd } => run_handoff(cmd, json).await,
        _ => Err(CliError::Usage("invalid command".into())),
    }
}

fn resolve_id(flag: Option<i64>, env_name: &str) -> Result<i64, CliError> {
    if let Some(id) = flag {
        return Ok(id);
    }
    let raw = std::env::var(env_name)
        .map_err(|_| CliError::Usage("jalankan dari pane Pandora".into()))?;
    if raw.trim().is_empty() {
        return Err(CliError::Usage("jalankan dari pane Pandora".into()));
    }
    raw.trim()
        .parse::<i64>()
        .map_err(|_| CliError::Usage(format!("{env_name} tidak valid")))
}

fn resolve_spec(spec: Option<String>, spec_file: Option<PathBuf>) -> Result<String, CliError> {
    if let Some(text) = spec {
        return Ok(text);
    }
    if let Some(path) = spec_file {
        return std::fs::read_to_string(&path)
            .map_err(|e| CliError::Core(format!("gagal baca {}: {e}", path.display())));
    }
    Ok(String::new())
}

async fn run_task(cmd: TaskCmd, json: bool) -> Result<(), CliError> {
    match cmd {
        TaskCmd::Create {
            title,
            spec,
            spec_file,
            agent,
            orch,
        } => {
            let orch_id = resolve_id(orch, "PANDORA_ORCH_ID")?;
            let spec_text = resolve_spec(spec, spec_file)?;
            let val = call(
                "task.create",
                json!({
                    "orchestrator_id": orch_id,
                    "title": title,
                    "spec": spec_text,
                    "agent": agent,
                }),
            )
            .await?;
            render(json, &val, |v| {
                println!("task {} ({})", str_field(v, "id"), str_field(v, "status"));
            })
        }
        TaskCmd::List { orch } => {
            let orch_id = resolve_id(orch, "PANDORA_ORCH_ID")?;
            let val = call("task.list", json!({ "orchestrator_id": orch_id })).await?;
            render(json, &val, output::print_tasks)
        }
        TaskCmd::Dispatch {
            task_id,
            agent,
            open_in,
        } => {
            let val = call(
                "task.dispatch",
                json!({ "task_id": task_id, "agent": agent, "open_in": open_in }),
            )
            .await?;
            render(json, &val, |v| {
                println!(
                    "dispatched worker={} pane={}",
                    v["worker"]["id"],
                    str_field(v, "pane_id")
                );
            })
        }
    }
}

async fn run_worker(cmd: WorkerCmd, json: bool) -> Result<(), CliError> {
    let (worker, kind, body) = match cmd {
        WorkerCmd::Done { summary, worker } => (worker, "worker_done", summary),
        WorkerCmd::Ask { question, worker } => (worker, "question", question),
        WorkerCmd::Status { text, worker } => (worker, "status", text),
        WorkerCmd::Escalate { text, worker } => (worker, "escalation", text),
    };
    let worker_id = resolve_id(worker, "PANDORA_WORKER_ID")?;
    let val = call(
        "inbox.post",
        json!({ "worker_id": worker_id, "kind": kind, "body": body }),
    )
    .await?;
    render(json, &val, |v| {
        println!("posted {} (id={})", kind, str_field(v, "id"));
    })
}

async fn run_inbox(cmd: InboxCmd, json: bool) -> Result<(), CliError> {
    let InboxCmd::Check { all, orch } = cmd;
    let orch_id = resolve_id(orch, "PANDORA_ORCH_ID")?;
    let val = call(
        "inbox.list",
        json!({ "orchestrator_id": orch_id, "unread_only": !all }),
    )
    .await?;
    let unread_ids = collect_unread_ids(&val);
    if !unread_ids.is_empty() {
        let _ = call("inbox.mark_read", json!({ "ids": unread_ids })).await?;
    }
    render(json, &val, output::print_inbox)
}

fn collect_unread_ids(val: &Value) -> Vec<i64> {
    val.as_array()
        .map(|arr| {
            arr.iter()
                .filter(|m| !m.get("read").and_then(|r| r.as_bool()).unwrap_or(false))
                .filter_map(|m| m.get("id").and_then(|id| id.as_i64()))
                .collect()
        })
        .unwrap_or_default()
}

async fn run_handoff(cmd: HandoffCmd, json: bool) -> Result<(), CliError> {
    let HandoffCmd::Done { orch } = cmd;
    let orch_id = resolve_id(orch, "PANDORA_ORCH_ID")?;
    let val = call("orch.handoff_ready", json!({ "orchestrator_id": orch_id })).await?;
    render(json, &val, |_| output::print_ok("handoff ready"))
}
