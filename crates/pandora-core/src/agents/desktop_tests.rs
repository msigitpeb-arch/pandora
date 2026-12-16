use std::path::{Path, PathBuf};

use super::*;
use crate::agents::spec::DesktopAppSpec;

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pandora-desktop-{name}-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn detects_installed_and_missing_desktop_app_with_temp_dir() {
    let dir = temp_dir("detect");
    let exe = dir.join("Antigravity.exe");
    std::fs::write(&exe, b"bin").unwrap();

    let missing_app_spec = DesktopAppSpec {
        name: "Antigravity".into(),
        macos: vec![],
        windows: vec![dir.join("Missing.exe").to_string_lossy().into_owned()],
        windows_msix: vec![],
        linux: vec![dir.join("Missing.exe").to_string_lossy().into_owned()],
        bundled_cli: None,
    };
    let res_missing = detect_path_list(&missing_app_spec, &missing_app_spec.windows);
    assert!(!res_missing.info.installed);
    assert!(res_missing.info.path.is_none());

    let found_spec = DesktopAppSpec {
        windows: vec![exe.to_string_lossy().into_owned()],
        ..missing_app_spec
    };
    let res_found = detect_path_list(&found_spec, &found_spec.windows);
    assert!(res_found.info.installed);
    assert_eq!(
        res_found.info.path.as_deref(),
        Some(exe.to_string_lossy().as_ref())
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn expands_tilde_and_percent_env_vars() {
    let home = Path::new("/home/tester");
    let tilde = expand_path_with("~/Applications/Claude.app", Some(home), |_| None).unwrap();
    assert_eq!(tilde, PathBuf::from("/home/tester/Applications/Claude.app"));

    let win = expand_path_with("%LOCALAPPDATA%\\AnthropicClaude\\claude.exe", None, |k| {
        (k == "LOCALAPPDATA").then(|| "C:\\Users\\Test\\AppData\\Local".to_owned())
    })
    .unwrap();
    assert_eq!(
        win,
        PathBuf::from("C:\\Users\\Test\\AppData\\Local\\AnthropicClaude\\claude.exe")
    );

    assert!(expand_path_with("%MISSING_VAR%\\app.exe", None, |_| None).is_none());
}

#[test]
fn parses_version_from_info_plist_xml() {
    let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
    <key>CFBundleName</key>
    <string>Claude</string>
    <key>CFBundleShortVersionString</key>
    <string>0.9.3</string>
    <key>CFBundleVersion</key>
    <string>903</string>
</dict>
</plist>"#;
    assert_eq!(parse_plist_version(xml).as_deref(), Some("0.9.3"));
}

#[cfg(windows)]
#[test]
fn parses_msix_package_dir() {
    let target = Path::new(
        "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1.2_x64__2p2nqsd0c76g0\\app\\Codex.exe",
    );
    let (root, version) = parse_msix_package_dir(target).unwrap();
    assert_eq!(version, "26.1.2");
    assert_eq!(
        root,
        Path::new("C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1.2_x64__2p2nqsd0c76g0")
    );
}

#[test]
fn resolves_bundled_cli_windows_layout() {
    let tmp = temp_dir("bundled-cli");
    let cli = tmp.join("app/resources/codex-cli/bin/codex.exe");
    std::fs::create_dir_all(cli.parent().unwrap()).unwrap();
    std::fs::write(&cli, b"codex").unwrap();
    assert_eq!(
        resolve_bundled_cli_windows(&tmp, "codex-cli/bin/codex"),
        Some(cli)
    );
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn detects_macos_app_with_plist_version_and_bundled_cli() {
    let tmp = temp_dir("macos-app");
    let app = tmp.join("Codex.app");
    let plist = app.join("Contents/Info.plist");
    let cli = app.join("Contents/Resources/codex");
    std::fs::create_dir_all(cli.parent().unwrap()).unwrap();
    std::fs::write(
        &plist,
        r#"<plist><dict><key>CFBundleShortVersionString</key><string>1.2.3</string></dict></plist>"#,
    )
    .unwrap();
    std::fs::write(&cli, b"codex").unwrap();

    let spec = DesktopAppSpec {
        name: "Codex".into(),
        macos: vec![],
        windows: vec![],
        windows_msix: vec![],
        linux: vec![],
        bundled_cli: Some("codex-cli/bin/codex".into()),
    };
    let resolved = detect_macos_app_in(&spec, &[tmp.join("Missing.app"), app.clone()]);
    assert!(resolved.info.installed);
    assert_eq!(resolved.info.version.as_deref(), Some("1.2.3"));
    assert_eq!(resolved.bundled_cli, Some(cli));
    let _ = std::fs::remove_dir_all(&tmp);
}
