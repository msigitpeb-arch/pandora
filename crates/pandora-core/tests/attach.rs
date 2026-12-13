use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};

use pandora_core::attach::add_attachment;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

static SEQ: AtomicU64 = AtomicU64::new(1);

struct TempRepo {
    root: PathBuf,
    repo: PathBuf,
    src_dir: PathBuf,
}

impl TempRepo {
    fn new(label: &str) -> Self {
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "pandora-attach-test-{label}-{}-{id}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let repo = root.join("repo");
        let src_dir = root.join("src");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&src_dir).unwrap();
        git(&repo, &["init", "-b", "main"]);
        git(&repo, &["config", "user.name", "Test"]);
        git(&repo, &["config", "user.email", "test@example.com"]);
        std::fs::write(repo.join("README.md"), "init\n").unwrap();
        git(&repo, &["add", "README.md"]);
        git(&repo, &["commit", "-m", "initial"]);
        Self {
            root,
            repo,
            src_dir,
        }
    }
}

impl Drop for TempRepo {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(dir)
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
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

#[test]
fn add_regular_file_copies_and_updates_git_exclude() {
    let ws = TempRepo::new("regular");
    let src = ws.src_dir.join("notes.txt");
    std::fs::write(&src, "hello attachment\n").unwrap();

    let info = add_attachment(&ws.repo, &src, false).unwrap();
    assert_eq!(info.original_name, "notes.txt");
    assert_eq!(
        info.stored_path,
        ws.repo.join(".pandora").join("lampiran").join("notes.txt")
    );
    assert_eq!(
        std::fs::read_to_string(&info.stored_path).unwrap(),
        "hello attachment\n"
    );
    assert!(info.sensitive.is_none());
    assert!(info.warnings.is_empty());

    let exclude_rel = git(&ws.repo, &["rev-parse", "--git-path", "info/exclude"]);
    let exclude = std::fs::read_to_string(ws.repo.join(exclude_rel)).unwrap();
    assert!(exclude.lines().any(|l| l.trim() == ".pandora/"));
    assert!(git(&ws.repo, &["status", "--porcelain"]).is_empty());
}

#[test]
fn add_duplicate_name_creates_numbered_copy() {
    let ws = TempRepo::new("dup");
    let src = ws.src_dir.join("notes.txt");
    std::fs::write(&src, "v1").unwrap();
    let first = add_attachment(&ws.repo, &src, false).unwrap();
    assert_eq!(first.stored_path.file_name().unwrap(), "notes.txt");

    std::fs::write(&src, "v2").unwrap();
    let second = add_attachment(&ws.repo, &src, false).unwrap();
    assert_eq!(second.stored_path.file_name().unwrap(), "notes-2.txt");
}

#[test]
fn add_sensitive_file_respects_allow_flag() {
    let ws = TempRepo::new("sensitive");
    let env_file = ws.src_dir.join(".env");
    std::fs::write(&env_file, "SECRET=123\n").unwrap();

    let err = add_attachment(&ws.repo, &env_file, false).unwrap_err();
    assert!(err.to_string().contains("sensitive file"));
    assert!(!ws.repo.join(".pandora").join("lampiran").exists());

    let info = add_attachment(&ws.repo, &env_file, true).unwrap();
    assert!(info.sensitive.is_some());
    assert!(info.stored_path.exists());
}

#[test]
fn add_docx_creates_markdown_sibling() {
    let ws = TempRepo::new("docx");
    let docx = ws.src_dir.join("doc.docx");
    let file = File::create(&docx).unwrap();
    let mut zip = ZipWriter::new(file);
    zip.start_file("word/document.xml", SimpleFileOptions::default())
        .unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Judul</w:t></w:r></w:p>
    <w:p><w:r><w:t>Isi paragraf</w:t></w:r></w:p>
  </w:body>
</w:document>"#,
    )
    .unwrap();
    zip.finish().unwrap();

    let info = add_attachment(&ws.repo, &docx, false).unwrap();
    assert_eq!(info.converted.len(), 1);
    let md_path = ws.repo.join(".pandora").join("lampiran").join("doc.md");
    assert_eq!(info.converted[0], md_path);
    assert_eq!(
        std::fs::read_to_string(&md_path).unwrap(),
        "# Judul\nIsi paragraf"
    );
}
