use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::{json, Value};

use super::*;

static SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDir(PathBuf);

impl TempDir {
    fn new(label: &str) -> Self {
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "pandora-hook-test-{label}-{}-{n}",
            std::process::id()
        ));
        let _ = std::fs::create_dir_all(&dir);
        Self(dir)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn install_then_uninstall_restores_exact_bytes() {
    let tmp = TempDir::new("exact");
    let settings = tmp.0.join("settings.json");
    let state = tmp.0.join("state");
    let original = "{\n  \"theme\": \"dark\",\n  \"hooks\": {\n    \"PreToolUse\": [\n      { \"matcher\": \"Bash\", \"hooks\": [{ \"type\": \"command\", \"command\": \"echo user\" }] }\n    ]\n  },\n  \"alpha\": 1\n}\n";
    std::fs::write(&settings, original).unwrap();

    let cmd = "\"/bin/pandora-core\" hook-relay claude";
    let prev = preview(&settings, cmd).unwrap();
    assert_eq!(prev.before, original);
    assert!(prev.after.contains("hook-relay claude"));
    assert!(prev.after.contains("echo user"));
    let theme_pos = prev.after.find("\"theme\"").unwrap();
    let hooks_pos = prev.after.find("\"hooks\"").unwrap();
    let alpha_pos = prev.after.find("\"alpha\"").unwrap();
    assert!(theme_pos < hooks_pos && hooks_pos < alpha_pos);

    install(&settings, cmd, &prev.token, &state).unwrap();
    let st = status(&settings, &state).unwrap();
    assert!(st.installed && !st.modified_since_install);

    let res = uninstall(&settings, &state).unwrap();
    assert!(res.uninstalled && res.restored_exact);
    assert_eq!(std::fs::read_to_string(&settings).unwrap(), original);
    assert!(!status(&settings, &state).unwrap().installed);
}

#[test]
fn install_missing_file_then_uninstall_removes_file() {
    let tmp = TempDir::new("missing");
    let settings = tmp.0.join(".claude").join("settings.json");
    let state = tmp.0.join("state");
    let cmd = "\"/bin/pandora-core\" hook-relay claude";

    let prev = preview(&settings, cmd).unwrap();
    assert_eq!(prev.before, "");
    install(&settings, cmd, &prev.token, &state).unwrap();
    assert!(settings.exists());

    let res = uninstall(&settings, &state).unwrap();
    assert!(res.uninstalled && res.restored_exact);
    assert!(!settings.exists());
}

#[test]
fn preview_then_modified_before_install_errors_without_touching_file() {
    let tmp = TempDir::new("stale");
    let settings = tmp.0.join("settings.json");
    let state = tmp.0.join("state");
    std::fs::write(&settings, "{\"a\": 1}").unwrap();

    let prev = preview(&settings, "\"/bin/pandora-core\" hook-relay claude").unwrap();
    std::fs::write(&settings, "{\"a\": 2}").unwrap();

    let err = install(
        &settings,
        "\"/bin/pandora-core\" hook-relay claude",
        &prev.token,
        &state,
    )
    .unwrap_err();
    assert!(err.to_string().contains("settings changed since preview"));
    assert_eq!(std::fs::read_to_string(&settings).unwrap(), "{\"a\": 2}");
}

#[test]
fn user_edits_after_install_preserved_on_uninstall() {
    let tmp = TempDir::new("modified");
    let settings = tmp.0.join("settings.json");
    let state = tmp.0.join("state");
    std::fs::write(&settings, "{}").unwrap();
    let cmd = "\"/bin/pandora-core\" hook-relay claude";

    let prev = preview(&settings, cmd).unwrap();
    install(&settings, cmd, &prev.token, &state).unwrap();

    let mut val: Value =
        serde_json::from_str(&std::fs::read_to_string(&settings).unwrap()).unwrap();
    val.as_object_mut()
        .unwrap()
        .insert("userAdded".into(), json!(true));
    std::fs::write(&settings, serde_json::to_string_pretty(&val).unwrap()).unwrap();

    assert!(status(&settings, &state).unwrap().modified_since_install);
    let res = uninstall(&settings, &state).unwrap();
    assert!(res.uninstalled && !res.restored_exact);

    let final_text = std::fs::read_to_string(&settings).unwrap();
    assert!(!final_text.contains("hook-relay claude"));
    assert!(final_text.contains("userAdded"));
}

#[test]
fn corrupt_json_errors_without_touching_file() {
    let tmp = TempDir::new("corrupt");
    let settings = tmp.0.join("settings.json");
    let raw = "{ not valid json";
    std::fs::write(&settings, raw).unwrap();

    assert!(preview(&settings, "\"/bin/pandora-core\" hook-relay claude").is_err());
    assert_eq!(std::fs::read_to_string(&settings).unwrap(), raw);
}
