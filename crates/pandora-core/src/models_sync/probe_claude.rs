use std::collections::HashSet;
use std::path::Path;

use regex::Regex;
use serde_json::Value;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWriteExt, BufReader};

use super::run::{spawn_probe_command, ProbeTempDir, PROBE_TIMEOUT};
use super::{effort_label, ProbeResult};
use crate::session::adapter::ModelOption;

const REQUEST_ID: &str = "pandora-model-list";
const LIST_MODELS_REQ: &str = r#"{"type":"control_request","request_id":"pandora-model-list","request":{"subtype":"list_models"}}"#;

pub async fn probe(bin: &Path) -> Result<ProbeResult, String> {
    let temp_dir = ProbeTempDir::create()?;
    let args = [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--strict-mcp-config",
        "--settings",
        r#"{"disableAllHooks":true}"#,
    ];
    let mut child = spawn_probe_command(bin, &args, temp_dir.path(), &[])?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "failed to capture claude stdin".to_owned())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "failed to capture claude stdout".to_owned())?;

    let fut = async {
        stdin
            .write_all(format!("{LIST_MODELS_REQ}\n").as_bytes())
            .await
            .map_err(|err| format!("claude write failed: {err}"))?;
        stdin
            .flush()
            .await
            .map_err(|err| format!("claude flush failed: {err}"))?;
        drop(stdin);
        let mut reader = BufReader::new(stdout);
        read_claude_response(&mut reader).await
    };

    tokio::time::timeout(PROBE_TIMEOUT, fut)
        .await
        .map_err(|_| "claude probe timed out after 20s".to_owned())?
}

async fn read_claude_response<R: AsyncBufRead + Unpin>(
    stdout: &mut R,
) -> Result<ProbeResult, String> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = stdout
            .read_line(&mut line)
            .await
            .map_err(|err| format!("claude read failed: {err}"))?;
        if n == 0 {
            return Err("claude exited before returning model list".to_owned());
        }
        if let Some(res) = parse_claude_line(&line) {
            return res;
        }
    }
}

pub fn parse_claude_line(raw_line: &str) -> Option<Result<ProbeResult, String>> {
    let cleaned = strip_escape_prefixes(raw_line);
    if !cleaned.starts_with('{') || !cleaned.contains("request_id") {
        return None;
    }
    let val: Value = serde_json::from_str(&cleaned).ok()?;
    if val.get("type").and_then(Value::as_str) != Some("control_response") {
        return None;
    }
    let resp = val.get("response")?;
    if resp.get("request_id").and_then(Value::as_str) != Some(REQUEST_ID) {
        return None;
    }
    match resp.get("subtype").and_then(Value::as_str) {
        Some("success") => {
            let models = resp
                .get("response")
                .and_then(|r| r.get("models"))
                .and_then(Value::as_array);
            Some(parse_claude_models(
                models.map(Vec::as_slice).unwrap_or(&[]),
            ))
        }
        Some("error") => {
            let msg = resp
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("claude list_models returned error");
            Some(Err(msg.to_owned()))
        }
        _ => None,
    }
}

pub fn parse_claude_models(rows: &[Value]) -> Result<ProbeResult, String> {
    let mut seen = HashSet::new();
    let mut result = ProbeResult::default();
    let mut default_resolved: Option<String> = None;
    let mut update_hints: Vec<String> = Vec::new();

    for row in rows {
        let Some(id) = row
            .get("value")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        if id == "default" {
            default_resolved = row
                .get("resolvedModel")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned);
            continue;
        }
        if !seen.insert(id.to_owned()) {
            continue;
        }
        let disabled = row.get("disabled").and_then(Value::as_bool) == Some(true);
        let unavailable = if disabled {
            if let Some(hint) = update_hint(row) {
                update_hints.push(hint);
            }
            Some(row_description(row).unwrap_or("Unavailable").to_owned())
        } else {
            None
        };
        let raw_name = row
            .get("displayName")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(id);
        let name = detailed_name(&strip_claude_prefix(raw_name), row);
        result.models.push(ModelOption {
            id: id.to_owned(),
            name,
            unavailable,
        });
        if !disabled {
            if let Some(efforts) = parse_claude_efforts(row) {
                result.model_efforts.insert(id.to_owned(), efforts);
            }
        }
    }
    if !update_hints.is_empty() {
        result.update_hint = Some(update_hints.join("; "));
    }
    let _ = default_resolved;
    if result.models.is_empty() {
        return Err("claude list_models returned no models".to_owned());
    }
    Ok(result)
}

fn parse_claude_efforts(row: &Value) -> Option<Vec<ModelOption>> {
    if row.get("supportsEffort").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    let arr = row.get("supportedEffortLevels")?.as_array()?;
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in arr {
        let Some(level) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        if seen.insert(level.to_owned()) {
            out.push(ModelOption::new(level, effort_label(level)));
        }
    }
    (!out.is_empty()).then_some(out)
}

