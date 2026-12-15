use std::time::Duration;

use pandora_proto::{Message, Request, Response};
use serde_json::json;
use tokio::process::Command;
use tokio::sync::mpsc;

const GIT_VERSION_TIMEOUT: Duration = Duration::from_secs(5);

pub async fn dispatch(req: &Request, out_tx: &mpsc::Sender<Message>) -> Option<bool> {
    let resp = match req.method.as_str() {
        "preflight.git" => handle_preflight_git(req.id).await,
        _ => return None,
    };
    Some(out_tx.send(Message::Response(resp)).await.is_ok())
}

async fn handle_preflight_git(id: u64) -> Response {
    let (installed, version) = probe_git().await;
    Response::ok(
        id,
        json!({
            "installed": installed,
            "version": version,
        }),
    )
}

async fn probe_git() -> (bool, Option<String>) {
    let fut = Command::new("git")
        .arg("--version")
        .env("GIT_TERMINAL_PROMPT", "0")
        .output();
    let Ok(Ok(output)) = tokio::time::timeout(GIT_VERSION_TIMEOUT, fut).await else {
        return (false, None);
    };
    if !output.status.success() {
        return (false, None);
    }
    let version = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    let version = if version.is_empty() {
        None
    } else {
        Some(version)
    };
    (true, version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn preflight_git_reports_installed_on_dev_machine() {
        let (tx, mut rx) = mpsc::channel(1);
        let req = Request::new(1, "preflight.git", json!({}));
        assert_eq!(dispatch(&req, &tx).await, Some(true));
        let resp = match rx.recv().await.unwrap() {
            Message::Response(r) => r,
            _ => panic!("expected response"),
        };
        let val = resp.result.expect("expected ok response");
        assert_eq!(val["installed"], true);
        assert!(val["version"]
            .as_str()
            .is_some_and(|v| v.contains("git version")));
    }
}
