use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::ChildStderr;

const MAX_STDERR_LINES: usize = 20;
const MAX_ERR_CHARS: usize = 500;
const TAIL_LINES_IN_ERR: usize = 3;

#[derive(Clone, Default)]
pub struct StderrBuffer {
    lines: Arc<Mutex<VecDeque<String>>>,
}

impl StderrBuffer {
    pub fn spawn_drain(orch_id: i64, stderr: ChildStderr) -> Self {
        let buf = Self::default();
        let cloned = buf.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                tracing::debug!(orchestrator_id = orch_id, stderr = %line, "agent stderr");
                cloned.push(line);
            }
        });
        buf
    }

    pub fn push(&self, line: String) {
        if let Ok(mut guard) = self.lines.lock() {
            if guard.len() >= MAX_STDERR_LINES {
                guard.pop_front();
            }
            guard.push_back(line);
        }
    }

    pub fn last_lines(&self, count: usize) -> Vec<String> {
        let Ok(guard) = self.lines.lock() else {
            return Vec::new();
        };
        let skip = guard.len().saturating_sub(count);
        guard.iter().skip(skip).cloned().collect()
    }

    pub fn format_error(&self, summary: &str) -> String {
        let tail = self.last_lines(TAIL_LINES_IN_ERR);
        let full = if tail.is_empty() {
            summary.to_owned()
        } else {
            format!("{summary}: {}", tail.join(" | "))
        };
        truncate_chars(&full, MAX_ERR_CHARS)
    }
}

pub(crate) fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_owned();
    }
    s.chars().take(max_chars).collect()
}
