use std::path::Path;

const HEAD_LIMIT: usize = 4096;

pub fn is_sensitive(path: &Path, head_bytes: &[u8]) -> Option<&'static str> {
    if let Some(reason) = check_filename(path) {
        return Some(reason);
    }
    check_content(head_bytes)
}

fn check_filename(path: &Path) -> Option<&'static str> {
    let name = path.file_name()?.to_str()?.to_ascii_lowercase();
    if name == ".env" || name.starts_with(".env.") {
        return Some("environment file");
    }
    let stripped = name.trim_start_matches('.');
    if stripped.starts_with("credentials") || name == "auth.json" {
        return Some("credentials file");
    }
    if name.ends_with(".pem")
        || name.ends_with(".key")
        || name.ends_with(".p12")
        || name.ends_with(".pfx")
    {
        return Some("key or certificate file");
    }
    if name.starts_with("id_rsa") || name.starts_with("id_ed25519") || name.starts_with("id_ecdsa")
    {
        return Some("SSH private key");
    }
    None
}

fn check_content(head_bytes: &[u8]) -> Option<&'static str> {
    let slice = &head_bytes[..head_bytes.len().min(HEAD_LIMIT)];
    let text = String::from_utf8_lossy(slice);
    if let Some(pos) = text.find("-----BEGIN") {
        if text[pos..].contains("PRIVATE KEY-----") {
            return Some("private key content");
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_sensitive_names_and_contents() {
        assert!(is_sensitive(Path::new(".env"), b"").is_some());
        assert!(is_sensitive(Path::new(".env.local"), b"").is_some());
        assert_eq!(
            is_sensitive(Path::new("Credentials.json"), b""),
            Some("credentials file")
        );
        assert_eq!(
            is_sensitive(Path::new(".credentials.json"), b""),
            Some("credentials file")
        );
        assert_eq!(
            is_sensitive(Path::new(".Credentials.JSON"), b""),
            Some("credentials file")
        );
        assert_eq!(
            is_sensitive(Path::new("auth.json"), b""),
            Some("credentials file")
        );
        assert_eq!(
            is_sensitive(Path::new("AUTH.json"), b""),
            Some("credentials file")
        );
        assert_eq!(is_sensitive(Path::new("author.json"), b""), None);
        assert_eq!(is_sensitive(Path::new("auth.json.bak"), b""), None);
        assert!(is_sensitive(Path::new("server.pem"), b"").is_some());
        assert!(is_sensitive(Path::new("id_ed25519"), b"").is_some());
        assert!(is_sensitive(
            Path::new("key.txt"),
            b"-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n"
        )
        .is_some());
        assert!(is_sensitive(Path::new("notes.txt"), b"hello world\n").is_none());
    }
}
