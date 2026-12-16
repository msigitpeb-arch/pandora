use std::collections::HashSet;
use std::path::Path;

use serde_json::Value;

use super::run::run_oneshot_probe;
use super::{capitalize_first, ProbeResult};
use crate::session::adapter::ModelOption;

pub async fn probe(bin: &Path, cli_version: Option<&str>) -> Result<ProbeResult, String> {
    let verbose = should_use_verbose(cli_version);
    let args: &[&str] = if verbose {
        &["models", "--verbose"]
    } else {
        &["models"]
    };
    let out = run_oneshot_probe(bin, args, &[]).await?;
    if verbose {
        parse_opencode_verbose(&out)
    } else {
        parse_opencode_plain(&out)
    }
}

pub fn should_use_verbose(cli_version: Option<&str>) -> bool {
    let Some(raw) = cli_version else {
        return false;
    };
    parse_major_version(raw).is_some_and(|major| major < 2)
}

fn parse_major_version(raw: &str) -> Option<u64> {
    for token in raw.split(|c: char| c.is_whitespace() || c == 'v' || c == 'V') {
        let mut parts = token.split('.');
        let Ok(major) = parts.next()?.parse::<u64>() else {
            continue;
        };
        if parts.next().and_then(|p| p.parse::<u64>().ok()).is_some() {
            return Some(major);
        }
    }
    None
}

pub fn parse_opencode_plain(output: &str) -> Result<ProbeResult, String> {
    let mut seen = HashSet::new();
    let mut models = Vec::new();
    for line in output.lines() {
        let id = line.trim();
        if id.is_empty() || id.chars().any(char::is_whitespace) {
            continue;
        }
        if seen.insert(id.to_owned()) {
            models.push(ModelOption {
                id: id.to_owned(),
                name: id.to_owned(),
            });
        }
    }
    if models.is_empty() {
        return Err("opencode models output contained no models".to_owned());
    }
    Ok(ProbeResult {
        models,
        ..Default::default()
    })
}

pub fn parse_opencode_verbose(output: &str) -> Result<ProbeResult, String> {
    let lines: Vec<&str> = output.lines().collect();
    let mut seen = HashSet::new();
    let mut result = ProbeResult::default();
    let mut i = 0;

    while i < lines.len() {
        let Some(id) = parse_verbose_id(lines[i]) else {
            i += 1;
            continue;
        };
        let (meta_json, next_i) = read_json_block(&lines, i + 1);
        i = next_i;
        if !seen.insert(id.to_owned()) {
            continue;
        }
        let meta = meta_json.and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
        let name = resolve_verbose_name(id, meta.as_ref());
        result.models.push(ModelOption {
            id: id.to_owned(),
            name,
        });
        if let Some(efforts) = meta.as_ref().and_then(extract_variants_efforts) {
            result.model_efforts.insert(id.to_owned(), efforts);
        }
    }
    if result.models.is_empty() {
        return Err("opencode models --verbose output contained no models".to_owned());
    }
    Ok(result)
}

fn parse_verbose_id(line: &str) -> Option<&str> {
    let before_dash = line.split(" \u{2014} ").next().unwrap_or(line).trim();
    if before_dash.is_empty()
        || before_dash.starts_with('{')
        || before_dash.chars().any(char::is_whitespace)
    {
        return None;
    }
    let slash = before_dash.find('/')?;
    if slash == 0 || slash + 1 >= before_dash.len() {
        return None;
    }
    Some(before_dash)
}

fn read_json_block(lines: &[&str], start: usize) -> (Option<String>, usize) {
    let Some(first) = lines.get(start) else {
        return (None, start);
    };
    let trimmed_start = first.trim_start();
    if !trimmed_start.starts_with('{') {
        return (None, start);
    }
    let trimmed_end = first.trim_end();
    if trimmed_end == "{}" || (trimmed_end.ends_with('}') && trimmed_end.len() > 1) {
        return (Some(trimmed_start.to_owned()), start + 1);
    }
    let mut buf = String::from(trimmed_start);
    let mut idx = start + 1;
    while idx < lines.len() {
        buf.push('\n');
        buf.push_str(lines[idx]);
        if lines[idx].trim_end() == "}" {
            return (Some(buf), idx + 1);
        }
        idx += 1;
    }
    (Some(buf), idx)
}

fn resolve_verbose_name(id: &str, meta: Option<&Value>) -> String {
    let Some(name) = meta
        .and_then(|v| v.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return id.to_owned();
    };
    let provider = id.split('/').next().unwrap_or("");
    format!("{provider}/{name}")
}

fn extract_variants_efforts(meta: &Value) -> Option<Vec<ModelOption>> {
    let obj = meta.get("variants")?.as_object()?;
    if obj.is_empty() {
        return None;
    }
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for key in obj
        .keys()
        .map(String::as_str)
        .chain(std::iter::once("default"))
    {
        if seen.insert(key.to_owned()) {
            out.push(ModelOption {
                id: key.to_owned(),
                name: format_variant_label(key),
            });
        }
    }
    Some(out)
}

fn format_variant_label(key: &str) -> String {
    key.split(['-', '_'])
        .filter(|part| !part.is_empty())
        .map(capitalize_first)
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verbose_flag_depends_on_major_version() {
        assert!(should_use_verbose(Some("opencode v1.4.0")));
        assert!(should_use_verbose(Some("1.9.2")));
        assert!(!should_use_verbose(Some("opencode v2.0.0")));
        assert!(!should_use_verbose(Some("2.1.0")));
        assert!(!should_use_verbose(None));
    }

    #[test]
    fn parses_plain_opencode_models() {
        let out = "\nopenai/gpt-5\nanthropic/claude-sonnet-4\n  \ninvalid line with spaces\nopenai/gpt-5\n";
        let res = parse_opencode_plain(out).unwrap();
        assert_eq!(res.models.len(), 2);
        assert_eq!(res.models[0].id, "openai/gpt-5");
        assert_eq!(res.models[0].name, "openai/gpt-5");
        assert_eq!(res.models[1].id, "anthropic/claude-sonnet-4");
    }

    #[test]
    fn parses_verbose_with_multiline_empty_and_broken_json() {
        let out = "\
anthropic/claude-sonnet-4 \u{2014} active
{
  \"name\": \"Claude Sonnet 4\",
  \"variants\": {
    \"high\": {},
    \"low_effort\": {}
  }
}
openai/gpt-5
{}
broken/model-x
{
  not valid json
}
anthropic/claude-sonnet-4
{
  \"name\": \"Duplicate Should Be Ignored\"
}
";
        let res = parse_opencode_verbose(out).unwrap();
        assert_eq!(res.models.len(), 3);
        assert_eq!(res.models[0].id, "anthropic/claude-sonnet-4");
        assert_eq!(res.models[0].name, "anthropic/Claude Sonnet 4");
        assert_eq!(res.models[1].id, "openai/gpt-5");
        assert_eq!(res.models[1].name, "openai/gpt-5");
        assert_eq!(res.models[2].id, "broken/model-x");
        assert_eq!(res.models[2].name, "broken/model-x");

        let efforts = &res.model_efforts["anthropic/claude-sonnet-4"];
        assert_eq!(
            efforts,
            &vec![
                ModelOption {
                    id: "high".into(),
                    name: "High".into()
                },
                ModelOption {
                    id: "low_effort".into(),
                    name: "Low Effort".into()
                },
                ModelOption {
                    id: "default".into(),
                    name: "Default".into()
                },
            ]
        );
        assert!(!res.model_efforts.contains_key("openai/gpt-5"));
        assert!(!res.model_efforts.contains_key("broken/model-x"));
    }
}
