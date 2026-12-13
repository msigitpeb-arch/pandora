use std::fmt::Write as _;
use std::io::{ErrorKind, Write as _};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::CoreError;

pub(crate) fn hook_state_dir(state_dir: &Path) -> PathBuf {
    state_dir.join("hooks").join("claude")
}

pub(crate) fn read_raw_bytes(path: &Path) -> Result<(Option<Vec<u8>>, bool), CoreError> {
    match std::fs::read(path) {
        Ok(bytes) => Ok((Some(bytes), true)),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok((None, false)),
        Err(err) => Err(CoreError::Io(err)),
    }
}

pub(crate) fn read_written_hash(hook_dir: &Path) -> Result<Option<String>, CoreError> {
    let hash_path = hook_dir.join("written.sha256");
    if !hash_path.exists() {
        return Ok(None);
    }
    Ok(Some(std::fs::read_to_string(&hash_path)?.trim().to_owned()))
}

pub(crate) fn write_install_state(
    hook_dir: &Path,
    original: Option<&[u8]>,
    existed: bool,
    token: &str,
) -> Result<(), CoreError> {
    std::fs::create_dir_all(hook_dir)?;
    if existed {
        std::fs::write(hook_dir.join("original"), original.unwrap_or_default())?;
    } else {
        std::fs::write(hook_dir.join("absent"), b"")?;
    }
    std::fs::write(hook_dir.join("written.sha256"), token.as_bytes())?;
    Ok(())
}

pub(crate) fn restore_original(path: &Path, hook_dir: &Path) -> Result<(), CoreError> {
    let orig_path = hook_dir.join("original");
    if orig_path.exists() {
        let bytes = std::fs::read(&orig_path)?;
        atomic_write(path, &bytes)?;
    } else {
        match std::fs::remove_file(path) {
            Ok(()) => {}
            Err(err) if err.kind() == ErrorKind::NotFound => {}
            Err(err) => return Err(CoreError::Io(err)),
        }
    }
    Ok(())
}

pub(crate) fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    let parent = path
        .parent()
        .ok_or_else(|| CoreError::Invalid("settings path has no parent".into()))?;
    std::fs::create_dir_all(parent)?;
    let tmp = parent.join(format!(".settings.json.pandora-tmp-{}", std::process::id()));
    let write_res = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = std::fs::remove_file(&tmp);
        return Err(CoreError::Io(err));
    }
    if let Err(err) = std::fs::rename(&tmp, path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(CoreError::Io(err));
    }
    Ok(())
}

pub(crate) fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        let _ = write!(out, "{b:02x}");
    }
    out
}
