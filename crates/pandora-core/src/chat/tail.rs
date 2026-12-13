use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::PathBuf;

use super::claude::parse_line;
use super::message::ChatMessage;

#[derive(Debug, Clone)]
pub struct TranscriptTail {
    pub path: PathBuf,
    pub offset: u64,
    pub partial: String,
}

impl TranscriptTail {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            offset: 0,
            partial: String::new(),
        }
    }

    pub fn poll(&mut self) -> io::Result<Vec<ChatMessage>> {
        let mut file = File::open(&self.path)?;
        let len = file.metadata()?.len();
        if len < self.offset {
            self.offset = 0;
            self.partial.clear();
        }
        if len == self.offset {
            return Ok(Vec::new());
        }
        file.seek(SeekFrom::Start(self.offset))?;
        let mut buf = Vec::new();
        file.read_to_end(&mut buf)?;
        self.offset += buf.len() as u64;
        self.partial.push_str(&String::from_utf8_lossy(&buf));
        Ok(self.drain_complete_lines())
    }

    fn drain_complete_lines(&mut self) -> Vec<ChatMessage> {
        let mut out = Vec::new();
        while let Some(pos) = self.partial.find('\n') {
            let line = self.partial[..pos].trim_end_matches('\r').to_owned();
            self.partial.drain(..=pos);
            out.extend(parse_line(&line));
        }
        out
    }
}
