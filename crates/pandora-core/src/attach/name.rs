use std::path::{Path, PathBuf};

const MAX_NAME_LEN: usize = 80;
const FALLBACK_NAME: &str = "lampiran";

pub fn safe_name(original: &str) -> String {
    let base = original.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_start_matches('.');
    if trimmed.is_empty() {
        return FALLBACK_NAME.to_owned();
    }
    truncate_preserving_ext(trimmed)
}

fn truncate_preserving_ext(name: &str) -> String {
    if name.len() <= MAX_NAME_LEN {
        return name.to_owned();
    }
    if let Some(dot) = name.rfind('.') {
        let ext = &name[dot..];
        if dot > 0 && ext.len() < MAX_NAME_LEN {
            let stem_len = MAX_NAME_LEN - ext.len();
            return format!("{}{ext}", &name[..stem_len]);
        }
    }
    name[..MAX_NAME_LEN].to_owned()
}

pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
        _ => (name, ""),
    };
    let mut n = 2usize;
    loop {
        let candidate = dir.join(format!("{stem}-{n}{ext}"));
        if !candidate.exists() {
            return candidate;
        }
        n += 1;
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU64, Ordering};

    use super::*;

    static SEQ: AtomicU64 = AtomicU64::new(1);

    #[test]
    fn safe_name_sanitizes_paths_chars_dots_and_length() {
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(
            safe_name("laporan akhir (final).docx"),
            "laporan_akhir__final_.docx"
        );
        assert_eq!(safe_name(".hidden"), "hidden");
        assert_eq!(safe_name("..."), "lampiran");
        assert_eq!(safe_name(""), "lampiran");

        let long = format!("{}.docx", "a".repeat(200));
        let out = safe_name(&long);
        assert!(out.len() <= 80);
        assert!(out.ends_with(".docx"));
        assert_eq!(out.len(), 80);
    }

    #[test]
    fn unique_path_appends_incrementing_suffix() {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("pandora-name-{}-{id}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let p1 = unique_path(&dir, "report.txt");
        assert_eq!(p1, dir.join("report.txt"));
        std::fs::write(&p1, b"1").unwrap();

        let p2 = unique_path(&dir, "report.txt");
        assert_eq!(p2, dir.join("report-2.txt"));
        std::fs::write(&p2, b"2").unwrap();

        let p3 = unique_path(&dir, "report.txt");
        assert_eq!(p3, dir.join("report-3.txt"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
