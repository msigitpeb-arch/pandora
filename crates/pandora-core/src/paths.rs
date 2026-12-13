use std::path::PathBuf;

use crate::CoreError;

pub fn data_dir() -> Result<PathBuf, CoreError> {
    let dir = match std::env::var_os("PANDORA_HOME") {
        Some(val) if !val.is_empty() => PathBuf::from(val),
        _ => dirs::data_local_dir()
            .ok_or_else(|| CoreError::Env("cannot determine local data directory".into()))?
            .join("Pandora"),
    };
    std::fs::create_dir_all(&dir)?;
    std::fs::create_dir_all(dir.join("logs"))?;
    Ok(dir)
}
