use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::commands::validate_local_path;

pub const MAX_PASTED_IMAGE_BYTES: usize = 20 * 1024 * 1024;
static PASTE_SEQ: AtomicU64 = AtomicU64::new(1);

pub fn detect_image_mime(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some(("image/png", "png"));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some(("image/jpeg", "jpg"));
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some(("image/gif", "gif"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    None
}

fn resolve_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(home) = std::env::var_os("PANDORA_HOME").filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(home));
    }
    app.path()
        .app_local_data_dir()
        .map_err(|err| format!("failed to resolve app data dir: {err}"))
}

pub fn save_pasted_image_to_dir(
    base_dir: &Path,
    orch_id: Option<i64>,
    mime: Option<&str>,
    bytes: &[u8],
) -> Result<String, String> {
    if bytes.is_empty() {
        return Err("Clipboard image is empty.".into());
    }
    if bytes.len() > MAX_PASTED_IMAGE_BYTES {
        return Err("Image is too large (max 20 MB).".into());
    }
    if let Some(m) = mime.map(str::trim).filter(|m| !m.is_empty()) {
        if !m.starts_with("image/") {
            return Err("Only image files are supported.".into());
        }
    }
    let (_, ext) =
        detect_image_mime(bytes).ok_or_else(|| "Only image files are supported.".to_owned())?;
    let sub = orch_id.map_or_else(|| "shared".to_owned(), |id| id.to_string());
    let dir = base_dir.join("attachments").join(sub);
    std::fs::create_dir_all(&dir)
        .map_err(|err| format!("failed to create attachment dir: {err}"))?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = PASTE_SEQ.fetch_add(1, Ordering::Relaxed);
    let path = dir.join(format!("paste-{ts}-{seq}.{ext}"));
    std::fs::write(&path, bytes).map_err(|err| format!("failed to write image: {err}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn save_pasted_image(
    app: AppHandle,
    orch_id: Option<i64>,
    mime: Option<String>,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let base = resolve_data_dir(&app)?;
    save_pasted_image_to_dir(&base, orch_id, mime.as_deref(), &bytes)
}

#[tauri::command]
pub async fn stat_local_file(path: String) -> Result<Value, String> {
    let canon = validate_local_path(&path)?;
    let meta = std::fs::metadata(&canon).map_err(|err| format!("stat failed: {err}"))?;
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64);
    Ok(json!({
        "size": meta.len(),
        "isDirectory": meta.is_dir(),
        "isFile": meta.is_file(),
        "isSymlink": false,
        "mtimeMs": mtime_ms
    }))
}

#[tauri::command]
pub async fn read_image_preview(path: String) -> Result<Value, String> {
    let canon = validate_local_path(&path)?;
    let meta = std::fs::metadata(&canon).map_err(|err| format!("stat failed: {err}"))?;
    if !meta.is_file() {
        return Err("path is not a file".into());
    }
    if meta.len() > MAX_PASTED_IMAGE_BYTES as u64 {
        return Err("Image is too large (max 20 MB).".into());
    }
    let bytes = std::fs::read(&canon).map_err(|err| format!("read failed: {err}"))?;
    let (mime, _) =
        detect_image_mime(&bytes).ok_or_else(|| "Only image files are supported.".to_owned())?;
    Ok(json!({
        "content": encode_base64(&bytes),
        "isBinary": true,
        "size": bytes.len(),
        "mimeType": mime
    }))
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = chunk.get(1).copied().unwrap_or(0) as usize;
        let b2 = chunk.get(2).copied().unwrap_or(0) as usize;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[(n >> 18) & 0x3F] as char);
        out.push(TABLE[(n >> 12) & 0x3F] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(n >> 6) & 0x3F] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[n & 0x3F] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_image_type_and_non_image_bytes() {
        let dir = std::env::temp_dir().join("pandora-test-att-reject");
        let png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];
        assert!(save_pasted_image_to_dir(&dir, Some(1), Some("text/plain"), &png).is_err());
        assert!(
            save_pasted_image_to_dir(&dir, Some(1), Some("image/png"), b"not-an-image").is_err()
        );
        assert!(save_pasted_image_to_dir(&dir, Some(1), None, b"").is_err());
    }

    #[test]
    fn rejects_oversized_image() {
        let dir = std::env::temp_dir().join("pandora-test-att-size");
        let mut big = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        big.resize(MAX_PASTED_IMAGE_BYTES + 1, 0);
        let err = save_pasted_image_to_dir(&dir, Some(2), Some("image/png"), &big).unwrap_err();
        assert!(err.contains("20 MB"));
    }

    #[test]
    fn saves_valid_png_with_server_filename() {
        let dir = std::env::temp_dir().join(format!(
            "pandora-test-att-ok-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];
        let saved = save_pasted_image_to_dir(&dir, Some(42), Some("image/png"), &png).unwrap();
        let saved_path = Path::new(&saved);
        assert!(saved_path.exists());
        assert!(saved_path.starts_with(dir.join("attachments").join("42")));
        assert_eq!(saved_path.extension().and_then(|e| e.to_str()), Some("png"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
