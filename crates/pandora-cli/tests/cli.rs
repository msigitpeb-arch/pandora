mod common;

#[test]
fn core_not_running_returns_exit_3() {
    let tmp = std::env::temp_dir().join(format!("pandora-cli-nocore-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&tmp);
    let out = common::run_cli_with_env(&tmp, "pandora-nonexistent-socket-99999", &["status"], &[]);
    assert_eq!(out.status.code(), Some(3));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("core tidak berjalan"), "stderr: {stderr}");
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn agent_commands_without_env_return_exit_2() {
    let tmp = std::env::temp_dir().join(format!("pandora-cli-noenv-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&tmp);
    for args in [
        &["task", "list"][..],
        &["worker", "done", "ok"][..],
        &["inbox", "check"][..],
        &["handoff", "done"][..],
    ] {
        let out = common::run_cli_with_env(&tmp, "pandora-nonexistent-socket-99999", args, &[]);
        assert_eq!(out.status.code(), Some(2), "args={args:?}");
        let stderr = String::from_utf8_lossy(&out.stderr);
        assert!(
            stderr.contains("jalankan dari pane Pandora"),
            "stderr: {stderr}"
        );
    }
    let _ = std::fs::remove_dir_all(&tmp);
}
