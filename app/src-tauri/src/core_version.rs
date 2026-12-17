use std::time::{Duration, SystemTime, UNIX_EPOCH};

use pandora_proto::{Connection, Message, Request};
use serde_json::json;
use tokio::time::{sleep, timeout};

const VERSION_RPC_TIMEOUT: Duration = Duration::from_secs(2);
const SHUTDOWN_RPC_TIMEOUT: Duration = Duration::from_millis(500);
const STOP_POLL_MS: u64 = 50;
const STOP_ATTEMPTS: usize = 100;

struct CoreStatus {
    version: Option<String>,
    started_at: Option<u64>,
}

pub fn needs_replace(core_version: Option<&str>, app_version: &str) -> bool {
    core_version != Some(app_version)
}

pub fn binary_newer_than_core(core_started_at: Option<u64>, binary_time: Option<u64>) -> bool {
    matches!((core_started_at, binary_time), (Some(started), Some(bin)) if bin > started)
}

pub async fn ensure_matching_core(
    mut conn: Connection,
    endpoint: &str,
) -> Result<Option<Connection>, String> {
    let status = fetch_core_status(&mut conn).await;
    let core_version = status.as_ref().and_then(|s| s.version.as_deref());
    let core_started_at = status.as_ref().and_then(|s| s.started_at);
    let outdated = needs_replace(core_version, env!("CARGO_PKG_VERSION"))
        || binary_newer_than_core(core_started_at, binary_timestamp_secs());
    if !outdated {
        return Ok(Some(conn));
    }
    send_shutdown(&mut conn).await;
    drop(conn);
    wait_until_stopped(endpoint).await?;
    Ok(None)
}

fn system_time_unix(time: std::io::Result<SystemTime>) -> Option<u64> {
    time.ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs())
}

fn binary_timestamp_secs() -> Option<u64> {
    let bin = crate::core_launch::resolve_core_binary().ok()?;
    let meta = std::fs::metadata(bin).ok()?;
    let modified = system_time_unix(meta.modified());
    let created = system_time_unix(meta.created());
    modified.into_iter().chain(created).max()
}

async fn fetch_core_status(conn: &mut Connection) -> Option<CoreStatus> {
    let req = Request::new(1, "status", json!({}));
    timeout(VERSION_RPC_TIMEOUT, conn.send(&Message::Request(req)))
        .await
        .ok()?
        .ok()?;
    let msg = timeout(VERSION_RPC_TIMEOUT, conn.recv())
        .await
        .ok()?
        .ok()??;
    let Message::Response(resp) = msg else {
        return None;
    };
    if resp.id != 1 || resp.error.is_some() {
        return None;
    }
    let result = resp.result?;
    Some(CoreStatus {
        version: result
            .get("version")
            .and_then(|v| v.as_str())
            .map(str::to_owned),
        started_at: result.get("started_at").and_then(|v| v.as_u64()),
    })
}

async fn send_shutdown(conn: &mut Connection) {
    let req = Request::new(2, "shutdown", json!({}));
    // Best-effort: core lama mungkin tidak merespons atau langsung menutup koneksi.
    let _ = timeout(SHUTDOWN_RPC_TIMEOUT, conn.send(&Message::Request(req))).await;
    let _ = timeout(SHUTDOWN_RPC_TIMEOUT, conn.recv()).await;
}

async fn wait_until_stopped(endpoint: &str) -> Result<(), String> {
    for _ in 0..STOP_ATTEMPTS {
        match pandora_proto::connect(endpoint).await {
            Ok(conn) => drop(conn),
            Err(_) => return Ok(()),
        }
        sleep(Duration::from_millis(STOP_POLL_MS)).await;
    }
    Err("timeout menunggu pandora-core lama berhenti".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn needs_replace_handles_same_different_and_missing_version() {
        assert!(!needs_replace(Some("1.0.0"), "1.0.0"));
        assert!(needs_replace(Some("0.9.0"), "1.0.0"));
        assert!(needs_replace(None, "1.0.0"));
    }

    #[test]
    fn binary_newer_than_core_handles_newer_older_same_and_missing() {
        assert!(binary_newer_than_core(Some(100), Some(101)));
        assert!(!binary_newer_than_core(Some(100), Some(100)));
        assert!(!binary_newer_than_core(Some(100), Some(99)));
        assert!(!binary_newer_than_core(None, Some(101)));
        assert!(!binary_newer_than_core(Some(100), None));
        assert!(!binary_newer_than_core(None, None));
    }
}
