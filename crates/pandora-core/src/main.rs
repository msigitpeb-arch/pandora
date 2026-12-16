#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

use std::process::ExitCode;

use pandora_core::{cli, log, login_env, paths, run, CoreError, Exit};

fn main() -> ExitCode {
    let cmd = match cli::parse_args() {
        Ok(Some(cmd)) => cmd,
        Ok(None) => return ExitCode::SUCCESS,
        Err(cli::UsageError) => {
            eprintln!("usage: pandora-core [--after-restart | --version | hook-relay <agent>]");
            return ExitCode::from(2);
        }
    };
    if matches!(cmd, cli::CliCommand::Run(_)) {
        login_env::apply();
    }
    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(rt) => rt,
        Err(err) => {
            eprintln!("pandora-core: runtime gagal dibuat: {err}");
            return ExitCode::from(1);
        }
    };
    runtime.block_on(async_main(cmd))
}

async fn async_main(cmd: cli::CliCommand) -> ExitCode {
    let opts = match cmd {
        cli::CliCommand::Run(opts) => opts,
        cli::CliCommand::HookRelay { agent } => {
            pandora_core::hook::relay::run(&agent).await;
            return ExitCode::SUCCESS;
        }
    };
    let _guard = match paths::data_dir().and_then(|dir| log::init(&dir)) {
        Ok(guard) => Some(guard),
        Err(err) => {
            eprintln!("pandora-core: log tidak aktif: {err}");
            None
        }
    };
    exit_code(run(opts).await)
}

fn exit_code(result: Result<Exit, CoreError>) -> ExitCode {
    match result {
        Ok(Exit::Shutdown) => ExitCode::SUCCESS,
        Ok(Exit::Restart) => match cli::spawn_restarted() {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!("pandora-core restart failed: {err}");
                ExitCode::from(1)
            }
        },
        Err(CoreError::AlreadyRunning) => {
            eprintln!("pandora-core sudah berjalan");
            ExitCode::from(3)
        }
        Err(err) => {
            eprintln!("pandora-core error: {err}");
            ExitCode::from(1)
        }
    }
}
