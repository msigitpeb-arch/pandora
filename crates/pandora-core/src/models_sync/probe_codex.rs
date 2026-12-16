use std::collections::HashSet;
use std::path::Path;

use serde_json::{json, Value};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWrite, AsyncWriteExt, BufReader};

use super::run::{spawn_probe_command, ProbeTempDir, PROBE_TIMEOUT};
use super::{effort_label, ProbeResult};
use crate::session::adapter::ModelOption;

const MAX_PAGES: usize = 20;

pub async fn probe(bin: &Path) -> Result<ProbeResult, String> {
    let temp_dir = ProbeTempDir::create()?;
    let args = [
        "-c",
        "approval_policy=never",
        "-c",
        "features.plugins=false",
        "app-server",
    ];
    let mut child = spawn_probe_command(bin, &args, temp_dir.path(), &[])?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "failed to capture codex stdin".to_owned())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "failed to capture codex stdout".to_owned())?;
    let mut reader = BufReader::new(stdout);
    tokio::time::timeout(PROBE_TIMEOUT, probe_codex_io(stdin, &mut reader))
        .await
        .map_err(|_| "codex probe timed out after 20s".to_owned())?
}

pub async fn probe_codex_io<W, R>(mut stdin: W, stdout: &mut R) -> Result<ProbeResult, String>
where
    W: AsyncWrite + Unpin,
    R: AsyncBufRead + Unpin,
{
    let init_params = json!({
        "clientInfo": {
            "name": "pandora",
            "title": "Pandora",
            "version": env!("CARGO_PKG_VERSION"),
        }
    });
    send_request(&mut stdin, 1, "initialize", init_params).await?;
    let _ = read_response(stdout, 1).await?;
    send_notification(&mut stdin, json!({ "method": "initialized" })).await?;

    let mut pages = Vec::new();
    let mut cursor: Option<String> = None;

    for next_id in (2_u64..).take(MAX_PAGES) {
        let mut params = json!({ "limit": 100, "includeHidden": false });
        if let Some(c) = &cursor {
            params["cursor"] = Value::String(c.clone());
        }
        send_request(&mut stdin, next_id, "model/list", params).await?;
        let res = read_response(stdout, next_id).await?;
        let next_cursor = res
            .get("nextCursor")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        pages.push(res);
        match next_cursor {
            Some(c) => cursor = Some(c),
            None => break,
        }
    }
    drop(stdin);
    parse_codex_pages(&pages)
}

pub fn parse_codex_pages(pages: &[Value]) -> Result<ProbeResult, String> {
    let mut seen = HashSet::new();
    let mut result = ProbeResult::default();
    for page in pages {
        let Some(rows) = page.get("data").and_then(Value::as_array) else {
            continue;
        };
        for row in rows {
            parse_codex_row(row, &mut seen, &mut result);
        }
    }
    if result.models.is_empty() {
        return Err("codex model/list returned no models".to_owned());
    }
    Ok(result)
}

