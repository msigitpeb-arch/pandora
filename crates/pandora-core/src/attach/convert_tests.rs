use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};

use rust_xlsxwriter::Workbook;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

use super::*;

static SEQ: AtomicU64 = AtomicU64::new(1);

fn temp_dir(label: &str) -> PathBuf {
    let id = SEQ.fetch_add(1, Ordering::Relaxed);
    let dir =
        std::env::temp_dir().join(format!("pandora-conv-{label}-{}-{id}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn write_minimal_zip(path: &Path, entry_name: &str, data: &[u8]) {
    let file = File::create(path).unwrap();
    let mut zip = ZipWriter::new(file);
    zip.start_file(entry_name, SimpleFileOptions::default())
        .unwrap();
    zip.write_all(data).unwrap();
    zip.finish().unwrap();
}

#[test]
fn docx_converts_heading_and_paragraph_to_markdown() {
    let dir = temp_dir("docx");
    let docx = dir.join("sample.docx");
    let xml = br#"<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Judul</w:t></w:r></w:p>
    <w:p><w:r><w:t>Isi paragraf</w:t></w:r></w:p>
  </w:body>
</w:document>"#;
    write_minimal_zip(&docx, "word/document.xml", xml);

    let md = docx_to_markdown(&docx).unwrap();
    assert_eq!(md, "# Judul\nIsi paragraf");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn xlsx_converts_sheet_to_csv() {
    let dir = temp_dir("xlsx");
    let xlsx = dir.join("book.xlsx");
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    ws.set_name("Data").unwrap();
    ws.write_string(0, 0, "nama").unwrap();
    ws.write_string(0, 1, "angka").unwrap();
    ws.write_string(1, 0, "a").unwrap();
    ws.write_number(1, 1, 1).unwrap();
    wb.save(&xlsx).unwrap();

    let files = xlsx_to_csv(&xlsx, &dir, "book").unwrap();
    assert_eq!(files, vec![dir.join("book.data.csv")]);
    let content = std::fs::read_to_string(&files[0]).unwrap();
    assert_eq!(content, "nama,angka\na,1\n");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn docx_rejects_oversized_decompressed_xml() {
    let dir = temp_dir("bomb");
    let docx = dir.join("bomb.docx");
    let oversized = vec![b' '; MAX_DECOMPRESSED_BYTES + 1024];
    write_minimal_zip(&docx, "word/document.xml", &oversized);

    let err = docx_to_markdown(&docx).unwrap_err();
    assert!(err.to_string().contains("50 MiB"));

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn xlsx_rejects_oversized_decompressed_zip() {
    let dir = temp_dir("xlsx-bomb");
    let xlsx = dir.join("bomb.xlsx");
    let oversized = vec![b' '; MAX_DECOMPRESSED_BYTES + 1024];
    write_minimal_zip(&xlsx, "xl/workbook.xml", &oversized);

    let err = xlsx_to_csv(&xlsx, &dir, "bomb").unwrap_err();
    assert!(err
        .to_string()
        .contains("decompressed xlsx exceeds 50 MiB limit"));

    let _ = std::fs::remove_dir_all(&dir);
}