fn row_description(row: &Value) -> Option<&str> {
    row.get("description")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

fn update_hint(row: &Value) -> Option<String> {
    let desc = row_description(row)?;
    desc.to_ascii_lowercase()
        .contains("update to")
        .then(|| desc.to_owned())
}

/// Alias rows are named "Opus"; the version lives in the description ("Opus 5 · Best for ...").
fn detailed_name(name: &str, row: &Value) -> String {
    if name.chars().any(|c| c.is_ascii_digit()) {
        return name.to_owned();
    }
    let lead = row
        .get("description")
        .and_then(Value::as_str)
        .and_then(|d| d.split('·').next())
        .map(str::trim)
        .unwrap_or("");
    let same_family = lead
        .to_ascii_lowercase()
        .starts_with(&name.to_ascii_lowercase());
    if same_family && lead.chars().any(|c| c.is_ascii_digit()) {
        lead.to_owned()
    } else {
        name.to_owned()
    }
}

fn strip_claude_prefix(name: &str) -> String {
    let Ok(re) = Regex::new(r"(?i)^Claude [a-z]+ \d") else {
        return name.to_owned();
    };
    if re.is_match(name) {
        name.strip_prefix("Claude ")
            .or_else(|| name.strip_prefix("claude "))
            .unwrap_or(name)
            .to_owned()
    } else {
        name.to_owned()
    }
}

fn strip_escape_prefixes(raw: &str) -> String {
    let mut s = raw.trim();
    loop {
        if let Some(rest) = s.strip_prefix('\u{1b}') {
            if let Some(after_csi) = rest.strip_prefix('[') {
                if let Some(end) = after_csi.find(|c: char| ('@'..='~').contains(&c)) {
                    s = after_csi[end + 1..].trim_start();
                    continue;
                }
            }
            if let Some(after_osc) = rest.strip_prefix(']') {
                if let Some(end) = after_osc.find('\u{07}') {
                    s = after_osc[end + 1..].trim_start();
                    continue;
                }
            }
            s = rest.trim_start();
            continue;
        }
        break;
    }
    s.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_claude_success_with_default_disabled_and_efforts() {
        let line = "\x1b[2K\x1b[G{\"type\":\"control_response\",\"response\":{\"subtype\":\"success\",\"request_id\":\"pandora-model-list\",\"response\":{\"models\":[{\"value\":\"default\",\"displayName\":\"Default\",\"resolvedModel\":\"claude-sonnet-4-5\"},{\"value\":\"claude-sonnet-4-5\",\"displayName\":\"Claude Sonnet 4.5\",\"supportsEffort\":true,\"supportedEffortLevels\":[\"low\",\"medium\",\"high\",\"xhigh\"]},{\"value\":\"claude-disabled\",\"displayName\":\"Disabled\",\"disabled\":true},{\"value\":\"claude-haiku-3-5\",\"displayName\":\"Claude Haiku 3.5\",\"supportsEffort\":false}]}}}";
        let res = parse_claude_line(line).unwrap().unwrap();
        assert_eq!(res.models.len(), 3);
        assert_eq!(res.models[0].id, "claude-sonnet-4-5");
        assert_eq!(res.models[0].name, "Sonnet 4.5");
        assert_eq!(res.models[0].unavailable, None);
        assert_eq!(res.models[1].id, "claude-disabled");
        assert_eq!(res.models[1].name, "Disabled");
        assert_eq!(res.models[1].unavailable.as_deref(), Some("Unavailable"));
        assert_eq!(res.models[2].id, "claude-haiku-3-5");
        assert_eq!(res.models[2].name, "Haiku 3.5");
        assert_eq!(res.models[2].unavailable, None);
        assert_eq!(
            res.model_efforts["claude-sonnet-4-5"],
            vec![
                ModelOption::new("low", "Low"),
                ModelOption::new("medium", "Medium"),
                ModelOption::new("high", "High"),
                ModelOption::new("xhigh", "Extra high"),
            ]
        );
        assert!(!res.model_efforts.contains_key("claude-disabled"));
        assert!(!res.model_efforts.contains_key("claude-haiku-3-5"));
    }

    #[test]
    fn keeps_disabled_models_in_order_and_joins_update_hints() {
        let rows: Vec<Value> = serde_json::from_str(
            r#"[
                {"value":"sonnet","displayName":"Sonnet 5","supportsEffort":true,"supportedEffortLevels":["medium","high"]},
                {"value":"fable","displayName":"Fable 5"},
                {"value":"opus","displayName":"Opus","description":"Opus 5 · Best for everyday"},
                {"value":"haiku","displayName":"Haiku","description":"Haiku 4.5 · Fastest"},
                {"value":"cc-update-required-0","displayName":"Fable 5.1","disabled":true,"supportsEffort":true,"supportedEffortLevels":["high"],"description":"Update to 2.1.255+ to use Fable 5.1"},
                {"value":"cc-update-required-1","displayName":"Opus 5.5","disabled":true,"description":"Update to 2.1.280+ to use Opus 5.5"}
            ]"#,
        )
        .unwrap();
        let res = parse_claude_models(&rows).unwrap();
        assert_eq!(res.models.len(), 6);
        assert_eq!(res.models[2].name, "Opus 5");
        assert_eq!(res.models[3].name, "Haiku 4.5");
        assert_eq!(res.models[4].id, "cc-update-required-0");
        assert_eq!(res.models[4].name, "Fable 5.1");
        assert_eq!(
            res.models[4].unavailable.as_deref(),
            Some("Update to 2.1.255+ to use Fable 5.1")
        );
        assert_eq!(res.models[5].id, "cc-update-required-1");
        assert_eq!(res.models[5].name, "Opus 5.5");
        assert_eq!(
            res.models[5].unavailable.as_deref(),
            Some("Update to 2.1.280+ to use Opus 5.5")
        );
        assert!(!res.model_efforts.contains_key("cc-update-required-0"));
        assert_eq!(
            res.update_hint.as_deref(),
            Some("Update to 2.1.255+ to use Fable 5.1; Update to 2.1.280+ to use Opus 5.5")
        );
    }

    #[test]
    fn parses_claude_error_response() {
        let line = r#"{"type":"control_response","response":{"subtype":"error","request_id":"pandora-model-list","error":"unauthorized"}}"#;
        let err = parse_claude_line(line).unwrap().unwrap_err();
        assert_eq!(err, "unauthorized");
    }
}
