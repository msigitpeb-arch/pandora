use serde_json::Value;

pub(crate) const CLAUDE_AUTH_NOTE: &str = "Claude CLI is not logged in, or its login expired. \
Open a terminal, run `claude`, then `/login`. Pandora never signs in for you, to keep your account safe.";

pub(super) fn is_auth_failure(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    [
        "failed to authenticate",
        "please run /login",
        "not logged in",
        "login expired",
        "invalid api key",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

pub(super) fn assistant_auth_failure(val: &Value) -> bool {
    if val.get("error").and_then(Value::as_str) == Some("authentication_failed") {
        return true;
    }
    val.pointer("/message/content")
        .and_then(Value::as_array)
        .is_some_and(|blocks| {
            blocks.iter().any(|b| {
                b.get("text")
                    .and_then(Value::as_str)
                    .is_some_and(is_auth_failure)
            })
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_cli_auth_failures() {
        assert!(is_auth_failure(
            "Failed to authenticate: OAuth session expired and could not be refreshed"
        ));
        assert!(is_auth_failure("Login expired · Please run /login"));
        assert!(!is_auth_failure("Refactored the login form"));
        let frame = serde_json::json!({"error": "authentication_failed", "message": {}});
        assert!(assistant_auth_failure(&frame));
    }
}
