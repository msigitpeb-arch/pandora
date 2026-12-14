use std::path::Path;
use std::process::Command;

use crate::CoreError;

pub fn git(dir: &Path, args: &[&str]) -> Result<String, CoreError> {
    let output = Command::new("git")
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(args)
        .output()?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        let msg = if stderr.is_empty() {
            format!("git {} failed with {}", args.join(" "), output.status)
        } else {
            truncate_chars(&stderr, 2000)
        };
        return Err(CoreError::Git(msg));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    match s.char_indices().nth(max_chars) {
        Some((idx, _)) => s[..idx].to_owned(),
        None => s.to_owned(),
    }
}
