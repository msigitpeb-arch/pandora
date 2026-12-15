use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use base64::Engine;

pub const MAX_AVATAR_BYTES: usize = 64 * 1024;
pub const AVATAR_CACHE_TTL: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const HTTP_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_REDIRECTS: usize = 5;
const CACHE_EXTENSIONS: &[&str] = &["png", "jpeg", "jpg", "webp"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitHubSlug {
    pub owner: String,
    pub repo: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AvatarFormat {
    Png,
    Jpeg,
    Webp,
}

impl AvatarFormat {
    pub fn from_content_type(raw: &str) -> Option<Self> {
        let mime = raw.split(';').next()?.trim().to_ascii_lowercase();
        match mime.as_str() {
            "image/png" => Some(Self::Png),
            "image/jpeg" => Some(Self::Jpeg),
            "image/webp" => Some(Self::Webp),
            _ => None,
        }
    }

    pub fn from_ext(ext: &str) -> Option<Self> {
        match ext {
            "png" => Some(Self::Png),
            "jpeg" | "jpg" => Some(Self::Jpeg),
            "webp" => Some(Self::Webp),
            _ => None,
        }
    }

    pub fn mime_type(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
        }
    }

    pub fn ext(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpeg",
            Self::Webp => "webp",
        }
    }
}

pub fn is_valid_github_owner(owner: &str) -> bool {
    !owner.is_empty()
        && owner.len() <= 39
        && owner
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn is_valid_repo_name(repo: &str) -> bool {
    !repo.is_empty() && repo != "." && repo != ".." && !repo.chars().any(char::is_whitespace)
}

fn parse_owner_repo(path: &str) -> Option<GitHubSlug> {
    let trimmed = path.trim_end_matches('/');
    let mut parts = trimmed.split('/');
    let owner = parts.next()?;
    let raw_repo = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    let repo = raw_repo.strip_suffix(".git").unwrap_or(raw_repo);
    if !is_valid_github_owner(owner) || !is_valid_repo_name(repo) {
        return None;
    }
    Some(GitHubSlug {
        owner: owner.to_owned(),
        repo: repo.to_owned(),
    })
}

pub fn parse_github_origin(raw: &str) -> Option<GitHubSlug> {
    let url = raw.trim();
    if url.is_empty()
        || url.contains('?')
        || url.contains('#')
        || url.chars().any(char::is_whitespace)
    {
        return None;
    }
    if let Some(rest) = strip_prefix_ignore_ascii_case(url, "https://") {
        let (authority, path) = rest.split_once('/')?;
        let host = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
        if !host.eq_ignore_ascii_case("github.com") && !host.eq_ignore_ascii_case("github.com:443")
        {
            return None;
        }
        return parse_owner_repo(path);
    }
    if let Some(rest) = url.strip_prefix("git@github.com:") {
        return parse_owner_repo(rest);
    }
    if let Some(rest) = strip_prefix_ignore_ascii_case(url, "ssh://git@github.com/") {
        return parse_owner_repo(rest);
    }
    None
}

fn strip_prefix_ignore_ascii_case<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    let head = s.get(..prefix.len())?;
    if head.eq_ignore_ascii_case(prefix) {
        s.get(prefix.len()..)
    } else {
        None
    }
}

pub fn is_allowed_redirect_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    let Some(rest) = strip_prefix_ignore_ascii_case(trimmed, "https://") else {
        return false;
    };
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    if authority.contains('@') {
        return false;
    }
    let host = strip_default_https_port(authority);
    host.eq_ignore_ascii_case("avatars.githubusercontent.com")
}

fn strip_default_https_port(authority: &str) -> &str {
    authority.strip_suffix(":443").unwrap_or(authority)
}

pub fn validate_avatar_response(
    content_type: Option<&str>,
    content_length: Option<u64>,
    body: &[u8],
) -> Option<(AvatarFormat, &'static str)> {
    let fmt = content_type.and_then(AvatarFormat::from_content_type)?;
    if let Some(len) = content_length {
        if len > MAX_AVATAR_BYTES as u64 {
            return None;
        }
    }
    if body.is_empty() || body.len() > MAX_AVATAR_BYTES {
        return None;
    }
    Some((fmt, fmt.mime_type()))
}

