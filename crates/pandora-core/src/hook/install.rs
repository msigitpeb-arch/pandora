use std::path::{Path, PathBuf};

use serde::Serialize;

use super::install_state::{
    atomic_write, hook_state_dir, read_raw_bytes, read_written_hash, restore_original, sha256_hex,
    write_install_state,
};
use super::settings_json::{
    has_pandora_hook, inject_pandora_hooks, parse_settings_bytes, read_settings_or_empty,
    serialize_pretty, strip_pandora_hooks,
};
use crate::CoreError;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Preview {
    pub before: String,
    pub after: String,
    pub token: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct HookStatus {
    pub installed: bool,
    pub modified_since_install: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct UninstallResult {
    pub uninstalled: bool,
    pub restored_exact: bool,
}

pub fn claude_settings_path() -> Result<PathBuf, CoreError> {
    if let Some(val) = std::env::var_os("PANDORA_CLAUDE_SETTINGS") {
        if !val.is_empty() {
            return Ok(PathBuf::from(val));
        }
    }
    let home =
        dirs::home_dir().ok_or_else(|| CoreError::Env("cannot determine home directory".into()))?;
    Ok(home.join(".claude").join("settings.json"))
}

pub fn default_relay_cmd() -> Result<String, CoreError> {
    let exe = std::env::current_exe()?;
    Ok(format!("\"{}\" hook-relay claude", exe.display()))
}

pub fn preview(path: &Path, relay_cmd: &str) -> Result<Preview, CoreError> {
    let (before, mut root) = read_settings_or_empty(path)?;
    inject_pandora_hooks(&mut root, relay_cmd)?;
    let after = serialize_pretty(&root)?;
    let token = sha256_hex(after.as_bytes());
    Ok(Preview {
        before,
        after,
        token,
    })
}

pub fn install(
    path: &Path,
    relay_cmd: &str,
    token: &str,
    state_dir: &Path,
) -> Result<(), CoreError> {
    let hook_dir = hook_state_dir(state_dir);
    let (raw_bytes, existed) = read_uninstalled_raw(path, &hook_dir)?;
    let prev = preview(path, relay_cmd)?;
    if prev.token != token {
        return Err(CoreError::Invalid("settings changed since preview".into()));
    }
    write_install_state(&hook_dir, raw_bytes.as_deref(), existed, &prev.token)?;
    if let Err(err) = atomic_write(path, prev.after.as_bytes()) {
        let _ = std::fs::remove_dir_all(&hook_dir);
        return Err(err);
    }
    Ok(())
}

fn read_uninstalled_raw(
    path: &Path,
    hook_dir: &Path,
) -> Result<(Option<Vec<u8>>, bool), CoreError> {
    if hook_dir.join("written.sha256").exists() {
        return Err(CoreError::Invalid(
            "claude hook is already installed".into(),
        ));
    }
    let (raw_bytes, existed) = read_raw_bytes(path)?;
    if let Some(bytes) = &raw_bytes {
        let val = parse_settings_bytes(bytes)?;
        if has_pandora_hook(&val) {
            return Err(CoreError::Invalid(
                "claude hook is already installed".into(),
            ));
        }
    }
    Ok((raw_bytes, existed))
}

pub fn uninstall(path: &Path, state_dir: &Path) -> Result<UninstallResult, CoreError> {
    let hook_dir = hook_state_dir(state_dir);
    let Some(written_hash) = read_written_hash(&hook_dir)? else {
        return uninstall_without_state(path);
    };
    let (current, _) = read_raw_bytes(path)?;
    let exact = current
        .as_deref()
        .map(sha256_hex)
        .is_some_and(|h| h == written_hash);
    if exact {
        restore_original(path, &hook_dir)?;
    } else if let Some(bytes) = current {
        strip_and_write(path, &bytes)?;
    }
    let _ = std::fs::remove_dir_all(&hook_dir);
    Ok(UninstallResult {
        uninstalled: true,
        restored_exact: exact,
    })
}

pub fn status(path: &Path, state_dir: &Path) -> Result<HookStatus, CoreError> {
    let Some(written_hash) = read_written_hash(&hook_state_dir(state_dir))? else {
        return Ok(HookStatus {
            installed: false,
            modified_since_install: false,
        });
    };
    let (current, _) = read_raw_bytes(path)?;
    let matches = current
        .as_deref()
        .map(sha256_hex)
        .is_some_and(|h| h == written_hash);
    Ok(HookStatus {
        installed: true,
        modified_since_install: !matches,
    })
}

fn strip_and_write(path: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    let mut val = parse_settings_bytes(bytes)?;
    strip_pandora_hooks(&mut val);
    let out = serialize_pretty(&val)?;
    atomic_write(path, out.as_bytes())
}

fn uninstall_without_state(path: &Path) -> Result<UninstallResult, CoreError> {
    let (current, _) = read_raw_bytes(path)?;
    let Some(bytes) = current else {
        return Ok(UninstallResult {
            uninstalled: false,
            restored_exact: true,
        });
    };
    let val = parse_settings_bytes(&bytes)?;
    if !has_pandora_hook(&val) {
        return Ok(UninstallResult {
            uninstalled: false,
            restored_exact: true,
        });
    }
    strip_and_write(path, &bytes)?;
    Ok(UninstallResult {
        uninstalled: true,
        restored_exact: false,
    })
}

#[cfg(test)]
#[path = "install_tests.rs"]
mod tests;
