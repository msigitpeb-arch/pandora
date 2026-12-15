use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::Serialize;

use super::guard::{guard_dir, guard_path, is_symlink_or_reparse};
use crate::store::Store;
use crate::CoreError;

pub const MAX_READ_BYTES: u64 = 10 * 1024 * 1024;
pub const BINARY_PROBE_BYTES: usize = 8192;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub is_directory: bool,
    pub is_symlink: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileResult {
    pub content: String,
    pub is_binary: bool,
    pub too_large: bool,
    pub size: u64,
    pub mtime_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatResult {
    pub size: u64,
    pub is_directory: bool,
    pub is_file: bool,
    pub is_symlink: bool,
    pub mtime_ms: u64,
}

pub fn read_dir(store: &Store, dir_path: &Path) -> Result<Vec<DirEntry>, CoreError> {
    let guarded = guard_dir(store, dir_path)?;
    let mut entries = Vec::new();
    for item in std::fs::read_dir(&guarded.resolved)? {
        let item = item?;
        let ft = item.file_type()?;
        let is_symlink = ft.is_symlink();
        let is_directory = if is_symlink {
            std::fs::metadata(item.path()).is_ok_and(|m| m.is_dir())
        } else {
            ft.is_dir()
        };
        entries.push(DirEntry {
            name: item.file_name().to_string_lossy().into_owned(),
            is_directory,
            is_symlink,
        });
    }
    entries.sort_by(|a, b| {
        b.is_directory
            .cmp(&a.is_directory)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(entries)
}

pub fn read_file(store: &Store, file_path: &Path) -> Result<ReadFileResult, CoreError> {
    let guarded = guard_path(store, file_path)?;
    let meta = std::fs::metadata(&guarded.resolved)?;
    if !meta.is_file() {
        return Err(CoreError::Invalid("path is not a file".into()));
    }
    let size = meta.len();
    let mtime = mtime_ms(&meta);
    if size > MAX_READ_BYTES {
        return Ok(ReadFileResult {
            content: String::new(),
            is_binary: true,
            too_large: true,
            size,
            mtime_ms: mtime,
        });
    }
    let bytes = std::fs::read(&guarded.resolved)?;
    Ok(decode_file_bytes(bytes, size, mtime))
}

pub fn stat(store: &Store, file_path: &Path) -> Result<StatResult, CoreError> {
    let guarded = guard_path(store, file_path)?;
    let link_meta = std::fs::symlink_metadata(&guarded.exact)?;
    let is_symlink = is_symlink_or_reparse(&link_meta);
    let target_meta = if is_symlink {
        std::fs::metadata(&guarded.resolved).unwrap_or(link_meta)
    } else {
        link_meta
    };
    Ok(StatResult {
        size: target_meta.len(),
        is_directory: target_meta.is_dir(),
        is_file: target_meta.is_file(),
        is_symlink,
        mtime_ms: mtime_ms(&target_meta),
    })
}

pub fn exists(store: &Store, paths: &[String]) -> Result<Vec<bool>, CoreError> {
    let mut out = Vec::with_capacity(paths.len());
    for p in paths {
        let guarded = guard_path(store, Path::new(p))?;
        out.push(std::fs::symlink_metadata(&guarded.exact).is_ok());
    }
    Ok(out)
}

pub fn is_binary_bytes(bytes: &[u8]) -> bool {
    let probe_len = bytes.len().min(BINARY_PROBE_BYTES);
    bytes[..probe_len].contains(&0)
}

pub fn mtime_ms(meta: &std::fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

fn decode_file_bytes(bytes: Vec<u8>, size: u64, mtime: u64) -> ReadFileResult {
    if is_binary_bytes(&bytes) {
        return ReadFileResult {
            content: String::new(),
            is_binary: true,
            too_large: false,
            size,
            mtime_ms: mtime,
        };
    }
    match String::from_utf8(bytes) {
        Ok(content) => ReadFileResult {
            content,
            is_binary: false,
            too_large: false,
            size,
            mtime_ms: mtime,
        },
        Err(_) => ReadFileResult {
            content: String::new(),
            is_binary: true,
            too_large: false,
            size,
            mtime_ms: mtime,
        },
    }
}
