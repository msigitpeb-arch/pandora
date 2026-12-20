use std::collections::VecDeque;
use std::sync::{Arc, Mutex, OnceLock};

use regex::Regex;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::ChildStderr;

const MAX_STDERR_LINES: usize = 20;
const MAX_ERR_CHARS: usize = 500;
const TAIL_LINES_IN_ERR: usize = 3;
const MAX_LOG_LINE_CHARS: usize = 200;
const MAX_LOG_TAIL_CHARS: usize = 600;
const REDACTED: &str = "[redacted]";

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
                let redacted = redact_for_log(&line);
                tracing::debug!(orchestrator_id = orch_id, stderr = %redacted, "agent stderr");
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

    pub fn redacted_tail(&self, count: usize) -> String {
        let joined = self
            .last_lines(count)
            .into_iter()
            .map(|line| redact_for_log(&line))
            .collect::<Vec<_>>()
            .join(" | ");
        truncate_chars(&joined, MAX_LOG_TAIL_CHARS)
    }
}

struct LogRedactors {
    bearer: Option<Regex>,
    sk_key: Option<Regex>,
    kv_secret: Option<Regex>,
    long_token: Option<Regex>,
}

fn log_redactors() -> &'static LogRedactors {
    static REDACTORS: OnceLock<LogRedactors> = OnceLock::new();
    REDACTORS.get_or_init(|| LogRedactors {
        bearer: Regex::new(r"(?i)\bbearer\s+\S+").ok(),
        sk_key: Regex::new(r"sk-[A-Za-z0-9_-]{16,}").ok(),
        kv_secret: Regex::new(
            r#"(?i)("?[A-Za-z0-9_.-]*(?:api_key|apikey|api-key|token|secret|password)[A-Za-z0-9_.-]*"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)"#,
        )
        .ok(),
        long_token: Regex::new(r"[A-Za-z0-9+/=_-]{32,}").ok(),
    })
}

pub fn redact_for_log(line: &str) -> String {
    let r = log_redactors();
    let mut s = line.to_owned();
    if let Some(re) = &r.bearer {
        s = re.replace_all(&s, REDACTED).into_owned();
    }
    if let Some(re) = &r.sk_key {
        s = re.replace_all(&s, REDACTED).into_owned();
    }
    if let Some(re) = &r.kv_secret {
        s = re.replace_all(&s, "${1}[redacted]").into_owned();
    }
    if let Some(re) = &r.long_token {
        s = re.replace_all(&s, REDACTED).into_owned();
    }
    truncate_with_ellipsis(&s, MAX_LOG_LINE_CHARS)
}

fn truncate_with_ellipsis(s: &str, max_chars: usize) -> String {
    let mut chars = s.chars();
    let prefix: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{prefix}…")
    } else {
        prefix
    }
}

pub(crate) fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_owned();
    }
    s.chars().take(max_chars).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_secrets_and_preserves_plain_errors() {
        let bearer = redact_for_log("Authorization: Bearer secret-jwt-token-123");
        assert!(!bearer.contains("secret-jwt-token-123"));
        assert!(bearer.contains("[redacted]"));

        let sk = redact_for_log("invalid key sk-ant-api03-1234567890abcdef");
        assert!(!sk.contains("sk-ant-api03"));
        assert!(sk.contains("[redacted]"));

        let env_kv = redact_for_log("ANTHROPIC_API_KEY=my-secret-value");
        assert_eq!(env_kv, "ANTHROPIC_API_KEY=[redacted]");

        let json_kv = redact_for_log(r#"{"token": "my-secret-token"}"#);
        assert!(!json_kv.contains("my-secret-token"));
        assert!(json_kv.contains(r#""token": [redacted]"#));

        let long_raw = redact_for_log("raw=0123456789abcdef0123456789abcdef01234567");
        assert!(!long_raw.contains("0123456789abcdef0123456789abcdef"));
        assert!(long_raw.contains("[redacted]"));

        assert_eq!(
            redact_for_log("Error: connection refused"),
            "Error: connection refused"
        );
    }

    #[test]
    fn truncates_long_line_and_redacted_tail() {
        let long_line = "err ".repeat(125);
        let redacted = redact_for_log(&long_line);
        assert!(redacted.chars().count() <= 201);
        assert!(redacted.ends_with('…'));

        let buf = StderrBuffer::default();
        for i in 0..4 {
            buf.push(format!("{i}: {}", "x ".repeat(120)));
        }
        let tail = buf.redacted_tail(4);
        assert!(tail.chars().count() <= 600);
    }
}
