use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::Path;

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize};
use tokio::sync::broadcast;

use super::manager::{PaneEntry, SpawnSpec};
use super::pane::{PaneInfo, PaneStatus};
use super::ring::{default_capacity, RingBuffer};
use crate::CoreError;

const OUTPUT_BROADCAST_CAP: usize = 256;

pub(super) type MasterIo = (Box<dyn Read + Send>, Box<dyn Write + Send>);

pub(super) fn master_io(master: &dyn MasterPty) -> Result<MasterIo, CoreError> {
    let reader = master
        .try_clone_reader()
        .map_err(|e| CoreError::Pty(e.to_string()))?;
    let writer = master
        .take_writer()
        .map_err(|e| CoreError::Pty(e.to_string()))?;
    Ok((reader, writer))
}

pub(super) fn pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

pub(super) fn build_child_env(
    overrides: &BTreeMap<String, String>,
) -> Result<BTreeMap<String, String>, CoreError> {
    let pandora_bin = crate::cli_env::pandora_cli_path();
    build_child_env_with_cli(overrides, pandora_bin.as_deref())
}

fn build_child_env_with_cli(
    overrides: &BTreeMap<String, String>,
    pandora_bin: Option<&Path>,
) -> Result<BTreeMap<String, String>, CoreError> {
    let mut env = crate::env::fresh_env()?;
    #[cfg(unix)]
    {
        env.entry("TERM".into())
            .or_insert_with(|| "xterm-256color".into());
        env.entry("COLORTERM".into())
            .or_insert_with(|| "truecolor".into());
    }
    for (key, val) in overrides {
        #[cfg(windows)]
        if let Some(prev) = env.keys().find(|k| k.eq_ignore_ascii_case(key)).cloned() {
            env.remove(&prev);
        }
        env.insert(key.clone(), val.clone());
    }
    crate::cli_env::apply_pandora_cli_env(&mut env, pandora_bin, None);
    Ok(env)
}

pub(super) fn build_pane_entry(
    id: u64,
    spec: SpawnSpec,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
) -> PaneEntry {
    let (output_tx, _) = broadcast::channel(OUTPUT_BROADCAST_CAP);
    let screen = vt100::Parser::new(spec.rows, spec.cols, 0);
    PaneEntry {
        info: PaneInfo {
            id,
            command: spec.command,
            args: spec.args,
            cwd: spec.cwd,
            cols: spec.cols,
            rows: spec.rows,
            status: PaneStatus::Running,
        },
        scrollback: RingBuffer::new(default_capacity()),
        screen,
        output_tx,
        master,
        writer,
        killer,
        input_seen: false,
        #[cfg(windows)]
        dsr_answered: false,
    }
}

pub(super) fn build_command(spec: &SpawnSpec) -> Result<CommandBuilder, CoreError> {
    let env = build_child_env(&spec.env_overrides)?;
    let mut cmd = CommandBuilder::new(&spec.command);
    cmd.args(&spec.args);
    cmd.cwd(&spec.cwd);
    cmd.env_clear();
    for (key, val) in &env {
        cmd.env(key, val);
    }
    Ok(cmd)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_child_env_prepends_pandora_cli_case_insensitively() {
        let dir = crate::cli_env::tests::TempDir::new();
        let bin_name = if cfg!(windows) {
            "pandora.exe"
        } else {
            "pandora"
        };
        let bin = dir.0.join(bin_name);
        std::fs::write(&bin, b"").unwrap();

        let env = build_child_env_with_cli(&BTreeMap::new(), Some(&bin)).unwrap();
        let path_keys: Vec<&String> = env
            .keys()
            .filter(|k| k.eq_ignore_ascii_case("PATH"))
            .collect();
        assert_eq!(path_keys.len(), 1);
        let first = std::env::split_paths(&env[path_keys[0]]).next().unwrap();
        assert_eq!(first, dir.0);
        assert_eq!(
            env.get("PANDORA_CLI").map(String::as_str),
            Some(bin.to_string_lossy().as_ref())
        );
    }
}
