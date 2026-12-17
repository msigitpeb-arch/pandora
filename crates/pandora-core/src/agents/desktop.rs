use std::path::{Path, PathBuf};

use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use serde::Serialize;

use super::spec::{AgentSpec, DesktopAppSpec};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct DesktopAppInfo {
    pub name: String,
    pub installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedDesktopApp {
    pub info: DesktopAppInfo,
    pub bundled_cli: Option<PathBuf>,
}

pub fn detect_desktop_apps(spec: &AgentSpec) -> Vec<DesktopAppInfo> {
    spec.desktop_apps
        .iter()
        .map(|app| detect_desktop_app(app).info)
        .collect()
}

pub fn find_bundled_cli(spec: &AgentSpec) -> Option<(PathBuf, String)> {
    for app in &spec.desktop_apps {
        let resolved = detect_desktop_app(app);
        if let Some(cli) = resolved.bundled_cli {
            if cli.is_file() {
                return Some((cli, app.name.clone()));
            }
        }
    }
    None
}

pub fn detect_desktop_app(app: &DesktopAppSpec) -> ResolvedDesktopApp {
    #[cfg(target_os = "macos")]
    {
        detect_macos_app(app)
    }
    #[cfg(target_os = "windows")]
    {
        detect_windows_app(app)
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        detect_path_list(app, &app.linux)
    }
}

fn missing_app(name: &str) -> ResolvedDesktopApp {
    ResolvedDesktopApp {
        info: DesktopAppInfo {
            name: name.to_owned(),
            installed: false,
            version: None,
            path: None,
        },
        bundled_cli: None,
    }
}

#[cfg(any(target_os = "macos", test))]
fn detect_macos_app_in(app: &DesktopAppSpec, candidates: &[PathBuf]) -> ResolvedDesktopApp {
    for path in candidates {
        if !path.exists() {
            continue;
        }
        let plist = path.join("Contents/Info.plist");
        let version = std::fs::read_to_string(&plist)
            .ok()
            .and_then(|xml| parse_plist_version(&xml));
        let bundled_cli = app
            .bundled_cli
            .as_deref()
            .and_then(|rel| resolve_bundled_cli_macos(path, rel));
        return ResolvedDesktopApp {
            info: DesktopAppInfo {
                name: app.name.clone(),
                installed: true,
                version,
                path: Some(path.to_string_lossy().into_owned()),
            },
            bundled_cli,
        };
    }
    missing_app(&app.name)
}

#[cfg(target_os = "macos")]
fn detect_macos_app(app: &DesktopAppSpec) -> ResolvedDesktopApp {
    let candidates: Vec<PathBuf> = app
        .macos
        .iter()
        .filter_map(|p| expand_path_template(p))
        .collect();
    detect_macos_app_in(app, &candidates)
}

#[cfg(target_os = "windows")]
fn detect_windows_app(app: &DesktopAppSpec) -> ResolvedDesktopApp {
    for family in &app.windows_msix {
        if let Some(found) = detect_windows_msix_family(app, family) {
            return found;
        }
    }
    detect_path_list(app, &app.windows)
}

#[cfg(target_os = "windows")]
fn detect_windows_msix_family(app: &DesktopAppSpec, family: &str) -> Option<ResolvedDesktopApp> {
    let alias_dir = expand_path_template("%LOCALAPPDATA%\\Microsoft\\WindowsApps")?.join(family);
    let entries = std::fs::read_dir(&alias_dir).ok()?;
    for entry in entries.flatten() {
        let alias = entry.path();
        if alias.extension().and_then(|e| e.to_str()) != Some("exe") {
            continue;
        }
        let Ok(target) = std::fs::read_link(&alias) else {
            continue;
        };
        let Some((root, version)) = parse_msix_package_dir(&target) else {
            continue;
        };
        let bundled_cli = app
            .bundled_cli
            .as_deref()
            .and_then(|rel| resolve_bundled_cli_windows(&root, rel));
        return Some(ResolvedDesktopApp {
            info: DesktopAppInfo {
                name: app.name.clone(),
                installed: true,
                version: Some(version),
                path: Some(alias.to_string_lossy().into_owned()),
            },
            bundled_cli,
        });
    }
    None
}

#[cfg(any(not(target_os = "macos"), test))]
fn detect_path_list(app: &DesktopAppSpec, templates: &[String]) -> ResolvedDesktopApp {
    for raw in templates {
        let Some(path) = expand_path_template(raw) else {
            continue;
        };
        if path.exists() {
            return ResolvedDesktopApp {
                info: DesktopAppInfo {
                    name: app.name.clone(),
                    installed: true,
                    version: None,
                    path: Some(path.to_string_lossy().into_owned()),
                },
                bundled_cli: None,
            };
        }
    }
    missing_app(&app.name)
}

pub fn expand_path_template(raw: &str) -> Option<PathBuf> {
    let home = dirs::home_dir();
    expand_path_with(raw, home.as_deref(), |name| std::env::var(name).ok())
}

pub fn expand_path_with<F>(raw: &str, home: Option<&Path>, env_lookup: F) -> Option<PathBuf>
where
    F: Fn(&str) -> Option<String>,
{
    let after_home = if raw == "~" {
        home?.to_string_lossy().into_owned()
    } else if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        let base = home?.to_string_lossy();
        format!("{base}/{}", rest)
    } else {
        raw.to_owned()
    };
    let expanded = expand_percent_vars(&after_home, &env_lookup)?;
    Some(PathBuf::from(expanded))
}

