use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use calamine::{open_workbook_auto, Data, Reader as _};
use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use zip::ZipArchive;

use crate::CoreError;

pub const MAX_DECOMPRESSED_BYTES: usize = 50 * 1024 * 1024;

pub fn docx_to_markdown(src: &Path) -> Result<String, CoreError> {
    let xml = read_zip_entry_limited(src, "word/document.xml", MAX_DECOMPRESSED_BYTES)?;
    parse_document_xml(&xml)
}

fn read_zip_entry_limited(
    src: &Path,
    entry_name: &str,
    limit: usize,
) -> Result<Vec<u8>, CoreError> {
    let file = File::open(src)?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| CoreError::Invalid(format!("invalid zip: {e}")))?;
    let entry = archive
        .by_name(entry_name)
        .map_err(|e| CoreError::Invalid(format!("missing {entry_name}: {e}")))?;
    let mut buf = Vec::new();
    entry.take((limit + 1) as u64).read_to_end(&mut buf)?;
    if buf.len() > limit {
        return Err(CoreError::Invalid(format!(
            "decompressed {entry_name} exceeds 50 MiB limit"
        )));
    }
    Ok(buf)
}

#[derive(Default)]
struct DocxState {
    in_p: bool,
    in_t: bool,
    heading: Option<u8>,
    para: String,
    lines: Vec<String>,
}

impl DocxState {
    fn flush_para(&mut self) {
        self.in_p = false;
        let text = std::mem::take(&mut self.para);
        let heading = self.heading.take();
        if text.is_empty() {
            self.lines.push(String::new());
            return;
        }
        let line = match heading {
            Some(1) => format!("# {text}"),
            Some(2) => format!("## {text}"),
            Some(3) => format!("### {text}"),
            _ => text,
        };
        self.lines.push(line);
    }
}

fn parse_document_xml(xml: &[u8]) -> Result<String, CoreError> {
    let mut reader = Reader::from_reader(xml);
    let mut state = DocxState::default();
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => handle_start(&mut state, &e),
            Ok(Event::Empty(e)) => handle_empty(&mut state, &e),
            Ok(Event::Text(e)) if state.in_p && state.in_t => {
                let text = e
                    .unescape()
                    .map_err(|err| CoreError::Invalid(format!("xml text error: {err}")))?;
                state.para.push_str(&text);
            }
            Ok(Event::End(e)) => handle_end(&mut state, e.local_name().as_ref()),
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(err) => return Err(CoreError::Invalid(format!("xml parse error: {err}"))),
        }
        buf.clear();
    }
    Ok(state.lines.join("\n"))
}

fn handle_start(state: &mut DocxState, e: &BytesStart<'_>) {
    match e.local_name().as_ref() {
        b"p" => {
            state.in_p = true;
            state.heading = None;
            state.para.clear();
        }
        b"pStyle" if state.in_p => state.heading = parse_heading_level(e),
        b"t" if state.in_p => state.in_t = true,
        _ => {}
    }
}

fn handle_empty(state: &mut DocxState, e: &BytesStart<'_>) {
    match e.local_name().as_ref() {
        b"p" => state.lines.push(String::new()),
        b"pStyle" if state.in_p => state.heading = parse_heading_level(e),
        _ => {}
    }
}

fn handle_end(state: &mut DocxState, local: &[u8]) {
    match local {
        b"t" => state.in_t = false,
        b"p" if state.in_p => state.flush_para(),
        _ => {}
    }
}

fn parse_heading_level(e: &BytesStart<'_>) -> Option<u8> {
    for attr in e.attributes().flatten() {
        if attr.key.local_name().as_ref() == b"val" {
            let val = attr.unescape_value().ok()?;
            return match val.as_ref() {
                "Heading1" => Some(1),
                "Heading2" => Some(2),
                "Heading3" => Some(3),
                _ => None,
            };
        }
    }
    None
}

pub fn xlsx_to_csv(src: &Path, out_dir: &Path, base_stem: &str) -> Result<Vec<PathBuf>, CoreError> {
    check_zip_total_size(src, MAX_DECOMPRESSED_BYTES)?;
    let mut wb = open_workbook_auto(src)
        .map_err(|e| CoreError::Invalid(format!("failed to open xlsx: {e}")))?;
    let sheets = wb.sheet_names();
    let mut created = Vec::with_capacity(sheets.len());
    for sheet in sheets {
        let range = wb
            .worksheet_range(&sheet)
            .map_err(|e| CoreError::Invalid(format!("failed to read sheet {sheet}: {e}")))?;
        let out_path = out_dir.join(format!("{base_stem}.{}.csv", sheet_slug(&sheet)));
        write_sheet_csv(&out_path, &range)?;
        created.push(out_path);
    }
    Ok(created)
}

fn check_zip_total_size(src: &Path, limit: usize) -> Result<(), CoreError> {
    let file = File::open(src)?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| CoreError::Invalid(format!("invalid zip: {e}")))?;
    let mut total: u64 = 0;
    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| CoreError::Invalid(format!("invalid zip entry: {e}")))?;
        total = total.saturating_add(entry.size());
        if total > limit as u64 {
            return Err(CoreError::Invalid(
                "decompressed xlsx exceeds 50 MiB limit".into(),
            ));
        }
    }
    Ok(())
}

fn write_sheet_csv(out_path: &Path, range: &calamine::Range<Data>) -> Result<(), CoreError> {
    let mut writer = csv::Writer::from_path(out_path)
        .map_err(|e| CoreError::Invalid(format!("csv create failed: {e}")))?;
    for row in range.rows() {
        let record: Vec<String> = row.iter().map(cell_to_string).collect();
        writer
            .write_record(&record)
            .map_err(|e| CoreError::Invalid(format!("csv write failed: {e}")))?;
    }
    writer
        .flush()
        .map_err(|e| CoreError::Invalid(format!("csv flush failed: {e}")))?;
    Ok(())
}

fn cell_to_string(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) | Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Float(f) => f.to_string(),
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt.to_string(),
        Data::Error(e) => format!("{e:?}"),
    }
}

fn sheet_slug(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut prev_dash = true;
    for ch in name.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() {
            out.push(lower);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.is_empty() {
        "sheet".to_owned()
    } else {
        out
    }
}

#[cfg(test)]
#[path = "convert_tests.rs"]
mod tests;
