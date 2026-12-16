use std::collections::{HashMap, HashSet};
use std::path::Path;

use super::run::run_oneshot_probe;
use super::{effort_label, ProbeResult, EFFORT_LEVELS};
use crate::session::adapter::ModelOption;

struct RawEntry {
    id: String,
    label: String,
    family: Option<(String, char, String)>,
}

pub async fn probe(bin: &Path) -> Result<ProbeResult, String> {
    let out =
        run_oneshot_probe(bin, &["models"], &[("AGY_CLI_DISABLE_AUTO_UPDATE", "true")]).await?;
    parse_agy_models(&out)
}

pub fn resolve_agy_launch_model(model: &str, effort: Option<&str>) -> String {
    if let Some(eff) = effort {
        if let Some((family, '-', level)) = split_effort_suffix(model) {
            if level != eff {
                return family.to_owned();
            }
        }
    }
    model.to_owned()
}

pub fn split_effort_suffix(id: &str) -> Option<(&str, char, &str)> {
    for &level in EFFORT_LEVELS {
        if let Some(rest) = id.strip_suffix(level) {
            if let Some(family) = rest.strip_suffix('-') {
                if !family.is_empty() {
                    return Some((family, '-', level));
                }
            }
            if let Some(family) = rest.strip_suffix(':') {
                if !family.is_empty() {
                    return Some((family, ':', level));
                }
            }
        }
    }
    None
}

pub fn parse_agy_models(output: &str) -> Result<ProbeResult, String> {
    let raw = parse_raw_entries(output);
    if raw.is_empty() {
        return Err("agy models output contained no models".to_owned());
    }
    let seen_ids: HashSet<&str> = raw.iter().map(|e| e.id.as_str()).collect();
    let grouped = group_families(&raw, &seen_ids);
    let mut result = ProbeResult::default();
    let mut emitted = HashSet::new();

    for entry in &raw {
        if let Some((fam, sep, level)) = &entry.family {
            if grouped.get(fam.as_str()).is_some_and(|v| v.len() > 1) {
                if emitted.insert(fam.as_str()) {
                    let name = family_display_name(&entry.label, *sep, level);
                    result.models.push(ModelOption {
                        id: fam.clone(),
                        name,
                    });
                    if let Some(entries) = grouped.get(fam.as_str()) {
                        result
                            .model_efforts
                            .insert(fam.clone(), build_family_efforts(entries));
                    }
                }
                continue;
            }
        }
        result.models.push(ModelOption {
            id: entry.id.clone(),
            name: entry.label.clone(),
        });
    }
    Ok(result)
}

fn parse_raw_entries(output: &str) -> Vec<RawEntry> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for line in output.lines() {
        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() != 2 {
            continue;
        }
        let id = parts[0].trim();
        let label = parts[1].trim();
        if id.is_empty() || label.is_empty() || !seen.insert(id.to_owned()) {
            continue;
        }
        let family = split_effort_suffix(id).map(|(f, s, l)| (f.to_owned(), s, l.to_owned()));
        out.push(RawEntry {
            id: id.to_owned(),
            label: label.to_owned(),
            family,
        });
    }
    out
}

fn group_families<'a>(
    raw: &'a [RawEntry],
    seen_ids: &HashSet<&str>,
) -> HashMap<&'a str, Vec<(&'a str, &'a str)>> {
    let mut map: HashMap<&'a str, Vec<(&'a str, &'a str)>> = HashMap::new();
    for entry in raw {
        let Some((fam, sep, level)) = &entry.family else {
            continue;
        };
        if *sep == ':' || !seen_ids.contains(fam.as_str()) {
            map.entry(fam.as_str())
                .or_default()
                .push((level.as_str(), entry.label.as_str()));
        }
    }
    map
}

fn build_family_efforts(entries: &[(&str, &str)]) -> Vec<ModelOption> {
    let mut items: Vec<(usize, ModelOption)> = entries
        .iter()
        .map(|(level, label)| {
            let order = EFFORT_LEVELS
                .iter()
                .position(|&l| l == *level)
                .unwrap_or(usize::MAX);
            let name = extract_paren_suffix(label).unwrap_or_else(|| effort_label(level));
            (
                order,
                ModelOption {
                    id: (*level).to_owned(),
                    name,
                },
            )
        })
        .collect();
    items.sort_by_key(|(order, _)| *order);
    items.into_iter().map(|(_, opt)| opt).collect()
}

