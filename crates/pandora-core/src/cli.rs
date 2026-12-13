use std::process::{Command, Stdio};

use crate::RunOptions;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UsageError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CliCommand {
    Run(RunOptions),
    HookRelay { agent: String },
}

pub fn parse_args() -> Result<Option<CliCommand>, UsageError> {
    parse_args_from(std::env::args().skip(1))
}

fn parse_args_from<I>(mut args: I) -> Result<Option<CliCommand>, UsageError>
where
    I: Iterator<Item = String>,
{
    match args.next().as_deref() {
        None => Ok(Some(CliCommand::Run(RunOptions {
            after_restart: false,
        }))),
        Some("--after-restart") if args.next().is_none() => Ok(Some(CliCommand::Run(RunOptions {
            after_restart: true,
        }))),
        Some("--version") if args.next().is_none() => {
            println!("pandora-core {}", env!("CARGO_PKG_VERSION"));
            Ok(None)
        }
        Some("hook-relay") => match args.next() {
            Some(agent) if !agent.is_empty() && args.next().is_none() => {
                Ok(Some(CliCommand::HookRelay { agent }))
            }
            _ => Err(UsageError),
        },
        _ => Err(UsageError),
    }
}

pub fn spawn_restarted() -> std::io::Result<()> {
    let exe = std::env::current_exe()?;
    let mut cmd = Command::new(exe);
    cmd.arg("--after-restart")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    cmd.spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(items: &[&str]) -> impl Iterator<Item = String> {
        items
            .iter()
            .map(|s| (*s).to_string())
            .collect::<Vec<_>>()
            .into_iter()
    }

    #[test]
    fn parse_args_variants() {
        assert_eq!(
            parse_args_from(args(&[])).unwrap(),
            Some(CliCommand::Run(RunOptions {
                after_restart: false
            }))
        );
        assert_eq!(
            parse_args_from(args(&["--after-restart"])).unwrap(),
            Some(CliCommand::Run(RunOptions {
                after_restart: true
            }))
        );
        assert_eq!(
            parse_args_from(args(&["hook-relay", "claude"])).unwrap(),
            Some(CliCommand::HookRelay {
                agent: "claude".into()
            })
        );

        assert!(parse_args_from(args(&["--version"])).unwrap().is_none());
        assert!(parse_args_from(args(&["--unknown"])).is_err());
        assert!(parse_args_from(args(&["--after-restart", "extra"])).is_err());
        assert!(parse_args_from(args(&["hook-relay"])).is_err());
        assert!(parse_args_from(args(&["hook-relay", "claude", "extra"])).is_err());
    }
}
