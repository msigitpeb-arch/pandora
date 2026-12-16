use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::process::{Child, Command};

pub const PROBE_TIMEOUT: Duration = Duration::from_secs(20);

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct ProbeTempDir {
    path: PathBuf,
}

impl ProbeTempDir {
    pub fn create() -> Result<Self, String> {
        let path = std::env::temp_dir().join(format!("pandora-probe-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&path)
            .map_err(|err| format!("failed to create probe temp dir: {err}"))?;
        Ok(Self { path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for ProbeTempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

pub fn spawn_probe_command(
    bin: &Path,
    args: &[&str],
    cwd: &Path,
    envs: &[(&str, &str)],
) -> Result<Child, String> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    for (k, v) in envs {
        cmd.env(k, v);
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.spawn()
        .map_err(|err| format!("failed to spawn probe: {err}"))
}

pub async fn run_oneshot_probe(
    bin: &Path,
    args: &[&str],
    envs: &[(&str, &str)],
) -> Result<String, String> {
    let temp_dir = ProbeTempDir::create()?;
    let mut child = spawn_probe_command(bin, args, temp_dir.path(), envs)?;
    drop(child.stdin.take());
    let output = tokio::time::timeout(PROBE_TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| "probe timed out after 20s".to_owned())?
        .map_err(|err| format!("probe wait failed: {err}"))?;
    if !output.status.success() {
        return Err(format!("probe exited with status {}", output.status));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}
