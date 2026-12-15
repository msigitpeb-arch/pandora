use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use crate::CoreError;

pub const DEFAULT_DATA_DIR_NAME: &str = "app.pandora.desktop";

pub fn default_data_dir(base: &Path) -> PathBuf {
    base.join(DEFAULT_DATA_DIR_NAME)
}

pub fn resolve_data_dir(
    pandora_home: Option<&OsStr>,
    local_data_dir: Option<PathBuf>,
) -> Result<PathBuf, CoreError> {
    match pandora_home {
        Some(val) if !val.is_empty() => Ok(PathBuf::from(val)),
        _ => local_data_dir
            .map(|base| default_data_dir(&base))
            .ok_or_else(|| CoreError::Env("cannot determine local data directory".into())),
    }
}

pub fn data_dir() -> Result<PathBuf, CoreError> {
    let home = std::env::var_os("PANDORA_HOME");
    let dir = resolve_data_dir(home.as_deref(), dirs::data_local_dir())?;
    std::fs::create_dir_all(&dir)?;
    std::fs::create_dir_all(dir.join("logs"))?;
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_data_dir_uses_app_identifier() {
        let base = Path::new("local-data-root");
        let dir = default_data_dir(base);
        assert_eq!(dir.file_name(), Some(OsStr::new("app.pandora.desktop")));
        assert_eq!(dir, base.join(DEFAULT_DATA_DIR_NAME));
    }

    #[test]
    fn resolve_data_dir_uses_default_when_pandora_home_unset_or_empty() {
        let base = PathBuf::from("local-data-root");
        let unset = resolve_data_dir(None, Some(base.clone())).unwrap();
        assert!(unset.ends_with("app.pandora.desktop"));

        let empty = resolve_data_dir(Some(OsStr::new("")), Some(base)).unwrap();
        assert!(empty.ends_with("app.pandora.desktop"));
    }

    #[test]
    fn resolve_data_dir_prefers_non_empty_pandora_home() {
        let base = PathBuf::from("local-data-root");
        let custom = resolve_data_dir(Some(OsStr::new("custom-home")), Some(base)).unwrap();
        assert_eq!(custom, PathBuf::from("custom-home"));
    }

    #[test]
    fn resolve_data_dir_errors_when_local_data_dir_missing() {
        let err = resolve_data_dir(None, None).unwrap_err();
        assert!(matches!(err, CoreError::Env(_)));
    }
}
