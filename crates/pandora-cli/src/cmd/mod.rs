pub mod agent_side;
pub mod user;

use serde_json::Value;

use crate::cli::{Cli, TopCmd};
use crate::client::CliError;
use crate::output;

pub async fn run(cli: Cli) -> Result<(), CliError> {
    let json = cli.json;
    match cli.command {
        TopCmd::Status
        | TopCmd::Restart
        | TopCmd::Project { .. }
        | TopCmd::Orch { .. }
        | TopCmd::Agent { .. }
        | TopCmd::Pane { .. }
        | TopCmd::Events { .. }
        | TopCmd::Notifications { .. } => user::run(cli.command, json).await,
        TopCmd::Task { .. }
        | TopCmd::Worker { .. }
        | TopCmd::Inbox { .. }
        | TopCmd::Handoff { .. } => agent_side::run(cli.command, json).await,
    }
}

pub(crate) fn render<F>(json: bool, val: &Value, human: F) -> Result<(), CliError>
where
    F: FnOnce(&Value),
{
    if json {
        output::print_json(val)
    } else {
        human(val);
        Ok(())
    }
}