fn parse_codex_row(row: &Value, seen: &mut HashSet<String>, result: &mut ProbeResult) {
    if row.get("hidden").and_then(Value::as_bool) == Some(true) {
        return;
    }
    let Some(id) = row
        .get("model")
        .or_else(|| row.get("id"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return;
    };
    if !seen.insert(id.to_owned()) {
        return;
    }
    let name = row
        .get("displayName")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(id)
        .to_owned();
    result.models.push(ModelOption {
        id: id.to_owned(),
        name,
    });
    if let Some(efforts) = parse_codex_efforts(row) {
        result.model_efforts.insert(id.to_owned(), efforts);
    }
}

fn parse_codex_efforts(row: &Value) -> Option<Vec<ModelOption>> {
    let arr = row.get("supportedReasoningEfforts")?.as_array()?;
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in arr {
        let Some(eff) = item
            .get("reasoningEffort")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        if seen.insert(eff.to_owned()) {
            out.push(ModelOption {
                id: eff.to_owned(),
                name: effort_label(eff),
            });
        }
    }
    (!out.is_empty()).then_some(out)
}

async fn send_request<W: AsyncWrite + Unpin>(
    stdin: &mut W,
    id: u64,
    method: &str,
    params: Value,
) -> Result<(), String> {
    let msg = json!({ "method": method, "id": id, "params": params });
    send_notification(stdin, msg).await
}

async fn send_notification<W: AsyncWrite + Unpin>(stdin: &mut W, msg: Value) -> Result<(), String> {
    let line = format!("{msg}\n");
    stdin
        .write_all(line.as_bytes())
        .await
        .map_err(|err| format!("codex write failed: {err}"))?;
    stdin
        .flush()
        .await
        .map_err(|err| format!("codex flush failed: {err}"))
}

async fn read_response<R: AsyncBufRead + Unpin>(
    stdout: &mut R,
    expected_id: u64,
) -> Result<Value, String> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = stdout
            .read_line(&mut line)
            .await
            .map_err(|err| format!("codex read failed: {err}"))?;
        if n == 0 {
            return Err("codex closed stdout before responding".to_owned());
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(msg) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let Some(msg_id) = msg.get("id").and_then(Value::as_u64) else {
            continue;
        };
        if msg_id != expected_id {
            continue;
        }
        if let Some(err) = msg.get("error") {
            let text = err
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("codex RPC error");
            return Err(text.to_owned());
        }
        return Ok(msg.get("result").cloned().unwrap_or(Value::Null));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn codex_probe_paginates_skips_hidden_and_parses_efforts() {
        let (client_io, server_io) = tokio::io::duplex(64 * 1024);
        let (cr, cw) = tokio::io::split(client_io);
        let (sr, mut sw) = tokio::io::split(server_io);

        let server = tokio::spawn(async move {
            let mut reader = BufReader::new(sr);
            let mut line = String::new();

            reader.read_line(&mut line).await.unwrap();
            let init: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(init["method"], "initialize");
            assert_eq!(init["params"]["clientInfo"]["name"], "pandora");
            assert!(init.get("jsonrpc").is_none());
            sw.write_all(format!("{{\"id\":{},\"result\":{{}}}}\n", init["id"]).as_bytes())
                .await
                .unwrap();

            line.clear();
            reader.read_line(&mut line).await.unwrap();
            let notif: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(notif["method"], "initialized");

            line.clear();
            reader.read_line(&mut line).await.unwrap();
            let req1: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req1["method"], "model/list");
            let notif_msg = json!({ "method": "account/updated", "params": {} });
            sw.write_all(format!("{notif_msg}\n").as_bytes())
                .await
                .unwrap();
            let page1 = json!({
                "id": req1["id"],
                "result": {
                    "data": [
                        {
                            "model": "gpt-5-codex",
                            "displayName": "GPT-5 Codex",
                            "hidden": false,
                            "isDefault": true,
                            "supportedReasoningEfforts": [
                                { "reasoningEffort": "minimal" },
                                { "reasoningEffort": "high" },
                                { "reasoningEffort": "xhigh" }
                            ]
                        },
                        {
                            "id": "hidden-model",
                            "displayName": "Hidden",
                            "hidden": true
                        }
                    ],
                    "nextCursor": "page-2"
                }
            });
            sw.write_all(format!("{page1}\n").as_bytes()).await.unwrap();

            line.clear();
            reader.read_line(&mut line).await.unwrap();
            let req2: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req2["params"]["cursor"], "page-2");
            let page2 = json!({
                "id": req2["id"],
                "result": {
                    "data": [
                        { "id": "o3-mini", "hidden": false }
                    ],
                    "nextCursor": null
                }
            });
            sw.write_all(format!("{page2}\n").as_bytes()).await.unwrap();
            sw.flush().await.unwrap();
        });

        let mut client_reader = BufReader::new(cr);
        let res = probe_codex_io(cw, &mut client_reader).await.unwrap();
        server.await.unwrap();

        assert_eq!(res.models.len(), 2);
        assert_eq!(res.models[0].id, "gpt-5-codex");
        assert_eq!(res.models[0].name, "GPT-5 Codex");
        assert_eq!(res.models[1].id, "o3-mini");
        assert_eq!(res.models[1].name, "o3-mini");
        assert_eq!(
            res.model_efforts["gpt-5-codex"],
            vec![
                ModelOption {
                    id: "minimal".into(),
                    name: "Minimal".into()
                },
                ModelOption {
                    id: "high".into(),
                    name: "High".into()
                },
                ModelOption {
                    id: "xhigh".into(),
                    name: "Extra high".into()
                },
            ]
        );
    }
}
