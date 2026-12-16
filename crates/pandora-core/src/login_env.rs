//! Apps launched from Finder or a desktop menu inherit a minimal environment
//! (no SHELL, no TERM, PATH without Homebrew/nvm). Before the runtime starts,
//! the core copies the environment of the user's login shell into its own.

#[cfg(unix)]
mod unix {
    use std::io::Read;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const MARKER: &str = "__PANDORA_LOGIN_ENV__";
    const TIMEOUT: Duration = Duration::from_secs(5);
    const SKIP_KEYS: [&str; 5] = ["_", "PWD", "OLDPWD", "SHLVL", "PS1"];

    pub fn apply() {
        if std::env::var_os("TERM").is_some() {
            return;
        }
        let shell = user_shell();
        if let Some(vars) = capture(&shell) {
            for (key, val) in vars {
                if !SKIP_KEYS.contains(&key.as_str()) {
                    std::env::set_var(key, val);
                }
            }
        }
        std::env::set_var("SHELL", shell);
    }

    fn user_shell() -> String {
        if let Some(shell) = std::env::var("SHELL").ok().filter(|s| !s.trim().is_empty()) {
            return shell;
        }
        let user = std::env::var("USER").or_else(|_| std::env::var("LOGNAME"));
        user.ok()
            .and_then(|u| shell_from_account(&u))
            .unwrap_or_else(|| fallback_shell().to_owned())
    }

    #[cfg(target_os = "macos")]
    fn shell_from_account(user: &str) -> Option<String> {
        let out = Command::new("dscl")
            .args([".", "-read", &format!("/Users/{user}"), "UserShell"])
            .output()
            .ok()?;
        let text = String::from_utf8_lossy(&out.stdout);
        let shell = text.trim().strip_prefix("UserShell:")?.trim();
        (!shell.is_empty()).then(|| shell.to_owned())
    }

    #[cfg(not(target_os = "macos"))]
    fn shell_from_account(user: &str) -> Option<String> {
        let out = Command::new("getent")
            .args(["passwd", user])
            .output()
            .ok()?;
        let text = String::from_utf8_lossy(&out.stdout);
        let shell = text.trim().rsplit(':').next()?.trim();
        (!shell.is_empty()).then(|| shell.to_owned())
    }

    fn fallback_shell() -> &'static str {
        if cfg!(target_os = "macos") {
            "/bin/zsh"
        } else {
            "/bin/sh"
        }
    }

    fn capture(shell: &str) -> Option<Vec<(String, String)>> {
        let script = format!("printf '{MARKER}\\0'; env -0");
        let mut child = Command::new(shell)
            .args(["-l", "-i", "-c", &script])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let mut stdout = child.stdout.take()?;
        let reader = std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf);
            buf
        });
        if !wait_with_timeout(&mut child) {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        parse(&reader.join().ok()?)
    }

    fn wait_with_timeout(child: &mut std::process::Child) -> bool {
        let deadline = Instant::now() + TIMEOUT;
        while Instant::now() < deadline {
            match child.try_wait() {
                Ok(Some(status)) => return status.success(),
                Ok(None) => std::thread::sleep(Duration::from_millis(20)),
                Err(_) => return false,
            }
        }
        false
    }

    pub(super) fn parse(output: &[u8]) -> Option<Vec<(String, String)>> {
        let text = String::from_utf8_lossy(output);
        let (_, rest) = text.split_once(&format!("{MARKER}\0"))?;
        let vars = rest
            .split('\0')
            .filter_map(|entry| entry.split_once('='))
            .filter(|(key, _)| !key.is_empty() && !key.contains(char::is_whitespace))
            .map(|(k, v)| (k.to_owned(), v.to_owned()))
            .collect::<Vec<_>>();
        (!vars.is_empty()).then_some(vars)
    }
}

/// Must run before any other thread starts: it changes this process's environment.
pub fn apply() {
    #[cfg(unix)]
    unix::apply();
}

#[cfg(all(test, unix))]
mod tests {
    use super::unix::parse;

    #[test]
    fn parse_skips_shell_noise_before_marker() {
        let out = b"motd line\n__PANDORA_LOGIN_ENV__\0PATH=/opt/homebrew/bin:/usr/bin\0EMPTY=\0MULTI=a\nb\0";
        let vars = parse(out).unwrap();
        assert_eq!(
            vars[0],
            ("PATH".into(), "/opt/homebrew/bin:/usr/bin".into())
        );
        assert_eq!(vars[1], ("EMPTY".into(), String::new()));
        assert_eq!(vars[2], ("MULTI".into(), "a\nb".into()));
    }

    #[test]
    fn parse_rejects_output_without_marker() {
        assert!(parse(b"PATH=/usr/bin\0").is_none());
    }
}
