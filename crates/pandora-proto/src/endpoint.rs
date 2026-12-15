use std::path::{Path, PathBuf};

use crate::codec::ProtoError;

const FNV_OFFSET_BASIS: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0100_0000_01b3;

pub fn default_endpoint() -> Result<String, ProtoError> {
    let socket = std::env::var("PANDORA_SOCKET").ok();
    let home = std::env::var_os("PANDORA_HOME").map(|v| v.to_string_lossy().into_owned());
    resolve_endpoint_with(
        socket.as_deref(),
        home.as_deref(),
        platform_default_endpoint,
    )
}

pub fn resolve_endpoint_with<F>(
    socket: Option<&str>,
    home: Option<&str>,
    platform: F,
) -> Result<String, ProtoError>
where
    F: FnOnce(Option<&str>) -> Result<String, ProtoError>,
{
    if let Some(val) = socket.filter(|s| !s.is_empty()) {
        return Ok(val.to_owned());
    }
    platform(home.filter(|h| !h.is_empty()))
}

pub fn windows_endpoint_for(user: &str, home: Option<&str>) -> String {
    let name = sanitize_user(user);
    match home.filter(|h| !h.is_empty()) {
        Some(h) => format!("pandora-core-{name}-{}", home_suffix(h)),
        None => format!("pandora-core-{name}"),
    }
}

pub fn unix_socket_name_for(home: Option<&str>) -> String {
    match home.filter(|h| !h.is_empty()) {
        Some(h) => format!("core-{}.sock", home_suffix(h)),
        None => "core.sock".to_owned(),
    }
}

pub fn unix_endpoint_for(dir: &Path, home: Option<&str>) -> String {
    dir.join(unix_socket_name_for(home))
        .to_string_lossy()
        .into_owned()
}

fn sanitize_user(raw: &str) -> String {
    let sanitized: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if sanitized.is_empty() {
        "user".to_owned()
    } else {
        sanitized
    }
}

fn normalize_home(raw: &str) -> String {
    let normalized: PathBuf = Path::new(raw).components().collect();
    let text = normalized.to_string_lossy();
    #[cfg(windows)]
    {
        text.to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        text.into_owned()
    }
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash = FNV_OFFSET_BASIS;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    hash
}

fn home_suffix(home: &str) -> String {
    let norm = normalize_home(home);
    let hash = fnv1a_64(norm.as_bytes());
    format!("{:012x}", hash >> 16)
}

#[cfg(windows)]
fn platform_default_endpoint(home: Option<&str>) -> Result<String, ProtoError> {
    let raw = std::env::var("USERNAME").unwrap_or_else(|_| "user".into());
    Ok(windows_endpoint_for(&raw, home))
}

#[cfg(unix)]
fn platform_default_endpoint(home: Option<&str>) -> Result<String, ProtoError> {
    let dir = match std::env::var("XDG_RUNTIME_DIR") {
        Ok(rt) if !rt.is_empty() => PathBuf::from(rt).join("pandora"),
        _ => {
            let tmp = std::env::var("TMPDIR").unwrap_or_else(|_| "/tmp".into());
            let user = std::env::var("USER").unwrap_or_else(|_| "user".into());
            PathBuf::from(tmp).join(format!("pandora-{user}"))
        }
    };
    std::fs::create_dir_all(&dir)?;
    verify_and_secure_unix_dir(&dir)?;
    Ok(unix_endpoint_for(&dir, home))
}

#[cfg(unix)]
fn verify_and_secure_unix_dir(dir: &Path) -> Result<(), ProtoError> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    let meta = std::fs::symlink_metadata(dir)?;
    if meta.file_type().is_symlink() {
        return Err(ProtoError::Io(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            format!("runtime directory {} is a symlink", dir.display()),
        )));
    }
    let current_uid = unsafe { libc::getuid() };
    if meta.uid() != current_uid {
        return Err(ProtoError::Io(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            format!(
                "runtime directory {} is owned by uid {}, expected {current_uid}",
                dir.display(),
                meta.uid()
            ),
        )));
    }
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_home_keeps_legacy_endpoint_names() {
        assert_eq!(windows_endpoint_for("Alice", None), "pandora-core-Alice");
        assert_eq!(
            windows_endpoint_for("Alice", Some("")),
            "pandora-core-Alice"
        );
        assert_eq!(windows_endpoint_for("", None), "pandora-core-user");

        let dir = Path::new("/run/user/1000/pandora");
        assert_eq!(
            unix_endpoint_for(dir, None),
            dir.join("core.sock").to_string_lossy()
        );
        assert_eq!(
            unix_endpoint_for(dir, Some("")),
            dir.join("core.sock").to_string_lossy()
        );
    }

    #[test]
    fn different_homes_produce_distinct_endpoints() {
        let win_a = windows_endpoint_for("Alice", Some(r"C:\tmp\pandora-a"));
        let win_b = windows_endpoint_for("Alice", Some(r"C:\tmp\pandora-b"));
        assert_ne!(win_a, win_b);
        assert!(win_a.starts_with("pandora-core-Alice-"));
        assert_eq!(win_a.len(), "pandora-core-Alice-".len() + 12);

        let dir = Path::new("/run/user/1000/pandora");
        let unix_a = unix_endpoint_for(dir, Some("/tmp/pandora-a"));
        let unix_b = unix_endpoint_for(dir, Some("/tmp/pandora-b"));
        assert_ne!(unix_a, unix_b);
        assert!(unix_a.ends_with(".sock"));
        assert!(unix_a.contains("core-"));
    }

    #[test]
    fn same_home_produces_stable_identical_endpoint() {
        let a1 = windows_endpoint_for("Alice", Some("/tmp/pandora-live"));
        let a2 = windows_endpoint_for("Alice", Some("/tmp/pandora-live/"));
        let a3 = windows_endpoint_for("Alice", Some("/tmp/./pandora-live"));
        assert_eq!(a1, a2);
        assert_eq!(a2, a3);

        let dir = Path::new("/run/user/1000/pandora");
        assert_eq!(
            unix_endpoint_for(dir, Some("/tmp/pandora-live")),
            unix_endpoint_for(dir, Some("/tmp/pandora-live/"))
        );
    }

    #[cfg(windows)]
    #[test]
    fn windows_normalization_ignores_case_and_separator_differences() {
        let ep1 = windows_endpoint_for("dev", Some(r"C:\Users\Dev\Pandora-Home"));
        let ep2 = windows_endpoint_for("dev", Some("c:/users/dev/pandora-home/"));
        assert_eq!(ep1, ep2);
    }

    #[test]
    fn socket_override_takes_precedence_over_home() {
        let res = resolve_endpoint_with(Some("custom-socket"), Some("/tmp/pandora-a"), |_| {
            panic!("platform resolver should not be called")
        })
        .unwrap();
        assert_eq!(res, "custom-socket");

        let fallback = resolve_endpoint_with(Some(""), Some("/tmp/pandora-a"), |home| {
            Ok(windows_endpoint_for("dev", home))
        })
        .unwrap();
        assert_ne!(fallback, "pandora-core-dev");
    }
}