pub fn encode_data_url(fmt: AvatarFormat, bytes: &[u8]) -> Option<String> {
    if bytes.is_empty() || bytes.len() > MAX_AVATAR_BYTES {
        return None;
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:{};base64,{encoded}", fmt.mime_type()))
}

fn cache_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("avatars")
}

pub(crate) fn read_cached_avatar(data_dir: &Path, owner: &str, now: SystemTime) -> Option<String> {
    if !is_valid_github_owner(owner) {
        return None;
    }
    let dir = cache_dir(data_dir);
    for ext in CACHE_EXTENSIONS {
        let path = dir.join(format!("{owner}.{ext}"));
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        let Ok(modified) = meta.modified() else {
            continue;
        };
        let Ok(age) = now.duration_since(modified) else {
            continue;
        };
        if age > AVATAR_CACHE_TTL || meta.len() == 0 || meta.len() > MAX_AVATAR_BYTES as u64 {
            continue;
        }
        let Ok(bytes) = std::fs::read(&path) else {
            continue;
        };
        let Some(fmt) = AvatarFormat::from_ext(ext) else {
            continue;
        };
        if let Some(url) = encode_data_url(fmt, &bytes) {
            return Some(url);
        }
    }
    None
}

pub(crate) fn write_cached_avatar(
    data_dir: &Path,
    owner: &str,
    fmt: AvatarFormat,
    bytes: &[u8],
) -> std::io::Result<()> {
    if !is_valid_github_owner(owner) || bytes.is_empty() || bytes.len() > MAX_AVATAR_BYTES {
        return Ok(());
    }
    let dir = cache_dir(data_dir);
    std::fs::create_dir_all(&dir)?;
    for ext in CACHE_EXTENSIONS {
        if *ext != fmt.ext() {
            let _ = std::fs::remove_file(dir.join(format!("{owner}.{ext}")));
        }
    }
    std::fs::write(dir.join(format!("{owner}.{}", fmt.ext())), bytes)
}

fn build_http_agent() -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(HTTP_TIMEOUT))
        .max_redirects(0)
        .http_status_as_error(false)
        .build();
    ureq::Agent::new_with_config(config)
}

fn read_bounded_body(mut body: ureq::Body) -> Option<Vec<u8>> {
    let mut buf = Vec::new();
    let mut reader = body.as_reader().take((MAX_AVATAR_BYTES + 1) as u64);
    reader.read_to_end(&mut buf).ok()?;
    if buf.is_empty() || buf.len() > MAX_AVATAR_BYTES {
        return None;
    }
    Some(buf)
}

fn fetch_avatar_bytes(owner: &str) -> Option<(AvatarFormat, Vec<u8>)> {
    let agent = build_http_agent();
    let mut url = format!("https://github.com/{owner}.png?size=64");
    for _ in 0..=MAX_REDIRECTS {
        let resp = agent.get(&url).call().ok()?;
        let status = resp.status().as_u16();
        if matches!(status, 301 | 302 | 303 | 307 | 308) {
            let loc = resp
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())?;
            if !is_allowed_redirect_url(loc) {
                return None;
            }
            url = loc.trim().to_owned();
            continue;
        }
        if status != 200 {
            return None;
        }
        let ct = resp
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        let cl = resp
            .headers()
            .get("content-length")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        if cl.is_some_and(|len| len > MAX_AVATAR_BYTES as u64) {
            return None;
        }
        let bytes = read_bounded_body(resp.into_body())?;
        let (fmt, _) = validate_avatar_response(ct.as_deref(), cl, &bytes)?;
        return Some((fmt, bytes));
    }
    None
}

pub fn fetch_project_avatar(data_dir: &Path, origin_url: Option<&str>) -> Option<String> {
    let slug = parse_github_origin(origin_url?)?;
    if let Some(cached) = read_cached_avatar(data_dir, &slug.owner, SystemTime::now()) {
        return Some(cached);
    }
    let (fmt, bytes) = fetch_avatar_bytes(&slug.owner)?;
    let _ = write_cached_avatar(data_dir, &slug.owner, fmt, &bytes);
    encode_data_url(fmt, &bytes)
}

#[cfg(test)]
#[path = "avatar_tests.rs"]
mod tests;
