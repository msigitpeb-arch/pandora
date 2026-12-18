use std::sync::Arc;

use pandora_proto::Event;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

use crate::ipc::{CoreBridge, EventSink};

fn tauri_sink(app: AppHandle) -> EventSink {
    Arc::new(move |ev: Event| {
        let _ = app.emit_to("main", "core-event", &ev);
    })
}

#[tauri::command]
pub async fn core_connect(app: AppHandle, bridge: State<'_, CoreBridge>) -> Result<Value, String> {
    bridge.call("status", json!({}), tauri_sink(app)).await
}

#[tauri::command]
pub async fn core_call(
    app: AppHandle,
    bridge: State<'_, CoreBridge>,
    method: String,
    params: Option<Value>,
) -> Result<Value, String> {
    bridge
        .call(
            &method,
            params.unwrap_or_else(|| json!({})),
            tauri_sink(app),
        )
        .await
}

#[tauri::command]
pub async fn core_restart(app: AppHandle, bridge: State<'_, CoreBridge>) -> Result<Value, String> {
    let sink = tauri_sink(app);
    let _ = bridge.call("restart", json!({}), Arc::clone(&sink)).await?;
    bridge.disconnect().await;
    bridge.reconnect(Arc::clone(&sink)).await?;
    bridge.call("status", json!({}), sink).await
}

pub fn is_safe_external_url(url: &str) -> bool {
    if !url.starts_with("https://") || url.len() > 2048 || url.len() <= "https://".len() {
        return false;
    }
    url.bytes().all(is_allowed_url_byte)
}

fn is_allowed_url_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric()
        || matches!(
            b,
            b'-' | b'.'
                | b'_'
                | b'~'
                | b':'
                | b'/'
                | b'?'
                | b'#'
                | b'['
                | b']'
                | b'@'
                | b'='
                | b'%'
        )
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    if !is_safe_external_url(&url) {
        return Err("URL tidak valid atau tidak diizinkan".into());
    }
    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", &url])
        .status();
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(&url).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(&url).status();
    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!("gagal membuka browser (exit {})", s)),
        Err(err) => Err(format!("gagal membuka browser: {err}")),
    }
}

pub fn validate_local_path(raw: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("path tidak boleh kosong".into());
    }
    if trimmed.starts_with('-') {
        return Err("path tidak boleh diawali '-'".into());
    }
    let path = std::path::Path::new(trimmed);
    if !path.is_absolute() {
        return Err("path harus absolut".into());
    }
    if !path.exists() {
        return Err("path tidak ditemukan di disk".into());
    }
    let canon =
        std::fs::canonicalize(path).map_err(|err| format!("gagal memvalidasi path: {err}"))?;
    Ok(strip_verbatim_prefix(canon))
}

#[cfg(windows)]
pub fn strip_verbatim_prefix(path: std::path::PathBuf) -> std::path::PathBuf {
    if let Some(s) = path.to_str() {
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            if stripped.as_bytes().get(1) == Some(&b':') {
                return std::path::PathBuf::from(stripped);
            }
        }
    }
    path
}

#[cfg(not(windows))]
pub fn strip_verbatim_prefix(path: std::path::PathBuf) -> std::path::PathBuf {
    path
}

#[tauri::command]
pub async fn open_path(path: String) -> Result<(), String> {
    let canon = validate_local_path(&path)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&canon)
            .spawn()
            .map(|_| ())
            .map_err(|err| format!("gagal membuka path: {err}"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let status = std::process::Command::new("open").arg(&canon).status();
        #[cfg(not(target_os = "macos"))]
        let status = std::process::Command::new("xdg-open").arg(&canon).status();
        match status {
            Ok(s) if s.success() => Ok(()),
            Ok(s) => Err(format!("gagal membuka path (exit {})", s)),
            Err(err) => Err(format!("gagal membuka path: {err}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{is_safe_external_url, validate_local_path};

    #[test]
    fn accepts_agent_docs_urls() {
        let docs_urls = [
            "https://antigravity.google/docs",
            "https://docs.anthropic.com/en/docs/claude-code/overview",
            "https://github.com/openai/codex",
            "https://github.com/google-gemini/gemini-cli",
            "https://opencode.ai/docs",
        ];
        for url in docs_urls {
            assert!(is_safe_external_url(url), "expected valid url: {url}");
        }
        assert!(is_safe_external_url(
            "https://example.com/a_b-c~1?k=v%20#sec"
        ));
    }

    #[test]
    fn rejects_unsafe_or_non_https_urls() {
        let bad = [
            "https://x&calc",
            "https://x|calc",
            "https://x\"calc",
            "https://example.com/a b",
            "https://example.com/a;b",
            "https://example.com/a^b",
            "https://example.com/<a>",
            "https://example.com/a'b",
            "https://example.com/a`b",
            "https://example.com/\n",
            "http://example.com",
            "file:///C:/Windows/System32/cmd.exe",
            "javascript:alert(1)",
            "https://",
        ];
        for url in bad {
            assert!(!is_safe_external_url(url), "expected rejected url: {url}");
        }
        let too_long = format!("https://example.com/{}", "a".repeat(2040));
        assert!(!is_safe_external_url(&too_long));
    }

    #[test]
    fn validate_local_path_rejects_relative_missing_and_dash() {
        assert!(validate_local_path("").is_err());
        assert!(validate_local_path("relative/path").is_err());
        assert!(validate_local_path("-flag").is_err());
        let missing = std::env::temp_dir().join("pandora-nonexistent-path-999999");
        assert!(validate_local_path(&missing.to_string_lossy()).is_err());
    }

    #[test]
    fn validate_local_path_accepts_existing_absolute_dir() {
        let dir = std::env::temp_dir();
        let canon = validate_local_path(&dir.to_string_lossy()).unwrap();
        assert!(canon.is_absolute());
        assert!(canon.exists());
    }
}
