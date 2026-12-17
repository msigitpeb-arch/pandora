use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use pandora_proto::Connection;
use tokio::time::sleep;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const CONNECT_POLL_MS: u64 = 50;
const CONNECT_ATTEMPTS: usize = 100;

pub fn resolve_core_binary() -> Result<PathBuf, String> {
    if let Ok(env_bin) = std::env::var("PANDORA_CORE_BIN") {
        let p = PathBuf::from(env_bin);
        if p.is_file() {
            return Ok(p);
        }
    }
    if let Some(p) = sibling_core_binary() {
        return Ok(p);
    }
    if cfg!(debug_assertions) {
        if let Ok(p) = which::which(core_exe_name()) {
            return Ok(p);
        }
    }
    if let Some(p) = dev_target_binary() {
        return Ok(p);
    }
    Err("binary pandora-core tidak ditemukan".into())
}

fn core_exe_name() -> &'static str {
    if cfg!(windows) {
        "pandora-core.exe"
    } else {
        "pandora-core"
    }
}

fn sibling_core_binary() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let direct = dir.join(core_exe_name());
    if direct.is_file() {
        return Some(direct);
    }
    let parent_bin = dir.parent()?.join(core_exe_name());
    parent_bin.is_file().then_some(parent_bin)
}

fn dev_target_binary() -> Option<PathBuf> {
    if !cfg!(debug_assertions) {
        return None;
    }
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent()?.parent()?;
    let candidate = root.join("target").join("debug").join(core_exe_name());
    candidate.is_file().then_some(candidate)
}

pub fn spawn_core_process(bin: &Path) -> Result<(), String> {
    let mut cmd = Command::new(bin);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.spawn()
        .map(|_| ())
        .map_err(|err| format!("gagal menjalankan pandora-core: {err}"))
}

pub async fn connect_or_start(endpoint: &str) -> Result<Connection, String> {
    if let Ok(conn) = pandora_proto::connect(endpoint).await {
        if let Some(matched) = crate::core_version::ensure_matching_core(conn, endpoint).await? {
            return Ok(matched);
        }
    }
    let bin = resolve_core_binary()?;
    spawn_core_process(&bin)?;
    wait_for_core(endpoint).await
}

pub async fn wait_for_core(endpoint: &str) -> Result<Connection, String> {
    for _ in 0..CONNECT_ATTEMPTS {
        if let Ok(conn) = pandora_proto::connect(endpoint).await {
            return Ok(conn);
        }
        sleep(Duration::from_millis(CONNECT_POLL_MS)).await;
    }
    Err("timeout menunggu pandora-core siap".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_core_exe_name_for_platform() {
        if cfg!(windows) {
            assert_eq!(core_exe_name(), "pandora-core.exe");
        } else {
            assert_eq!(core_exe_name(), "pandora-core");
        }
    }

    #[test]
    fn resolve_core_binary_prefers_env_if_file_exists() {
        let exe = std::env::current_exe().unwrap();
        std::env::set_var("PANDORA_CORE_BIN", &exe);
        let found = resolve_core_binary().unwrap();
        std::env::remove_var("PANDORA_CORE_BIN");
        assert_eq!(found, exe);
    }
}
