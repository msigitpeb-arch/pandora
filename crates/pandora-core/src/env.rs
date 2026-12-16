use std::collections::{BTreeMap, BTreeSet};

use crate::CoreError;

#[cfg(windows)]
pub fn fresh_env() -> Result<BTreeMap<String, String>, CoreError> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (machine, mut expand_keys) = read_registry_env(
        &hklm,
        r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
    )?;
    let (user, user_expand) = read_registry_env(&hkcu, "Environment")?;
    let (volatile, vol_expand) = read_registry_env(&hkcu, "Volatile Environment")?;
    expand_keys.extend(user_expand);
    expand_keys.extend(vol_expand);

    let mut merged = merge_windows_env(&machine, &user, &volatile);
    seed_os_defaults(&mut merged);
    expand_marked_keys(&mut merged, &expand_keys);
    Ok(merged)
}

#[cfg(not(windows))]
pub fn fresh_env() -> Result<BTreeMap<String, String>, CoreError> {
    let mut env: BTreeMap<String, String> = std::env::vars().collect();
    if let Some(path) = login_shell_path() {
        env.insert("PATH".to_owned(), path.clone());
    }
    Ok(env)
}

/// PATH that agent lookups and probes use: the login-shell PATH off Windows, else the process PATH.
pub fn search_path() -> Option<std::ffi::OsString> {
    #[cfg(not(windows))]
    if let Some(path) = login_shell_path() {
        return Some(path.into());
    }
    std::env::var_os("PATH")
}

pub fn which(binary: &str) -> Result<std::path::PathBuf, which::Error> {
    let cwd = std::env::current_dir().unwrap_or_default();
    which::which_in(binary, search_path(), cwd)
}

#[cfg(not(windows))]
const PATH_MARKER: &str = "__PANDORA_PATH__";

/// GUI launches on macOS/Linux get a minimal PATH; ask the user's login shell once.
#[cfg(not(windows))]
fn login_shell_path() -> Option<&'static String> {
    static CACHE: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    CACHE.get_or_init(query_login_shell_path).as_ref()
}

