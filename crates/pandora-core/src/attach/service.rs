use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::convert::{docx_to_markdown, xlsx_to_csv};
use super::name::{safe_name, unique_path};
use super::sensitive::is_sensitive;
use crate::project::git::git;
use crate::CoreError;

const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;
const HEAD_BYTES: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttachmentInfo {
    pub original_name: String,
    pub stored_path: PathBuf,
    pub converted: Vec<PathBuf>,
    pub sensitive: Option<String>,
    pub warnings: Vec<String>,
}

pub fn add_attachment(
    worktree: &Path,
    src: &Path,
    allow_sensitive: bool,
) -> Result<AttachmentInfo, CoreError> {
    validate_source(src)?;
    let head = read_head(src)?;
    let sensitive = check_sensitivity(src, &head, allow_sensitive)?;
    ensure_git_exclude(worktree)?;

    let dest_dir = worktree.join(".pandora").join("lampiran");
    std::fs::create_dir_all(&dest_dir)?;
    let (original_name, stored_path) = store_copy(src, &dest_dir)?;

    let mut warnings = Vec::new();
    let converted = convert_if_supported(&stored_path, &dest_dir, &mut warnings);

    Ok(AttachmentInfo {
        original_name,
        stored_path,
        converted,
        sensitive,
        warnings,
    })
}

fn store_copy(src: &Path, dest_dir: &Path) -> Result<(String, PathBuf), CoreError> {
    let original_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("lampiran")
        .to_owned();
    let stored_path = unique_path(dest_dir, &safe_name(&original_name));
    std::fs::copy(src, &stored_path)?;
    Ok((original_name, stored_path))
}

fn validate_source(src: &Path) -> Result<(), CoreError> {
    let meta = std::fs::symlink_metadata(src)?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(CoreError::Invalid(
            "attachment must be a regular file".into(),
        ));
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err(CoreError::Invalid("attachment exceeds 50 MiB limit".into()));
    }
    Ok(())
}

fn read_head(src: &Path) -> Result<Vec<u8>, CoreError> {
    let file = File::open(src)?;
    let mut buf = Vec::with_capacity(HEAD_BYTES);
    file.take(HEAD_BYTES as u64).read_to_end(&mut buf)?;
    Ok(buf)
}

fn check_sensitivity(
    src: &Path,
    head: &[u8],
    allow_sensitive: bool,
) -> Result<Option<String>, CoreError> {
    match is_sensitive(src, head) {
        Some(reason) if !allow_sensitive => {
            Err(CoreError::Invalid(format!("sensitive file: {reason}")))
        }
        Some(reason) => Ok(Some(reason.to_owned())),
        None => Ok(None),
    }
}

fn ensure_git_exclude(worktree: &Path) -> Result<(), CoreError> {
    let raw = git(worktree, &["rev-parse", "--git-path", "info/exclude"])?;
    let exclude_path = if Path::new(&raw).is_absolute() {
        PathBuf::from(raw)
    } else {
        worktree.join(raw)
    };
    if let Some(parent) = exclude_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut content = if exclude_path.exists() {
        std::fs::read_to_string(&exclude_path)?
    } else {
        String::new()
    };
    if content.lines().any(|line| line.trim() == ".pandora/") {
        return Ok(());
    }
    if !content.is_empty() && !content.ends_with('\n') {
        content.push('\n');
    }
    content.push_str(".pandora/\n");
    std::fs::write(&exclude_path, content)?;
    Ok(())
}

fn convert_if_supported(
    stored_path: &Path,
    dest_dir: &Path,
    warnings: &mut Vec<String>,
) -> Vec<PathBuf> {
    let ext = stored_path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("docx") => convert_docx(stored_path, warnings),
        Some("xlsx") => convert_xlsx(stored_path, dest_dir, warnings),
        _ => Vec::new(),
    }
}

fn convert_docx(stored_path: &Path, warnings: &mut Vec<String>) -> Vec<PathBuf> {
    match docx_to_markdown(stored_path) {
        Ok(md) => {
            let out_path = stored_path.with_extension("md");
            match std::fs::write(&out_path, md) {
                Ok(()) => vec![out_path],
                Err(err) => {
                    warnings.push(format!("failed to write markdown: {err}"));
                    Vec::new()
                }
            }
        }
        Err(err) => {
            warnings.push(format!("docx conversion failed: {err}"));
            Vec::new()
        }
    }
}

fn convert_xlsx(stored_path: &Path, dest_dir: &Path, warnings: &mut Vec<String>) -> Vec<PathBuf> {
    let stem = stored_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("lampiran");
    match xlsx_to_csv(stored_path, dest_dir, stem) {
        Ok(paths) => paths,
        Err(err) => {
            warnings.push(format!("xlsx conversion failed: {err}"));
            Vec::new()
        }
    }
}
