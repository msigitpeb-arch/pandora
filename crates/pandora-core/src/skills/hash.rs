use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::CoreError;

pub fn hash_dir(path: &Path) -> Result<String, CoreError> {
    if !path.is_dir() {
        return Err(CoreError::Invalid(format!(
            "skill path is not a directory: {}",
            path.display()
        )));
    }
    let mut files = Vec::new();
    collect_files(path, path, &mut files)?;
    files.sort_by(|a, b| a.0.cmp(&b.0));

    let mut hasher = Sha256::new();
    for (rel, full) in files {
        let bytes = std::fs::read(&full)?;
        hasher.update((rel.len() as u64).to_le_bytes());
        hasher.update(rel.as_bytes());
        hasher.update((bytes.len() as u64).to_le_bytes());
        hasher.update(&bytes);
    }
    Ok(hex_encode(&hasher.finalize()))
}

fn collect_files(
    root: &Path,
    dir: &Path,
    out: &mut Vec<(String, PathBuf)>,
) -> Result<(), CoreError> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let ft = entry.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        let path = entry.path();
        if ft.is_dir() {
            collect_files(root, &path, out)?;
        } else if ft.is_file() {
            out.push((rel_unix_path(root, &path)?, path));
        }
    }
    Ok(())
}

fn rel_unix_path(root: &Path, file: &Path) -> Result<String, CoreError> {
    let rel = file
        .strip_prefix(root)
        .map_err(|e| CoreError::Invalid(e.to_string()))?;
    let parts: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    Ok(parts.join("/"))
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        let _ = write!(out, "{b:02x}");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "pandora-hash-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn creation_order_does_not_change_hash() {
        let a = temp_dir("order-a");
        let b = temp_dir("order-b");

        std::fs::create_dir_all(a.join("sub")).unwrap();
        std::fs::write(a.join("SKILL.md"), "# Demo\n").unwrap();
        std::fs::write(a.join("sub/one.txt"), "111").unwrap();
        std::fs::write(a.join("sub/two.txt"), "222").unwrap();

        std::fs::create_dir_all(b.join("sub")).unwrap();
        std::fs::write(b.join("sub/two.txt"), "222").unwrap();
        std::fs::write(b.join("sub/one.txt"), "111").unwrap();
        std::fs::write(b.join("SKILL.md"), "# Demo\n").unwrap();

        assert_eq!(hash_dir(&a).unwrap(), hash_dir(&b).unwrap());

        let _ = std::fs::remove_dir_all(&a);
        let _ = std::fs::remove_dir_all(&b);
    }

    #[test]
    fn different_content_produces_different_hash() {
        let a = temp_dir("diff-a");
        let b = temp_dir("diff-b");

        std::fs::write(a.join("SKILL.md"), "alpha").unwrap();
        std::fs::write(b.join("SKILL.md"), "beta").unwrap();

        assert_ne!(hash_dir(&a).unwrap(), hash_dir(&b).unwrap());

        let _ = std::fs::remove_dir_all(&a);
        let _ = std::fs::remove_dir_all(&b);
    }
}
