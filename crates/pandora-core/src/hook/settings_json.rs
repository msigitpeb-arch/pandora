use std::path::Path;

use serde_json::{json, Map, Value};

use super::install_state::read_raw_bytes;
use crate::CoreError;

const RELAY_MARKER: &str = "hook-relay claude";
const CLAUDE_EVENTS: &[(&str, bool)] = &[
    ("UserPromptSubmit", false),
    ("PreToolUse", true),
    ("Notification", true),
    ("Stop", false),
    ("SessionEnd", false),
];

pub(crate) fn read_settings_or_empty(path: &Path) -> Result<(String, Value), CoreError> {
    let (bytes, existed) = read_raw_bytes(path)?;
    if !existed {
        return Ok((String::new(), Value::Object(Map::new())));
    }
    let raw = bytes.unwrap_or_default();
    let before = String::from_utf8(raw)
        .map_err(|e| CoreError::Invalid(format!("settings.json is not valid UTF-8: {e}")))?;
    let val = parse_settings_str(&before)?;
    Ok((before, val))
}

pub(crate) fn parse_settings_bytes(bytes: &[u8]) -> Result<Value, CoreError> {
    let text = std::str::from_utf8(bytes)
        .map_err(|e| CoreError::Invalid(format!("settings.json is not valid UTF-8: {e}")))?;
    parse_settings_str(text)
}

pub(crate) fn parse_settings_str(text: &str) -> Result<Value, CoreError> {
    let val: Value = serde_json::from_str(text)
        .map_err(|e| CoreError::Invalid(format!("invalid settings.json: {e}")))?;
    if !val.is_object() {
        return Err(CoreError::Invalid(
            "settings.json root must be a JSON object".into(),
        ));
    }
    Ok(val)
}

pub(crate) fn serialize_pretty(root: &Value) -> Result<String, CoreError> {
    serde_json::to_string_pretty(root)
        .map_err(|e| CoreError::Invalid(format!("failed to serialize settings: {e}")))
}

pub(crate) fn inject_pandora_hooks(root: &mut Value, relay_cmd: &str) -> Result<(), CoreError> {
    let obj = root
        .as_object_mut()
        .ok_or_else(|| CoreError::Invalid("settings.json root must be a JSON object".into()))?;
    let hooks_val = obj
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()));
    let hooks_obj = hooks_val
        .as_object_mut()
        .ok_or_else(|| CoreError::Invalid("settings.json 'hooks' must be an object".into()))?;
    for &(event, with_matcher) in CLAUDE_EVENTS {
        let arr_val = hooks_obj
            .entry(event)
            .or_insert_with(|| Value::Array(Vec::new()));
        let arr = arr_val.as_array_mut().ok_or_else(|| {
            CoreError::Invalid(format!("settings.json 'hooks.{event}' must be an array"))
        })?;
        if !arr.iter().any(group_has_pandora) {
            arr.push(build_hook_entry(relay_cmd, with_matcher));
        }
    }
    Ok(())
}

fn build_hook_entry(relay_cmd: &str, with_matcher: bool) -> Value {
    let cmd_obj = json!({ "type": "command", "command": relay_cmd });
    if with_matcher {
        json!({ "matcher": "", "hooks": [cmd_obj] })
    } else {
        json!({ "hooks": [cmd_obj] })
    }
}

pub(crate) fn has_pandora_hook(root: &Value) -> bool {
    let Some(hooks) = root.get("hooks").and_then(Value::as_object) else {
        return false;
    };
    hooks.values().any(|arr| {
        arr.as_array()
            .is_some_and(|items| items.iter().any(group_has_pandora))
    })
}

fn group_has_pandora(group: &Value) -> bool {
    group
        .get("hooks")
        .and_then(Value::as_array)
        .is_some_and(|items| items.iter().any(is_pandora_command))
}

fn is_pandora_command(item: &Value) -> bool {
    item.get("command")
        .and_then(Value::as_str)
        .is_some_and(|cmd| cmd.contains(RELAY_MARKER))
}

pub(crate) fn strip_pandora_hooks(root: &mut Value) {
    let Some(obj) = root.as_object_mut() else {
        return;
    };
    let Some(hooks) = obj.get_mut("hooks").and_then(Value::as_object_mut) else {
        return;
    };
    hooks.retain(|_, arr_val| {
        let Some(arr) = arr_val.as_array_mut() else {
            return true;
        };
        arr.retain(|group| !strip_group(group));
        !arr.is_empty()
    });
    if hooks.is_empty() {
        obj.remove("hooks");
    }
}

fn strip_group(group: &Value) -> bool {
    let Some(items) = group.get("hooks").and_then(Value::as_array) else {
        return false;
    };
    items.iter().all(is_pandora_command) && !items.is_empty()
}