#[cfg(not(windows))]
fn query_login_shell_path() -> Option<String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    let shell = login_shell();
    let script = format!("printf '%s' \"{PATH_MARKER}${{PATH}}{PATH_MARKER}\"");
    let mut child = Command::new(shell)
        .args(["-ilc", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + Duration::from_secs(3);
    while child.try_wait().ok()?.is_none() {
        if Instant::now() > deadline {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let out = child.wait_with_output().ok()?;
    extract_marked_path(&String::from_utf8_lossy(&out.stdout))
}

/// `$SHELL`, else the account's shell from the passwd database (GUI launches may lack `$SHELL`).
#[cfg(not(windows))]
pub fn login_shell() -> String {
    if let Some(shell) = std::env::var("SHELL").ok().filter(|s| !s.trim().is_empty()) {
        return shell;
    }
    passwd_shell().unwrap_or_else(|| "/bin/sh".to_owned())
}

#[cfg(not(windows))]
fn passwd_shell() -> Option<String> {
    // SAFETY: getpwuid returns null or a pointer to static storage; it is read before any other passwd call.
    unsafe {
        let pw = libc::getpwuid(libc::getuid());
        if pw.is_null() || (*pw).pw_shell.is_null() {
            return None;
        }
        let shell = std::ffi::CStr::from_ptr((*pw).pw_shell)
            .to_string_lossy()
            .into_owned();
        (!shell.is_empty()).then_some(shell)
    }
}

#[cfg(not(windows))]
fn extract_marked_path(output: &str) -> Option<String> {
    let start = output.find(PATH_MARKER)? + PATH_MARKER.len();
    let rest = &output[start..];
    let path = &rest[..rest.find(PATH_MARKER)?];
    (!path.is_empty()).then(|| path.to_owned())
}

#[cfg(windows)]
fn read_registry_env(
    root: &winreg::RegKey,
    subkey: &str,
) -> Result<(BTreeMap<String, String>, BTreeSet<String>), CoreError> {
    use std::io::ErrorKind;
    use winreg::enums::{REG_EXPAND_SZ, REG_SZ};

    let key = match root.open_subkey(subkey) {
        Ok(k) => k,
        Err(err) if err.kind() == ErrorKind::NotFound => {
            return Ok((BTreeMap::new(), BTreeSet::new()));
        }
        Err(err) => return Err(CoreError::Io(err)),
    };
    let mut vars = BTreeMap::new();
    let mut expand_keys = BTreeSet::new();
    for item in key.enum_values() {
        let (name, val) = item?;
        if val.vtype != REG_SZ && val.vtype != REG_EXPAND_SZ {
            continue;
        }
        if val.vtype == REG_EXPAND_SZ {
            expand_keys.insert(name.to_uppercase());
        }
        vars.insert(name, decode_utf16_le(&val.bytes));
    }
    Ok((vars, expand_keys))
}

#[cfg(windows)]
fn decode_utf16_le(bytes: &[u8]) -> String {
    let units: Vec<u16> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&chunk| u16::from_le_bytes(chunk))
        .collect();
    String::from_utf16_lossy(&units)
        .trim_end_matches('\0')
        .to_owned()
}

#[cfg(windows)]
fn seed_os_defaults(env: &mut BTreeMap<String, String>) {
    for name in ["SystemRoot", "SystemDrive"] {
        let exists = env.keys().any(|k| k.eq_ignore_ascii_case(name));
        if !exists {
            if let Ok(val) = std::env::var(name) {
                env.insert(name.to_owned(), val);
            }
        }
    }
}

#[cfg(windows)]
fn expand_marked_keys(env: &mut BTreeMap<String, String>, expand_keys: &BTreeSet<String>) {
    for _ in 0..2 {
        let snapshot = env.clone();
        for (key, val) in env.iter_mut() {
            if expand_keys.contains(&key.to_uppercase()) {
                *val = expand_vars(val, &snapshot);
            }
        }
    }
}

pub fn merge_windows_env(
    machine: &BTreeMap<String, String>,
    user: &BTreeMap<String, String>,
    volatile: &BTreeMap<String, String>,
) -> BTreeMap<String, String> {
    let mut merged = BTreeMap::new();
    for layer in [machine, volatile, user] {
        for (key, val) in layer {
            insert_case_insensitive(&mut merged, key, val);
        }
    }
    merged
}

fn insert_case_insensitive(target: &mut BTreeMap<String, String>, key: &str, val: &str) {
    let upper = key.to_uppercase();
    let existing_key = target.keys().find(|k| k.to_uppercase() == upper).cloned();
    if upper == "PATH" {
        if let Some(prev_key) = existing_key {
            let prev_val = target.get(&prev_key).cloned().unwrap_or_default();
            let combined = join_path(&prev_val, val);
            target.insert(prev_key, combined);
            return;
        }
    } else if let Some(prev_key) = existing_key {
        target.remove(&prev_key);
    }
    target.insert(key.to_owned(), val.to_owned());
}

fn join_path(first: &str, second: &str) -> String {
    match (first.is_empty(), second.is_empty()) {
        (true, _) => second.to_owned(),
        (_, true) => first.to_owned(),
        (false, false) => format!("{first};{second}"),
    }
}

pub fn expand_vars(input: &str, env: &BTreeMap<String, String>) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let Some(end) = after.find('%') else {
            out.push('%');
            out.push_str(after);
            return out;
        };
        let name = &after[..end];
        if let Some(val) = lookup_ci(env, name) {
            out.push_str(val);
        } else {
            out.push('%');
            out.push_str(name);
            out.push('%');
        }
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    out
}

fn lookup_ci<'a>(env: &'a BTreeMap<String, String>, name: &str) -> Option<&'a str> {
    if name.is_empty() {
        return None;
    }
    let upper = name.to_uppercase();
    env.iter()
        .find(|(k, _)| k.to_uppercase() == upper)
        .map(|(_, v)| v.as_str())
}

