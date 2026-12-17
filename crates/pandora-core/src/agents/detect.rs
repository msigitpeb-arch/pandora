use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;

use super::spec::AgentSpec;

const VERSION_TIMEOUT: Duration = Duration::from_secs(10);
const POLL_INTERVAL: Duration = Duration::from_millis(20);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedBinary {
    pub path: PathBuf,
    pub bundled_app: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Detection {
    pub installed: bool,
    pub path: Option<PathBuf>,
    pub version: Option<String>,
    pub matches: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bundled_app: Option<String>,
}

impl Detection {
    fn missing() -> Self {
        Self {
            installed: false,
            path: None,
            version: None,
            matches: false,
            bundled_app: None,
        }
    }
}

pub fn resolve_binary(spec: &AgentSpec) -> Option<ResolvedBinary> {
    resolve_binary_with(spec, |bin| which::which(bin).ok())
}

fn resolve_binary_with<F>(spec: &AgentSpec, which_fn: F) -> Option<ResolvedBinary>
where
    F: FnOnce(&str) -> Option<PathBuf>,
{
    if let Some(path) = which_fn(&spec.binary) {
        return Some(ResolvedBinary {
            path,
            bundled_app: None,
        });
    }
    let (path, app_name) = super::desktop::find_bundled_cli(spec)?;
    Some(ResolvedBinary {
        path,
        bundled_app: Some(app_name),
    })
}

pub fn detect(spec: &AgentSpec) -> Detection {
    let Some(resolved) = resolve_binary(spec) else {
        return Detection::missing();
    };
    let version = run_version(&resolved.path, &spec.version_args);
    let mut det = evaluate_version(spec, resolved.path, version);
    det.bundled_app = resolved.bundled_app;
    det
}

pub fn evaluate_version(spec: &AgentSpec, path: PathBuf, version: Option<String>) -> Detection {
    let matches = version.as_deref().is_some_and(|v| matches_pattern(spec, v));
    Detection {
        installed: true,
        path: Some(path),
        version,
        matches,
        bundled_app: None,
    }
}

pub fn unverified_reason(spec: &AgentSpec, det: &Detection) -> Option<String> {
    if det.installed && !det.matches {
        return Some(match &det.version {
            Some(v) => format!(
                "version output '{v}' does not match '{}' (possible shim)",
                spec.version_pattern
            ),
            None => format!("version output did not match '{}'", spec.version_pattern),
        });
    }
    if !spec.verified {
        let note = spec.notes.trim();
        return Some(if note.is_empty() {
            "agent is not yet verified".to_owned()
        } else {
            note.to_owned()
        });
    }
    None
}

pub fn matches_pattern(spec: &AgentSpec, version: &str) -> bool {
    spec.version_regex().is_ok_and(|re| re.is_match(version))
}

fn run_version(path: &Path, args: &[String]) -> Option<String> {
    let mut child = Command::new(path)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    let out_handle = spawn_reader(child.stdout.take());
    let err_handle = spawn_reader(child.stderr.take());
    if !wait_with_timeout(&mut child, VERSION_TIMEOUT) {
        return None;
    }
    let stdout = out_handle.join().ok().unwrap_or_default();
    let stderr = err_handle.join().ok().unwrap_or_default();
    first_non_empty_line(&stdout, &stderr)
}

fn spawn_reader<R: Read + Send + 'static>(pipe: Option<R>) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut reader) = pipe {
            let _ = reader.read_to_end(&mut buf);
        }
        buf
    })
}

fn wait_with_timeout(child: &mut Child, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return true,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(POLL_INTERVAL),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

fn first_non_empty_line(stdout: &[u8], stderr: &[u8]) -> Option<String> {
    let out = String::from_utf8_lossy(stdout);
    let err = String::from_utf8_lossy(stderr);
    out.lines()
        .chain(err.lines())
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(ToOwned::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::Registry;

    #[test]
    fn missing_binary_reports_not_installed() {
        let spec = crate::agents::parse(
            r#"
id = "missing"
name = "Missing"
binary = "pandora-no-such-binary-xyz"
version_pattern = ".*"
"#,
        )
        .unwrap();
        let det = detect(&spec);
        assert!(!det.installed);
        assert!(det.path.is_none());
        assert!(det.version.is_none());
        assert!(!det.matches);
    }

    #[test]
    fn version_patterns_match_expected_outputs() {
        let reg = Registry::builtin().unwrap();
        let gemini = reg.get("gemini").unwrap();
        assert!(matches_pattern(gemini, "0.66.0"));
        assert!(!matches_pattern(gemini, "0.66.0 (Antigravity 1.4.12)"));

        let claude = reg.get("claude").unwrap();
        assert!(matches_pattern(claude, "2.1.224 (Claude Code)"));
    }

    #[test]
    fn gemini_shim_version_fails_pattern_and_reports_reason() {
        let reg = Registry::builtin().unwrap();
        let gemini = reg.get("gemini").unwrap();
        let det = evaluate_version(
            gemini,
            PathBuf::from("gemini"),
            Some("0.66.0 (Antigravity 1.4.12)".to_owned()),
        );
        assert!(det.installed);
        assert!(!det.matches);
        let reason = unverified_reason(gemini, &det).expect("shim must produce a reason");
        assert!(reason.contains("0.66.0 (Antigravity 1.4.12)"));
        assert!(reason.contains("shim"));
    }

    #[test]
    fn verified_spec_with_shim_output_is_still_flagged() {
        let spec = crate::agents::parse(
            r#"
id = "gemini"
name = "Gemini CLI"
binary = "gemini"
version_pattern = '^\d+\.\d+\.\d+\s*$'
verified = true
"#,
        )
        .unwrap();
        let det = evaluate_version(
            &spec,
            PathBuf::from("gemini"),
            Some("0.66.0 (Antigravity 1.4.12)".to_owned()),
        );
        assert!(!det.matches);
        assert!(unverified_reason(&spec, &det).is_some());

        let clean = evaluate_version(&spec, PathBuf::from("gemini"), Some("0.66.0".to_owned()));
        assert!(clean.matches);
        assert_eq!(unverified_reason(&spec, &clean), None);
    }

    #[test]
    fn bundled_cli_fallback_is_used_only_when_path_is_missing() {
        let dir =
            std::env::temp_dir().join(format!("pandora-detect-fallback-{}", uuid::Uuid::new_v4()));
        let path_bin = dir.join("path-codex");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path_bin, b"path").unwrap();

        let spec = crate::agents::parse(
            r#"
id = "codex"
name = "Codex"
binary = "codex"
version_pattern = "codex"
"#,
        )
        .unwrap();

        let from_path = resolve_binary_with(&spec, |_| Some(path_bin.clone())).unwrap();
        assert_eq!(from_path.path, path_bin);
        assert!(from_path.bundled_app.is_none());

        let missing = resolve_binary_with(&spec, |_| None);
        assert!(missing.is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