fn extract_paren_suffix(label: &str) -> Option<String> {
    let trimmed = label.trim_end();
    let open = trimmed.rfind('(')?;
    if !trimmed.ends_with(')') {
        return None;
    }
    let inner = trimmed[open + 1..trimmed.len() - 1].trim();
    (!inner.is_empty()).then(|| inner.to_owned())
}

fn family_display_name(label: &str, sep: char, level: &str) -> String {
    let trimmed = label.trim_end();
    if let Some(open) = trimmed.rfind('(') {
        if trimmed.ends_with(')') {
            let prefix = trimmed[..open].trim_end();
            if !prefix.is_empty() {
                return prefix.to_owned();
            }
        }
    }
    if sep == ':' {
        if let Some(stripped) = trimmed.strip_suffix(&format!(":{level}")) {
            return stripped.to_owned();
        }
    }
    trimmed.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_OUTPUT: &str = "\
gemini-4-argon-high\tGemini 4 Argon (High)\r
gemini-4-argon-medium\tGemini 4 Argon (Medium)\r
gemini-4-argon-low\tGemini 4 Argon (Low)\r
gemini-3.5-flash-medium\tGemini 3.5 Flash (Medium)\r
gemini-3.5-flash\tGemini 3.5 Flash (High)\r
gemini-3.5-flash-low\tGemini 3.5 Flash (Low)\r
gpt-oss-120b-medium\tGPT-OSS 120B (Medium)\r
magpie/copilot/gemini-4-neon:low\tmagpie/copilot/gemini-4-neon:low\r
magpie/copilot/gemini-4-neon:high\tmagpie/copilot/gemini-4-neon:high\r
gemini-4-argon-high\tDuplicate Ignored\r
bad-line-no-tab\r
only-id\t\r
\tonly-label\r
";

    #[test]
    fn parses_and_groups_agy_models_per_spec() {
        let res = parse_agy_models(SAMPLE_OUTPUT).unwrap();
        let ids: Vec<&str> = res.models.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(
            ids,
            vec![
                "gemini-4-argon",
                "gemini-3.5-flash-medium",
                "gemini-3.5-flash",
                "gemini-3.5-flash-low",
                "gpt-oss-120b-medium",
                "magpie/copilot/gemini-4-neon",
            ]
        );
        assert_eq!(res.models[0].name, "Gemini 4 Argon");
        assert_eq!(res.models[5].name, "magpie/copilot/gemini-4-neon");

        let argon_efforts = &res.model_efforts["gemini-4-argon"];
        assert_eq!(
            argon_efforts,
            &vec![
                ModelOption {
                    id: "low".into(),
                    name: "Low".into()
                },
                ModelOption {
                    id: "medium".into(),
                    name: "Medium".into()
                },
                ModelOption {
                    id: "high".into(),
                    name: "High".into()
                },
            ]
        );

        let neon_efforts = &res.model_efforts["magpie/copilot/gemini-4-neon"];
        assert_eq!(
            neon_efforts,
            &vec![
                ModelOption {
                    id: "low".into(),
                    name: "Low".into()
                },
                ModelOption {
                    id: "high".into(),
                    name: "High".into()
                },
            ]
        );
        assert!(!res.model_efforts.contains_key("gpt-oss-120b-medium"));
        assert!(!res.model_efforts.contains_key("gemini-3.5-flash"));
    }

    #[test]
    fn launch_model_strips_conflicting_hyphen_level_but_keeps_gateway_colon() {
        assert_eq!(
            resolve_agy_launch_model("gemini-4-argon-high", Some("low")),
            "gemini-4-argon"
        );
        assert_eq!(
            resolve_agy_launch_model("gemini-4-argon-high", Some("high")),
            "gemini-4-argon-high"
        );
        assert_eq!(
            resolve_agy_launch_model("gemini-4-argon-high", None),
            "gemini-4-argon-high"
        );
        assert_eq!(
            resolve_agy_launch_model("magpie/copilot/gemini-4-neon:low", Some("high")),
            "magpie/copilot/gemini-4-neon:low"
        );
    }
}
