use std::process::{Command, Stdio};

use crate::RunOptions;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UsageError;

pub fn parse_args() -> Result<Option<RunOptions>, UsageError> {
    parse_args_from(std::env::args().skip(1))
}

fn parse_args_from<I>(mut args: I) -> Result<Option<RunOptions>, UsageError>
where
    I: Iterator<Item = String>,
{
    match args.next().as_deref() {
        None => Ok(Some(RunOptions {
            after_restart: false,
        })),
        Some("--after-restart") if args.next().is_none() => Ok(Some(RunOptions {
            after_restart: true,
        })),
        Some("--version") if args.next().is_none() => {
            println!("pandora-core {}", env!("CARGO_PKG_VERSION"));
            Ok(None)
        }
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
        let default = parse_args_from(args(&[])).unwrap().unwrap();
        assert!(!default.after_restart);

        let restart = parse_args_from(args(&["--after-restart"]))
            .unwrap()
            .unwrap();
        assert!(restart.after_restart);

        assert!(parse_args_from(args(&["--version"])).unwrap().is_none());
        assert!(parse_args_from(args(&["--unknown"])).is_err());
        assert!(parse_args_from(args(&["--after-restart", "extra"])).is_err());
    }
}
