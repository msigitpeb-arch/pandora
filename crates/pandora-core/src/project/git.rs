use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};

use crate::CoreError;

pub fn git(dir: &Path, args: &[&str]) -> Result<String, CoreError> {
    let stdout = git_bytes(dir, args)?;
    Ok(String::from_utf8_lossy(&stdout).trim().to_owned())
}

pub fn git_bytes(dir: &Path, args: &[&str]) -> Result<Vec<u8>, CoreError> {
    let output = git_raw(dir, args)?;
    if !output.status.success() {
        return Err(git_err(args, &output));
    }
    Ok(output.stdout)
}

pub fn git_raw(dir: &Path, args: &[&str]) -> Result<Output, CoreError> {
    Command::new("git")
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(args)
        .output()
        .map_err(Into::into)
}

pub fn git_raw_stdin(dir: &Path, args: &[&str], stdin_data: &[u8]) -> Result<Output, CoreError> {
    let mut child = Command::new("git")
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(stdin_data)?;
    }
    child.wait_with_output().map_err(Into::into)
}

pub fn git_err(args: &[&str], output: &Output) -> CoreError {
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    let msg = if stderr.is_empty() {
        format!("git {} failed with {}", args.join(" "), output.status)
    } else {
        truncate_chars(&stderr, 2000)
    };
    CoreError::Git(msg)
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    match s.char_indices().nth(max_chars) {
        Some((idx, _)) => s[..idx].to_owned(),
        None => s.to_owned(),
    }
}