fn expand_percent_vars<F>(input: &str, env_lookup: &F) -> Option<String>
where
    F: Fn(&str) -> Option<String>,
{
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let Some(end) = after.find('%') else {
            out.push('%');
            out.push_str(after);
            return Some(out);
        };
        let var_name = &after[..end];
        if var_name.is_empty() {
            out.push('%');
        } else {
            out.push_str(&env_lookup(var_name)?);
        }
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    Some(out)
}

pub fn parse_msix_package_dir(target: &Path) -> Option<(PathBuf, String)> {
    let re = Regex::new(
        r"^OpenAI\.(?:Codex|ChatGPT-Desktop)_(\d+(?:\.\d+){1,3})_([A-Za-z0-9-]+)__2p2nqsd0c76g0$",
    )
    .ok()?;
    let mut acc = PathBuf::new();
    let mut prev_was_windows_apps = false;
    for comp in target.components() {
        acc.push(comp.as_os_str());
        let name = comp.as_os_str().to_string_lossy();
        if prev_was_windows_apps {
            if let Some(caps) = re.captures(&name) {
                if let Some(ver) = caps.get(1) {
                    return Some((acc, ver.as_str().to_owned()));
                }
            }
        }
        prev_was_windows_apps = name.eq_ignore_ascii_case("WindowsApps");
    }
    None
}

pub fn resolve_bundled_cli_macos(app_path: &Path, bundled_rel: &str) -> Option<PathBuf> {
    let resources = app_path.join("Contents/Resources");
    let primary = resources.join(bundled_rel);
    if primary.is_file() {
        return Some(primary);
    }
    let fallback = resources.join("codex");
    fallback.is_file().then_some(fallback)
}

pub fn resolve_bundled_cli_windows(root: &Path, bundled_rel: &str) -> Option<PathBuf> {
    let resources = root.join("app").join("resources");
    let rel_with_ext = if bundled_rel.ends_with(".exe") {
        bundled_rel.to_owned()
    } else {
        format!("{bundled_rel}.exe")
    };
    let mut primary = resources.clone();
    for part in rel_with_ext.split(['/', '\\']) {
        if !part.is_empty() {
            primary.push(part);
        }
    }
    if primary.is_file() {
        return Some(primary);
    }
    let fallback = resources.join("codex.exe");
    fallback.is_file().then_some(fallback)
}

pub fn parse_plist_version(xml: &str) -> Option<String> {
    let short = read_plist_string_for_key(xml, "CFBundleShortVersionString");
    short.or_else(|| read_plist_string_for_key(xml, "CFBundleVersion"))
}

fn read_plist_string_for_key(xml: &str, target_key: &str) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    let mut in_key = false;
    let mut in_string = false;
    let mut matched_key = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) if e.name().as_ref() == b"key" => in_key = true,
            Ok(Event::End(e)) if e.name().as_ref() == b"key" => in_key = false,
            Ok(Event::Start(e)) if e.name().as_ref() == b"string" && matched_key => {
                in_string = true;
            }
            Ok(Event::End(e)) if e.name().as_ref() == b"string" => {
                in_string = false;
                matched_key = false;
            }
            Ok(Event::Text(t)) => {
                let text = t.unescape().ok()?.trim().to_owned();
                if in_key {
                    matched_key = text == target_key;
                } else if in_string && !text.is_empty() {
                    return Some(text);
                }
            }
            Ok(Event::Eof) | Err(_) => return None,
            _ => {}
        }
    }
}

#[cfg(test)]
#[path = "desktop_tests.rs"]
mod tests;
