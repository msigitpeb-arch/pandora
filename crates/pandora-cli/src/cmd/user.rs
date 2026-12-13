use pandora_proto::Message;
use serde_json::json;

use super::render;
use crate::cli::{AgentCmd, NotificationsCmd, OrchCmd, PaneCmd, ProjectCmd, TopCmd};
use crate::client::{call, connect_and_subscribe, CliError};
use crate::output::{self, str_field};

pub async fn run(cmd: TopCmd, json: bool) -> Result<(), CliError> {
    match cmd {
        TopCmd::Status => {
            let val = call("status", json!({})).await?;
            render(json, &val, output::print_status)
        }
        TopCmd::Restart => {
            let val = call("restart", json!({})).await?;
            render(json, &val, |_| output::print_ok("restarting"))
        }
        TopCmd::Project { cmd } => run_project(cmd, json).await,
        TopCmd::Orch { cmd } => run_orch(cmd, json).await,
        TopCmd::Agent { cmd } => run_agent(cmd, json).await,
        TopCmd::Pane { cmd } => run_pane(cmd, json).await,
        TopCmd::Events { topics, orch } => run_events(&topics, orch).await,
        TopCmd::Notifications { all, cmd } => run_notifications(all, cmd, json).await,
        _ => Err(CliError::Usage("invalid command".into())),
    }
}

async fn run_project(cmd: ProjectCmd, json: bool) -> Result<(), CliError> {
    match cmd {
        ProjectCmd::Add { path, name } => {
            let val = call("project.add", json!({ "path": path, "name": name })).await?;
            render(json, &val, |v| {
                println!("project {} ({})", str_field(v, "id"), str_field(v, "name"));
            })
        }
        ProjectCmd::List => {
            let val = call("project.list", json!({})).await?;
            render(json, &val, output::print_projects)
        }
    }
}

async fn run_orch(cmd: OrchCmd, json: bool) -> Result<(), CliError> {
    match cmd {
        OrchCmd::New {
            project_id,
            agent,
            slug,
            base,
            start,
        } => {
            let title = slug.unwrap_or_else(|| "orch".to_owned());
            let val = call(
                "orch.create",
                json!({
                    "project_id": project_id,
                    "agent": agent,
                    "title": title,
                    "base": base,
                    "start": start,
                }),
            )
            .await?;
            render(json, &val, |v| {
                println!(
                    "orch {} ({}, pane={})",
                    str_field(v, "id"),
                    str_field(v, "branch"),
                    str_field(v, "pane_id")
                );
            })
        }
        OrchCmd::List { project_id } => {
            let val = call("orch.list", json!({ "project_id": project_id })).await?;
            render(json, &val, output::print_orchs)
        }
        OrchCmd::SwitchAgent {
            orch_id,
            agent,
            timeout,
        } => {
            let mut params = json!({ "orchestrator_id": orch_id, "agent": agent });
            if let Some(secs) = timeout {
                params["timeout_secs"] = json!(secs);
            }
            let val = call("orch.switch_agent", params).await?;
            render(json, &val, |v| {
                println!("switch: {}", str_field(v, "state"));
            })
        }
    }
}

async fn run_agent(cmd: AgentCmd, json: bool) -> Result<(), CliError> {
    match cmd {
        AgentCmd::List => {
            let val = call("agent.list", json!({})).await?;
            render(json, &val, output::print_agents)
        }
        AgentCmd::Start {
            agent,
            cwd,
            model,
            effort,
        } => {
            let val = call(
                "agent.start",
                json!({
                    "agent": agent,
                    "cwd": cwd,
                    "model": model,
                    "effort": effort,
                }),
            )
            .await?;
            render(json, &val, |v| {
                println!("pane {}", str_field(v, "pane_id"));
            })
        }
    }
}

async fn run_pane(cmd: PaneCmd, json: bool) -> Result<(), CliError> {
    match cmd {
        PaneCmd::List => {
            let val = call("pane.list", json!({})).await?;
            render(json, &val, output::print_panes)
        }
        PaneCmd::Read { pane_id } => {
            let val = call("pane.screen", json!({ "id": pane_id })).await?;
            render(json, &val, output::print_screen)
        }
        PaneCmd::Send {
            pane_id,
            text,
            enter,
        } => {
            let data = if enter { format!("{text}\r") } else { text };
            let val = call("pane.write", json!({ "id": pane_id, "data": data })).await?;
            render(json, &val, |_| output::print_ok("sent"))
        }
    }
}

async fn run_events(topics: &[String], orch: Option<i64>) -> Result<(), CliError> {
    let mut conn = connect_and_subscribe(topics, orch).await?;
    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => break,
            msg = conn.recv() => match msg {
                Ok(Some(Message::Event(ev))) => {
                    let line = serde_json::to_string(&ev)
                        .map_err(|e| CliError::Core(e.to_string()))?;
                    println!("{line}");
                }
                Ok(Some(_)) => continue,
                Ok(None) => break,
                Err(err) => return Err(CliError::Core(err.to_string())),
            }
        }
    }
    Ok(())
}

async fn run_notifications(
    all: bool,
    cmd: Option<NotificationsCmd>,
    json: bool,
) -> Result<(), CliError> {
    match cmd {
        None => {
            let val = call("notification.list", json!({ "unread_only": !all })).await?;
            render(json, &val, output::print_notifications)
        }
        Some(NotificationsCmd::Read { ids }) => {
            let val = call("notification.mark_read", json!({ "ids": ids })).await?;
            render(json, &val, |v| {
                println!("updated {}", str_field(v, "updated"));
            })
        }
    }
}
