#![allow(dead_code)]

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use pandora_proto::{Message, Request};
use serde_json::Value;

static SEQ: AtomicU64 = AtomicU64::new(1);
static CORE_EXE: OnceLock<PathBuf> = OnceLock::new();

pub struct CliHarness {
    pub root: PathBuf,
    pub home: PathBuf,
    pub repo: PathBuf,
    pub socket: String,
    core: Child,
}

impl CliHarness {
    pub fn start(label: &str) -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let root = std::env::temp_dir().join(format!("pandora-cli-test-{label}-{pid}-{id}"));
        let (home, repo) = prepare_test_dirs(&root);
        let socket = unique_socket(&root, label, pid, id);
        let core = spawn_core(&home, &socket);
        let h = Self {
            root,
            home,
            repo,
            socket,
            core,
        };
        h.wait_ready(Duration::from_secs(10));
        h
    }

    fn wait_ready(&self, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if self.run(&["--json", "status"], &[]).status.success() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("pandora-core did not become ready in time");
    }

    pub fn run(&self, args: &[&str], envs: &[(&str, &str)]) -> Output {
        run_cli_with_env(&self.home, &self.socket, args, envs)
    }

    pub fn ok_json(&self, args: &[&str], envs: &[(&str, &str)]) -> Value {
        let out = self.run(args, envs);
        assert!(
            out.status.success(),
            "pandora {:?} failed (code={:?}): stderr={}",
            args,
            out.status.code(),
            String::from_utf8_lossy(&out.stderr)
        );
        let stdout = String::from_utf8_lossy(&out.stdout);
        serde_json::from_str(stdout.trim())
            .unwrap_or_else(|e| panic!("invalid json from {:?}: {e}\n{stdout}", args))
    }

    pub fn ok_text(&self, args: &[&str], envs: &[(&str, &str)]) -> String {
        let out = self.run(args, envs);
        assert!(
            out.status.success(),
            "pandora {:?} failed (code={:?}): stderr={}",
            args,
            out.status.code(),
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).into_owned()
    }
}

impl Drop for CliHarness {
    fn drop(&mut self) {
        shutdown_core_ipc(&self.socket);
        let _ = self.core.kill();
        let _ = self.core.wait();
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn prepare_test_dirs(root: &Path) -> (PathBuf, PathBuf) {
    let _ = std::fs::remove_dir_all(root);
    let home = root.join("home");
    let repo = root.join("repo");
    std::fs::create_dir_all(&home).unwrap();
    std::fs::create_dir_all(&repo).unwrap();
    init_git_repo(&repo);
    write_fake_agent(&home);
    (home, repo)
}

fn spawn_core(home: &Path, socket: &str) -> Child {
    Command::new(ensure_core_binary())
        .env("PANDORA_HOME", home)
        .env("PANDORA_SOCKET", socket)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("spawn pandora-core")
}

fn shutdown_core_ipc(socket: &str) {
    let Ok(rt) = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    else {
        return;
    };
    rt.block_on(async {
        if let Ok(mut conn) = pandora_proto::connect(socket).await {
            let req = Message::Request(Request::new(1, "shutdown", serde_json::json!({})));
            let _ = conn.send(&req).await;
            let _ = conn.recv().await;
        }
    });
}

pub fn run_cli_with_env(home: &Path, socket: &str, args: &[&str], envs: &[(&str, &str)]) -> Output {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_pandora"));
    cmd.args(args)
        .env("PANDORA_HOME", home)
        .env("PANDORA_SOCKET", socket)
        .env_remove("PANDORA_ORCH_ID")
        .env_remove("PANDORA_WORKER_ID");
    for &(k, v) in envs {
        cmd.env(k, v);
    }
    cmd.output().expect("run pandora cli")
}

fn unique_socket(root: &Path, label: &str, pid: u32, id: u64) -> String {
    if cfg!(windows) {
        format!("pandora-cli-test-{label}-{pid}-{id}")
    } else {
        root.join("core.sock").to_string_lossy().into_owned()
    }
}

fn ensure_core_binary() -> &'static PathBuf {
    CORE_EXE.get_or_init(|| {
        let cli_exe = PathBuf::from(env!("CARGO_BIN_EXE_pandora"));
        let bin_name = if cfg!(windows) {
            "pandora-core.exe"
        } else {
            "pandora-core"
        };
        let core_exe = cli_exe.parent().expect("cli bin parent").join(bin_name);
        if !core_exe.exists() {
            let cargo = option_env!("CARGO").unwrap_or("cargo");
            let status = Command::new(cargo)
                .args(["build", "-p", "pandora-core", "--bin", "pandora-core"])
                .status()
                .expect("build pandora-core");
            assert!(status.success(), "failed to build pandora-core");
        }
        core_exe
    })
}

fn init_git_repo(repo: &Path) {
    let run = |args: &[&str]| {
        let out = Command::new("git")
            .current_dir(repo)
            .env("GIT_TERMINAL_PROMPT", "0")
            .args(args)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&out.stderr)
        );
    };
    run(&["init", "-b", "main"]);
    run(&["config", "user.name", "Test"]);
    run(&["config", "user.email", "test@example.com"]);
    std::fs::write(repo.join("README.md"), "init\n").unwrap();
    run(&["add", "README.md"]);
    run(&["commit", "-m", "initial"]);
}

fn write_fake_agent(home: &Path) {
    let agents_dir = home.join("agents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    let (binary, args) = fake_script(&agents_dir);
    let args_toml = args
        .iter()
        .map(|a| format!("{a:?}"))
        .collect::<Vec<_>>()
        .join(", ");
    for (id, name) in [("fake", "Fake Agent"), ("fake2", "Fake Agent 2")] {
        let toml = format!(
            "id = {id:?}\nname = {name:?}\nbinary = {binary:?}\nversion_pattern = \".*\"\ndefault_args = [{args_toml}]\n\n[status]\nidle = [\"^> ?$\"]\n"
        );
        std::fs::write(agents_dir.join(format!("{id}.toml")), toml).unwrap();
    }
}

#[cfg(windows)]
fn fake_script(agents_dir: &Path) -> (&'static str, Vec<String>) {
    let script = agents_dir.join("fake.cmd");
    std::fs::write(
        &script,
        "@echo off\r\nsetlocal enabledelayedexpansion\r\necho fake ready\r\n:loop\r\nset \"line=\"\r\nset /p \"line=> \"\r\nif defined line echo !line!\r\ngoto loop\r\n",
    )
    .unwrap();
    (
        "cmd",
        vec![
            "/d".into(),
            "/q".into(),
            "/k".into(),
            script.to_string_lossy().into_owned(),
        ],
    )
}

#[cfg(not(windows))]
fn fake_script(agents_dir: &Path) -> (&'static str, Vec<String>) {
    let script = agents_dir.join("fake.sh");
    std::fs::write(
        &script,
        "#!/bin/sh\necho 'fake ready'\nwhile printf '> '; IFS= read -r line; do printf '%s\\n' \"$line\"; done\n",
    )
    .unwrap();
    ("sh", vec![script.to_string_lossy().into_owned()])
}
