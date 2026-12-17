//! Detects a CLI sign-in change by the modification time of its login and
//! settings files. Only file metadata is read, never the contents: the
//! account-safety rules (AGENTS.md §1) forbid reading credentials.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// Files whose mtime changes when the user signs in, signs out or switches account
/// (same files Orca stamps for its model catalogs).
fn login_files(agent_id: &str, home: &Path, env: &dyn Fn(&str) -> Option<String>) -> Vec<PathBuf> {
    let dir_or = |var: &str, fallback: PathBuf| env(var).map(PathBuf::from).unwrap_or(fallback);
    match agent_id {
        "agy" => vec![
            home.join(".gemini/antigravity-cli/settings.json"),
            home.join(".gemini/config/config.json"),
        ],
        "codex" => vec![dir_or("CODEX_HOME", home.join(".codex")).join("auth.json")],
        "claude" => {
            vec![dir_or("CLAUDE_CONFIG_DIR", home.join(".claude")).join(".credentials.json")]
        }
        "opencode" => vec![dir_or("XDG_DATA_HOME", home.join(".local/share"))
            .join("opencode")
            .join("auth.json")],
        _ => Vec::new(),
    }
}

/// Latest mtime (unix seconds) of the agent's login files, or `None` when none exist.
pub fn login_stamp(agent_id: &str) -> Option<u64> {
    let home = dirs::home_dir()?;
    let files = login_files(agent_id, &home, &|var| std::env::var(var).ok());
    stamp_of(&files)
}

fn stamp_of(files: &[PathBuf]) -> Option<u64> {
    files
        .iter()
        .filter_map(|path| std::fs::metadata(path).ok()?.modified().ok())
        .filter_map(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .max()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn env_overrides_default_login_dirs() {
        let home = Path::new("/home/u");
        let env = |var: &str| (var == "CODEX_HOME").then(|| "/custom/codex".to_owned());
        assert_eq!(
            login_files("codex", home, &env),
            vec![PathBuf::from("/custom/codex/auth.json")]
        );
        assert_eq!(
            login_files("claude", home, &env),
            vec![home.join(".claude").join(".credentials.json")]
        );
        assert!(login_files("gemini", home, &env).is_empty());
    }

    #[test]
    fn stamp_is_latest_existing_file_and_none_without_files() {
        let dir = std::env::temp_dir().join(format!("pandora-login-stamp-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("auth.json");
        std::fs::write(&file, b"{}").unwrap();
        let missing = dir.join("missing.json");
        assert!(stamp_of(&[missing.clone(), file]).is_some());
        assert_eq!(stamp_of(&[missing]), None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
