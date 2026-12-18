use std::path::PathBuf;

use clap::{Parser, Subcommand};

#[derive(Debug, Parser)]
#[command(name = "pandora", version, about = "Pandora CLI")]
pub struct Cli {
    #[arg(long, global = true)]
    pub json: bool,

    #[command(subcommand)]
    pub command: TopCmd,
}

#[derive(Debug, Subcommand)]
pub enum TopCmd {
    Status,
    Restart,
    Project {
        #[command(subcommand)]
        cmd: ProjectCmd,
    },
    Orch {
        #[command(subcommand)]
        cmd: OrchCmd,
    },
    Agent {
        #[command(subcommand)]
        cmd: AgentCmd,
    },
    Pane {
        #[command(subcommand)]
        cmd: PaneCmd,
    },
    Task {
        #[command(subcommand)]
        cmd: TaskCmd,
    },
    Worker {
        #[command(subcommand)]
        cmd: WorkerCmd,
    },
    Inbox {
        #[command(subcommand)]
        cmd: InboxCmd,
    },
    Handoff {
        #[command(subcommand)]
        cmd: HandoffCmd,
    },
    Events {
        #[arg(long = "topic")]
        topics: Vec<String>,
        #[arg(long)]
        orch: Option<i64>,
    },
    Notifications {
        #[arg(long)]
        all: bool,
        #[command(subcommand)]
        cmd: Option<NotificationsCmd>,
    },
}

#[derive(Debug, Subcommand)]
pub enum NotificationsCmd {
    Read {
        #[arg(required = true)]
        ids: Vec<i64>,
    },
}

#[derive(Debug, Subcommand)]
pub enum ProjectCmd {
    Add {
        path: PathBuf,
        #[arg(long)]
        name: Option<String>,
    },
    List,
}

#[derive(Debug, Subcommand)]
pub enum OrchCmd {
    New {
        project_id: i64,
        #[arg(long)]
        agent: String,
        #[arg(long)]
        slug: Option<String>,
        #[arg(long)]
        base: Option<String>,
        #[arg(long)]
        start: bool,
    },
    List {
        project_id: i64,
    },
    SwitchAgent {
        orch_id: i64,
        agent: String,
        #[arg(long)]
        timeout: Option<u64>,
    },
}

#[derive(Debug, Subcommand)]
pub enum AgentCmd {
    List,
    Start {
        agent: String,
        #[arg(long)]
        cwd: Option<PathBuf>,
        #[arg(long)]
        model: Option<String>,
        #[arg(long)]
        effort: Option<String>,
    },
}

#[derive(Debug, Subcommand)]
pub enum PaneCmd {
    List,
    Read {
        pane_id: u64,
    },
    Send {
        pane_id: u64,
        text: String,
        #[arg(long)]
        enter: bool,
    },
}

#[derive(Debug, Subcommand)]
pub enum TaskCmd {
    Create {
        title: String,
        #[arg(long, conflicts_with = "spec_file")]
        spec: Option<String>,
        #[arg(long)]
        spec_file: Option<PathBuf>,
        #[arg(long)]
        agent: Option<String>,
        #[arg(long)]
        orch: Option<i64>,
    },
    List {
        #[arg(long)]
        orch: Option<i64>,
    },
    Dispatch {
        task_id: i64,
        #[arg(long)]
        agent: Option<String>,
        #[arg(long, default_value = "terminal", value_parser = ["terminal", "chat"])]
        open_in: String,
    },
}

#[derive(Debug, Subcommand)]
pub enum WorkerCmd {
    Done {
        summary: String,
        #[arg(long)]
        worker: Option<i64>,
    },
    Ask {
        question: String,
        #[arg(long)]
        worker: Option<i64>,
    },
    Status {
        text: String,
        #[arg(long)]
        worker: Option<i64>,
    },
    Escalate {
        text: String,
        #[arg(long)]
        worker: Option<i64>,
    },
}

#[derive(Debug, Subcommand)]
pub enum InboxCmd {
    Check {
        #[arg(long)]
        all: bool,
        #[arg(long)]
        orch: Option<i64>,
    },
}

#[derive(Debug, Subcommand)]
pub enum HandoffCmd {
    Done {
        #[arg(long)]
        orch: Option<i64>,
    },
}