pub fn fingerprint(env: &BTreeMap<String, String>) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for (k, v) in env {
        hash = fnv1a_bytes(hash, k.as_bytes());
        hash = fnv1a_bytes(hash, &[0]);
        hash = fnv1a_bytes(hash, v.as_bytes());
        hash = fnv1a_bytes(hash, &[0xff]);
    }
    hash
}

fn fnv1a_bytes(mut hash: u64, bytes: &[u8]) -> u64 {
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

pub fn changed_keys(old: &BTreeMap<String, String>, new: &BTreeMap<String, String>) -> Vec<String> {
    let mut keys = BTreeSet::new();
    for (k, v) in old {
        if new.get(k) != Some(v) {
            keys.insert(k.clone());
        }
    }
    for k in new.keys() {
        if !old.contains_key(k) {
            keys.insert(k.clone());
        }
    }
    keys.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merge_windows_env_precedence_and_path_concat() {
        let machine = BTreeMap::from([
            ("Path".into(), r"C:\Windows".into()),
            ("FOO".into(), "machine".into()),
            ("ONLY_M".into(), "m".into()),
        ]);
        let volatile = BTreeMap::from([("foo".into(), "volatile".into())]);
        let user = BTreeMap::from([
            ("PATH".into(), r"C:\Users\dev\bin".into()),
            ("Foo".into(), "user".into()),
        ]);

        let merged = merge_windows_env(&machine, &user, &volatile);
        assert_eq!(
            merged.get("Path").map(String::as_str),
            Some(r"C:\Windows;C:\Users\dev\bin")
        );
        assert!(!merged.contains_key("PATH"));
        assert_eq!(merged.get("Foo").map(String::as_str), Some("user"));
        assert!(!merged.contains_key("FOO"));
        assert!(!merged.contains_key("foo"));
        assert_eq!(merged.get("ONLY_M").map(String::as_str), Some("m"));
    }

    #[test]
    fn expand_vars_replaces_known_and_keeps_unknown() {
        let env = BTreeMap::from([("SystemRoot".into(), r"C:\Windows".into())]);
        assert_eq!(
            expand_vars(r"%SYSTEMROOT%\x\%UNKNOWN%\y", &env),
            r"C:\Windows\x\%UNKNOWN%\y"
        );
        assert_eq!(expand_vars("plain%unclosed", &env), "plain%unclosed");
    }

    #[test]
    fn changed_keys_detects_add_modify_remove() {
        let old = BTreeMap::from([
            ("KEEP".into(), "1".into()),
            ("MOD".into(), "old".into()),
            ("DEL".into(), "gone".into()),
        ]);
        let new = BTreeMap::from([
            ("KEEP".into(), "1".into()),
            ("MOD".into(), "new".into()),
            ("ADD".into(), "here".into()),
        ]);
        assert_eq!(changed_keys(&old, &new), vec!["ADD", "DEL", "MOD"]);
        assert_ne!(fingerprint(&old), fingerprint(&new));
    }

    #[cfg(not(windows))]
    #[test]
    fn extract_marked_path_ignores_shell_noise() {
        let out = "motd\n__PANDORA_PATH__/opt/homebrew/bin:/usr/bin__PANDORA_PATH__";
        assert_eq!(
            extract_marked_path(out).as_deref(),
            Some("/opt/homebrew/bin:/usr/bin")
        );
        assert_eq!(extract_marked_path("no marker"), None);
        assert_eq!(
            extract_marked_path("__PANDORA_PATH____PANDORA_PATH__"),
            None
        );
    }

    #[cfg(windows)]
    #[test]
    fn fresh_env_contains_path_and_system_root() {
        let env = fresh_env().unwrap();
        assert!(env.keys().any(|k| k.eq_ignore_ascii_case("Path")));
        assert!(env.keys().any(|k| k.eq_ignore_ascii_case("SystemRoot")));
    }
}
