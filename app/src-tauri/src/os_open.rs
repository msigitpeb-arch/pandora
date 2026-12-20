use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{json, Value};
use tauri::{AppHandle, State};

use crate::commands::{strip_verbatim_prefix, tauri_sink, validate_local_path};
use crate::ipc::CoreBridge;

#[derive(Debug, PartialEq, Eq)]
pub enum OpenAction {
    OpenDir(PathBuf),
    Reveal(PathBuf),
}

pub fn open_action(canon: &Path) -> OpenAction {
    let is_app_bundle = canon
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("app"));
    if canon.is_dir() && !is_app_bundle {
        OpenAction::OpenDir(canon.to_path_buf())
    } else {
        OpenAction::Reveal(canon.to_path_buf())
    }
}

fn normalize_existing_path(p: &Path) -> Option<PathBuf> {
    std::fs::canonicalize(p).ok().map(strip_verbatim_prefix)
}

fn app_matches_path(app: &Value, target: &Path) -> bool {
    if app.get("installed").and_then(Value::as_bool) != Some(true) {
        return false;
    }
    let Some(raw_path) = app.get("path").and_then(Value::as_str) else {
        return false;
    };
    normalize_existing_path(Path::new(raw_path)).is_some_and(|p| p == target)
}

pub fn is_detected_desktop_app(path: &Path, install_info: &Value) -> bool {
    let Some(target) = normalize_existing_path(path) else {
        return false;
    };
    let Some(agents) = install_info.as_array() else {
        return false;
    };
    agents.iter().any(|agent| {
        agent
            .get("desktop_apps")
            .and_then(Value::as_array)
            .is_some_and(|apps| apps.iter().any(|app| app_matches_path(app, &target)))
    })
}

#[cfg(not(target_os = "windows"))]
fn run_status(mut cmd: Command, label: &str) -> Result<(), String> {
    match cmd.status() {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!("{label} (exit {s})")),
        Err(err) => Err(format!("{label}: {err}")),
    }
}

#[cfg(target_os = "windows")]
fn execute_open_action(action: OpenAction) -> Result<(), String> {
    use std::os::windows::process::CommandExt;

    let mut cmd = Command::new("explorer.exe");
    match action {
        OpenAction::OpenDir(dir) => {
            cmd.arg(&dir);
        }
        OpenAction::Reveal(file) => {
            let arg = format!("/select,\"{}\"", file.display());
            cmd.raw_arg(&arg);
        }
    }
    cmd.spawn()
        .map(|_| ())
        .map_err(|err| format!("failed to open path: {err}"))
}

#[cfg(target_os = "macos")]
fn execute_open_action(action: OpenAction) -> Result<(), String> {
    let mut cmd = Command::new("open");
    match action {
        OpenAction::OpenDir(dir) => {
            cmd.arg(&dir);
        }
        OpenAction::Reveal(file) => {
            cmd.arg("-R").arg(&file);
        }
    }
    run_status(cmd, "failed to open path")
}

#[cfg(all(unix, not(target_os = "macos")))]
fn execute_open_action(action: OpenAction) -> Result<(), String> {
    let mut cmd = Command::new("xdg-open");
    match action {
        OpenAction::OpenDir(dir) => {
            cmd.arg(&dir);
        }
        OpenAction::Reveal(file) => {
            let parent = file.parent().unwrap_or_else(|| file.as_path());
            cmd.arg(parent);
        }
    }
    run_status(cmd, "failed to open path")
}

fn launch_path(canon: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(canon)
            .spawn()
            .map(|_| ())
            .map_err(|err| format!("failed to launch desktop app: {err}"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let mut cmd = Command::new("open");
        #[cfg(not(target_os = "macos"))]
        let mut cmd = Command::new("xdg-open");
        cmd.arg(canon);
        run_status(cmd, "failed to launch desktop app")
    }
}

#[tauri::command]
pub async fn open_path(path: String) -> Result<(), String> {
    let canon = validate_local_path(&path)?;
    execute_open_action(open_action(&canon))
}

#[tauri::command]
pub async fn open_desktop_app(
    app: AppHandle,
    bridge: State<'_, CoreBridge>,
    path: String,
) -> Result<(), String> {
    let canon = validate_local_path(&path)?;
    let install_info = bridge
        .call("agent.install_info", json!({}), tauri_sink(app))
        .await?;
    if !is_detected_desktop_app(&canon, &install_info) {
        return Err("not a detected desktop app".into());
    }
    launch_path(&canon)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use serde_json::json;

    use super::{is_detected_desktop_app, open_action, OpenAction};

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(prefix: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let dir = std::env::temp_dir().join(format!(
                "pandora-os-open-{prefix}-{}-{nanos}",
                std::process::id()
            ));
            std::fs::create_dir_all(&dir).expect("create temp dir");
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn open_action_distinguishes_dir_and_file() {
        let tmp = TempDir::new("action");
        let file = tmp.0.join("sample.exe");
        let foo_app = tmp.0.join("Foo.app");
        let bar_app = tmp.0.join("Bar.APP");
        std::fs::write(&file, b"stub").expect("write temp file");
        std::fs::create_dir(&foo_app).expect("create Foo.app");
        std::fs::create_dir(&bar_app).expect("create Bar.APP");

        assert_eq!(open_action(&tmp.0), OpenAction::OpenDir(tmp.0.clone()));
        assert_eq!(open_action(&file), OpenAction::Reveal(file));
        assert_eq!(open_action(&foo_app), OpenAction::Reveal(foo_app));
        assert_eq!(open_action(&bar_app), OpenAction::Reveal(bar_app));
    }

    #[test]
    fn detected_desktop_app_matches_installed_only() {
        let tmp = TempDir::new("desktop");
        let app_ok = tmp.0.join("Claude.exe");
        let app_uninstalled = tmp.0.join("Other.exe");
        let app_unknown = tmp.0.join("Unknown.exe");
        std::fs::write(&app_ok, b"stub").expect("write ok");
        std::fs::write(&app_uninstalled, b"stub").expect("write uninstalled");
        std::fs::write(&app_unknown, b"stub").expect("write unknown");

        let info = json!([
            {
                "id": "claude",
                "desktop_apps": [
                    { "name": "Claude", "installed": true, "path": app_ok },
                    { "name": "Other", "installed": false, "path": app_uninstalled }
                ]
            },
            {
                "id": "codex"
            }
        ]);

        assert!(is_detected_desktop_app(&app_ok, &info));
        assert!(!is_detected_desktop_app(&app_uninstalled, &info));
        assert!(!is_detected_desktop_app(&app_unknown, &info));
        assert!(!is_detected_desktop_app(
            &app_ok,
            &json!([{ "id": "empty" }])
        ));
    }
}
