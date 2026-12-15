use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime};

use super::*;

static SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("pandora-avatar-test-{}-{id}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn parses_github_https_and_ssh_origins() {
    assert_eq!(
        parse_github_origin("https://github.com/octocat/Hello-World.git"),
        Some(GitHubSlug {
            owner: "octocat".into(),
            repo: "Hello-World".into()
        })
    );
    assert_eq!(
        parse_github_origin("https://github.com/octo-1/my.repo/"),
        Some(GitHubSlug {
            owner: "octo-1".into(),
            repo: "my.repo".into()
        })
    );
    assert_eq!(
        parse_github_origin("git@github.com:octocat/Hello-World.git"),
        Some(GitHubSlug {
            owner: "octocat".into(),
            repo: "Hello-World".into()
        })
    );
    assert_eq!(
        parse_github_origin("git@github.com:octocat/Hello-World"),
        Some(GitHubSlug {
            owner: "octocat".into(),
            repo: "Hello-World".into()
        })
    );
    assert_eq!(
        parse_github_origin("ssh://git@github.com/octocat/Hello-World.git"),
        Some(GitHubSlug {
            owner: "octocat".into(),
            repo: "Hello-World".into()
        })
    );
}

#[test]
fn rejects_non_github_and_malformed_origins() {
    assert_eq!(
        parse_github_origin("http://github.com/octocat/repo.git"),
        None
    );
    assert_eq!(
        parse_github_origin("https://gitlab.com/octocat/repo.git"),
        None
    );
    assert_eq!(parse_github_origin("git@gitlab.com:octocat/repo.git"), None);
    assert_eq!(
        parse_github_origin("https://evil-github.com/octocat/repo.git"),
        None
    );
    assert_eq!(
        parse_github_origin("https://github.com.evil.com/octocat/repo.git"),
        None
    );
    assert_eq!(
        parse_github_origin("https://github.com:8443/octocat/repo.git"),
        None
    );
    assert_eq!(parse_github_origin("https://github.com/octocat"), None);
    assert_eq!(
        parse_github_origin("https://github.com/octocat/repo/extra"),
        None
    );
    assert_eq!(
        parse_github_origin("https://github.com/octocat/repo?x=1"),
        None
    );
}

#[test]
fn validates_github_owner_rules() {
    assert!(is_valid_github_owner("a"));
    assert!(is_valid_github_owner("octo-cat-99"));
    assert!(is_valid_github_owner(&"a".repeat(39)));
    assert!(!is_valid_github_owner(""));
    assert!(!is_valid_github_owner(&"a".repeat(40)));
    assert!(!is_valid_github_owner("bad_owner"));
    assert!(!is_valid_github_owner("bad.owner"));
    assert!(!is_valid_github_owner("../evil"));
}

#[test]
fn validates_redirect_allowlist_and_response_limits() {
    assert!(is_allowed_redirect_url(
        "https://avatars.githubusercontent.com/u/583231?s=64&v=4"
    ));
    assert!(!is_allowed_redirect_url(
        "http://avatars.githubusercontent.com/u/1"
    ));
    assert!(!is_allowed_redirect_url("https://github.com/octocat"));
    assert!(!is_allowed_redirect_url(
        "https://avatars.githubusercontent.com.evil.com/u/1"
    ));
    assert!(!is_allowed_redirect_url(
        "https://user@avatars.githubusercontent.com/u/1"
    ));

    let small = vec![1u8; 16];
    assert_eq!(
        validate_avatar_response(Some("image/png"), Some(16), &small),
        Some((AvatarFormat::Png, "image/png"))
    );
    assert_eq!(
        validate_avatar_response(Some("image/jpeg; charset=utf-8"), None, &small),
        Some((AvatarFormat::Jpeg, "image/jpeg"))
    );
    assert_eq!(
        validate_avatar_response(Some("image/webp"), Some(16), &small),
        Some((AvatarFormat::Webp, "image/webp"))
    );
    assert_eq!(
        validate_avatar_response(Some("image/svg+xml"), Some(16), &small),
        None
    );
    assert_eq!(
        validate_avatar_response(Some("text/html"), Some(16), &small),
        None
    );
    assert_eq!(validate_avatar_response(None, Some(16), &small), None);
    assert_eq!(
        validate_avatar_response(
            Some("image/png"),
            Some((MAX_AVATAR_BYTES + 1) as u64),
            &small
        ),
        None
    );

    let exact_max = vec![2u8; MAX_AVATAR_BYTES];
    assert!(validate_avatar_response(Some("image/png"), None, &exact_max).is_some());
    let over_max = vec![2u8; MAX_AVATAR_BYTES + 1];
    assert_eq!(
        validate_avatar_response(Some("image/png"), None, &over_max),
        None
    );
    assert_eq!(
        validate_avatar_response(Some("image/png"), Some(0), &[]),
        None
    );
}

#[test]
fn cache_round_trip_and_expiry() {
    let tmp = TempDir::new();
    let payload = [0x89, b'P', b'N', b'G', 1, 2, 3, 4];
    write_cached_avatar(&tmp.0, "octocat", AvatarFormat::Png, &payload).unwrap();

    let now = SystemTime::now();
    let cached = read_cached_avatar(&tmp.0, "octocat", now).unwrap();
    assert_eq!(
        cached,
        encode_data_url(AvatarFormat::Png, &payload).unwrap()
    );

    let expired_at = now + AVATAR_CACHE_TTL + Duration::from_secs(60);
    assert_eq!(read_cached_avatar(&tmp.0, "octocat", expired_at), None);
}
