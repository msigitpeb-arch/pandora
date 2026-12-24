use std::io::Write;
use std::path::Path;

use tauri::AppHandle;

use crate::attachments::resolve_data_dir;

const LOG_NAME: &str = "renderer-errors.log";
const MAX_ENTRY_BYTES: usize = 32 * 1024;
const MAX_LOG_BYTES: u64 = 1024 * 1024;

fn truncate_entry(entry: &str) -> &str {
    let mut end = entry.len().min(MAX_ENTRY_BYTES);
    while !entry.is_char_boundary(end) {
        end -= 1;
    }
    &entry[..end]
}

fn append_entry(data_dir: &Path, entry: &str) -> std::io::Result<()> {
    let dir = data_dir.join("logs");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(LOG_NAME);
    if std::fs::metadata(&path).is_ok_and(|meta| meta.len() >= MAX_LOG_BYTES) {
        std::fs::rename(&path, dir.join(format!("{LOG_NAME}.old")))?;
    }
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?;
    writeln!(file, "{}\n", truncate_entry(entry))
}

/// Local file only: nothing recorded here leaves the machine.
#[tauri::command]
pub async fn log_renderer_error(app: AppHandle, entry: String) -> Result<(), String> {
    append_entry(&resolve_data_dir(&app)?, &entry)
        .map_err(|err| format!("failed to write renderer log: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_data_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("pandora-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn appends_entries_in_order() {
        let dir = temp_data_dir("renderer-log-append");
        append_entry(&dir, "first").unwrap();
        append_entry(&dir, "second").unwrap();
        let log = std::fs::read_to_string(dir.join("logs").join(LOG_NAME)).unwrap();
        assert_eq!(log, "first\n\nsecond\n\n");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rotates_a_full_log() {
        let dir = temp_data_dir("renderer-log-rotate");
        let logs = dir.join("logs");
        std::fs::create_dir_all(&logs).unwrap();
        std::fs::write(logs.join(LOG_NAME), vec![b'x'; MAX_LOG_BYTES as usize]).unwrap();
        append_entry(&dir, "fresh").unwrap();
        let log = std::fs::read_to_string(logs.join(LOG_NAME)).unwrap();
        assert_eq!(log, "fresh\n\n");
        assert!(logs.join(format!("{LOG_NAME}.old")).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn truncates_on_a_char_boundary() {
        let entry = format!("a{}", "é".repeat(MAX_ENTRY_BYTES));
        let kept = truncate_entry(&entry);
        assert_eq!(kept.len(), MAX_ENTRY_BYTES - 1);
    }
}
