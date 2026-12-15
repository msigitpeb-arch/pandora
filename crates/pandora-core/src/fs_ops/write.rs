use std::fs::OpenOptions;
use std::io::ErrorKind;
use std::path::Path;

use serde::Serialize;

use super::guard::{guard_path, is_symlink_or_reparse};
use super::read::mtime_ms;
use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteFileResult {
    pub mtime_ms: u64,
    pub size: u64,
}

pub fn write_file(
    store: &Store,
    file_path: &Path,
    content: &str,
    expected_mtime_ms: Option<u64>,
) -> Result<WriteFileResult, CoreError> {
    let guarded = guard_path(store, file_path)?;
    if let Some(expected) = expected_mtime_ms {
        check_expected_mtime(&guarded.resolved, expected)?;
    }
    std::fs::write(&guarded.resolved, content.as_bytes())?;
    let meta = std::fs::metadata(&guarded.resolved)?;
    Ok(WriteFileResult {
        mtime_ms: mtime_ms(&meta),
        size: meta.len(),
    })
}

pub fn create_file(store: &Store, file_path: &Path) -> Result<(), CoreError> {
    let guarded = guard_path(store, file_path)?;
    if let Some(parent) = guarded.resolved.parent() {
        std::fs::create_dir_all(parent)?;
    }
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&guarded.resolved)?;
    Ok(())
}

pub fn create_dir(store: &Store, dir_path: &Path) -> Result<(), CoreError> {
    let guarded = guard_path(store, dir_path)?;
    std::fs::create_dir_all(&guarded.resolved)?;
    Ok(())
}

pub fn rename(store: &Store, old_path: &Path, new_path: &Path) -> Result<(), CoreError> {
    let old = guard_path(store, old_path)?;
    let new = guard_path(store, new_path)?;
    if old.is_root() || new.is_root() {
        return Err(CoreError::Invalid("cannot rename workspace root".into()));
    }
    if let Some(parent) = new.exact.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(&old.exact, &new.exact)?;
    Ok(())
}

pub fn delete(store: &Store, target_path: &Path, recursive: bool) -> Result<(), CoreError> {
    let guarded = guard_path(store, target_path)?;
    if guarded.is_root() {
        return Err(CoreError::Invalid("cannot delete workspace root".into()));
    }
    let meta = std::fs::symlink_metadata(&guarded.exact)?;
    if is_symlink_or_reparse(&meta) {
        if meta.is_dir() {
            std::fs::remove_dir(&guarded.exact)?;
        } else {
            std::fs::remove_file(&guarded.exact)?;
        }
        return Ok(());
    }
    if meta.is_dir() {
        if recursive {
            std::fs::remove_dir_all(&guarded.exact)?;
        } else {
            std::fs::remove_dir(&guarded.exact)?;
        }
    } else {
        std::fs::remove_file(&guarded.exact)?;
    }
    Ok(())
}

fn check_expected_mtime(path: &Path, expected: u64) -> Result<(), CoreError> {
    match std::fs::metadata(path) {
        Ok(meta) => {
            if mtime_ms(&meta) != expected {
                return Err(CoreError::Conflict("file changed on disk".into()));
            }
            Ok(())
        }
        Err(err) if err.kind() == ErrorKind::NotFound => {
            Err(CoreError::Conflict("file changed on disk".into()))
        }
        Err(err) => Err(err.into()),
    }
}
