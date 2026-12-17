use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[cfg(windows)]
const PANDORA_BIN: &str = "pandora.exe";
#[cfg(not(windows))]
const PANDORA_BIN: &str = "pandora";

pub fn find_pandora_in_dir(dir: &Path) -> Option<PathBuf> {
    let bin = dir.join(PANDORA_BIN);
    bin.is_file().then_some(bin)
}

pub fn pandora_cli_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    find_pandora_in_dir(dir)
}

pub fn prepend_path(existing: Option<&str>, dir: &Path) -> Option<String> {
    let mut entries = vec![dir.to_path_buf()];
    if let Some(raw) = existing {
        for entry in std::env::split_paths(raw) {
            if !entry.as_os_str().is_empty() && !same_path(&entry, dir) {
                entries.push(entry);
            }
        }
    }
    std::env::join_paths(entries)
        .ok()
        .map(|os| os.to_string_lossy().into_owned())
}

pub fn apply_pandora_cli_env(
    env: &mut BTreeMap<String, String>,
    pandora_bin: Option<&Path>,
    fallback_path: Option<&str>,
) {
    let Some(bin) = pandora_bin else {
        return;
    };
    insert_ci(env, "PANDORA_CLI", bin.to_string_lossy().into_owned());
    let Some(dir) = bin.parent() else {
        return;
    };
    let existing_key = env.keys().find(|k| k.eq_ignore_ascii_case("PATH")).cloned();
    let base_path = existing_key
        .as_ref()
        .and_then(|k| env.get(k))
        .map(String::as_str)
        .or(fallback_path);
    if let Some(joined) = prepend_path(base_path, dir) {
        let key = existing_key.unwrap_or_else(|| "PATH".to_owned());
        env.insert(key, joined);
    }
}

fn insert_ci(env: &mut BTreeMap<String, String>, key: &str, val: String) {
    #[cfg(windows)]
    if let Some(prev) = env.keys().find(|k| k.eq_ignore_ascii_case(key)).cloned() {
        env.remove(&prev);
    }
    env.insert(key.to_owned(), val);
}

fn same_path(a: &Path, b: &Path) -> bool {
    #[cfg(windows)]
    {
        let sa = a.to_string_lossy();
        let sb = b.to_string_lossy();
        sa.trim_end_matches(['\\', '/'])
            .eq_ignore_ascii_case(sb.trim_end_matches(['\\', '/']))
    }
    #[cfg(not(windows))]
    {
        a == b
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) struct TempDir(pub PathBuf);

    impl TempDir {
        pub(crate) fn new() -> Self {
            let path = std::env::temp_dir().join(format!("pandora_test_{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn find_pandora_checks_binary_presence() {
        let dir = TempDir::new();
        assert!(find_pandora_in_dir(&dir.0).is_none());

        let bin = dir.0.join(PANDORA_BIN);
        std::fs::write(&bin, b"").unwrap();
        assert_eq!(find_pandora_in_dir(&dir.0), Some(bin));
    }

    #[test]
    fn prepend_path_puts_dir_first_without_duplicates() {
        let dir = Path::new(if cfg!(windows) {
            r"C:\Pandora"
        } else {
            "/opt/pandora"
        });
        let other = Path::new(if cfg!(windows) {
            r"C:\Windows\System32"
        } else {
            "/usr/bin"
        });
        let existing = std::env::join_paths([other, dir])
            .unwrap()
            .to_string_lossy()
            .into_owned();

        let updated = prepend_path(Some(&existing), dir).unwrap();
        let parsed: Vec<PathBuf> = std::env::split_paths(&updated).collect();
        assert_eq!(parsed, vec![dir.to_path_buf(), other.to_path_buf()]);
    }

    #[test]
    fn apply_pandora_cli_env_noop_without_binary() {
        let mut env = BTreeMap::from([("Path".into(), "C:\\Windows".into())]);
        apply_pandora_cli_env(&mut env, None, None);
        assert_eq!(env.get("Path").map(String::as_str), Some("C:\\Windows"));
        assert!(!env.contains_key("PANDORA_CLI"));
    }

    #[test]
    fn apply_pandora_cli_env_updates_existing_ci_path_and_sets_cli() {
        let dir = TempDir::new();
        let bin = dir.0.join(PANDORA_BIN);
        std::fs::write(&bin, b"").unwrap();

        let mut env = BTreeMap::from([("Path".into(), "/usr/bin".into())]);
        apply_pandora_cli_env(&mut env, Some(&bin), None);

        assert!(!env.contains_key("PATH"));
        let path_val = env.get("Path").unwrap();
        let first = std::env::split_paths(path_val).next().unwrap();
        assert_eq!(first, dir.0);
        assert_eq!(
            env.get("PANDORA_CLI").map(String::as_str),
            Some(bin.to_string_lossy().as_ref())
        );
    }
}
