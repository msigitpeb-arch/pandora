use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use base64::Engine;
use pandora_proto::Event;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::broadcast;

use super::adapter::AdapterEvent;
use super::item::{ItemKind, SessionState};
use super::manager::{OrchestratorSession, SessionManager};
use super::orchestrator_brief::{mark_prompt_sent, prepare_prompt};
use super::turn::{emit_item, persist_item, TurnBuffer};
use crate::store::Store;
use crate::CoreError;

const MAX_ATTACHMENT_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SendAttachment {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
}

pub fn infer_image_mime(att: &SendAttachment) -> Option<String> {
    if let Some(m) = att.mime.as_deref().map(str::trim) {
        if m.starts_with("image/") {
            return Some(m.to_owned());
        }
    }
    let ext = Path::new(&att.path)
        .extension()
        .and_then(|e| e.to_str())?
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png".to_owned()),
        "jpg" | "jpeg" => Some("image/jpeg".to_owned()),
        "gif" => Some("image/gif".to_owned()),
        "webp" => Some("image/webp".to_owned()),
        _ => None,
    }
}

fn read_image_base64(path: &str) -> Result<String, CoreError> {
    let p = Path::new(path);
    let meta =
        std::fs::metadata(p).map_err(|e| CoreError::Invalid(format!("attachment {path}: {e}")))?;
    if !meta.is_file() {
        return Err(CoreError::Invalid(format!(
            "attachment is not a file: {path}"
        )));
    }
    if meta.len() > MAX_ATTACHMENT_BYTES {
        return Err(CoreError::Invalid(format!(
            "attachment exceeds 20 MB: {path}"
        )));
    }
    let bytes =
        std::fs::read(p).map_err(|e| CoreError::Invalid(format!("attachment {path}: {e}")))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

pub fn append_attached_files_text(text: &str, paths: &[&str]) -> String {
    if paths.is_empty() {
        return text.to_owned();
    }
    let list = paths
        .iter()
        .map(|p| format!("- {p}"))
        .collect::<Vec<_>>()
        .join("\n");
    if text.trim().is_empty() {
        format!("Attached files:\n{list}")
    } else {
        format!("{text}\n\nAttached files:\n{list}")
    }
}

pub fn build_claude_user_message(
    text: &str,
    attachments: &[SendAttachment],
) -> Result<Value, CoreError> {
    let mut images: Vec<(&str, String)> = Vec::new();
    let mut files: Vec<&str> = Vec::new();
    for att in attachments {
        if let Some(mime) = infer_image_mime(att) {
            images.push((&att.path, mime));
        } else {
            files.push(&att.path);
        }
    }
    let final_text = append_attached_files_text(text, &files);
    let mut content = Vec::new();
    if !final_text.is_empty() || images.is_empty() {
        content.push(json!({ "type": "text", "text": final_text }));
    }
    for (path, mime) in images {
        let data = read_image_base64(path)?;
        content.push(json!({
            "type": "image",
            "source": { "type": "base64", "media_type": mime, "data": data }
        }));
    }
    Ok(json!({
        "type": "user",
        "message": { "role": "user", "content": content }
    }))
}

pub fn build_acp_prompt_blocks(
    text: &str,
    attachments: &[SendAttachment],
    supports_image: bool,
) -> Result<Vec<Value>, CoreError> {
    let mut images: Vec<(&str, String)> = Vec::new();
    let mut files: Vec<&str> = Vec::new();
    for att in attachments {
        match infer_image_mime(att) {
            Some(mime) if supports_image => images.push((&att.path, mime)),
            _ => files.push(&att.path),
        }
    }
    let final_text = append_attached_files_text(text, &files);
    let mut blocks = Vec::new();
    if !final_text.is_empty() || images.is_empty() {
        blocks.push(json!({ "type": "text", "text": final_text }));
    }
    for (path, mime) in images {
        let data = read_image_base64(path)?;
        blocks.push(json!({ "type": "image", "mimeType": mime, "data": data }));
    }
    Ok(blocks)
}

pub(super) async fn record_user_prompt_with_attachments(
    store: &Store,
    events: &broadcast::Sender<Event>,
    buffer: &tokio::sync::Mutex<TurnBuffer>,
    orch_id: i64,
    text: &str,
    client_message_id: Option<String>,
    attachments: Vec<SendAttachment>,
) -> Result<String, CoreError> {
    let (item_id, is_first_user) = {
        let mut buf = buffer.lock().await;
        let had_user = buf
            .items()
            .iter()
            .any(|i| matches!(i.kind, ItemKind::User { .. }));
        let id = buf.push_user_with_attachments(
            store,
            events,
            text.to_owned(),
            client_message_id,
            attachments,
        )?;
        (id, !had_user)
    };
    if is_first_user {
        crate::orch::title::apply_auto_title_if_pending(store, events, orch_id, text);
    }
    Ok(item_id)
}

impl TurnBuffer {
    pub fn push_user_with_attachments(
        &mut self,
        store: &Store,
        events: &broadcast::Sender<Event>,
        text: String,
        client_message_id: Option<String>,
        attachments: Vec<SendAttachment>,
    ) -> Result<String, CoreError> {
        self.turn_active = true;
        self.turn_started_at = Some(Instant::now());
        let idx = self.push_item(ItemKind::User {
            text,
            client_message_id,
            attachments,
        });
        let item = self.items[idx].clone();
        persist_item(store, self.orch_id, &item)?;
        emit_item(events, self.orch_id, &item);
        Ok(item.item_id)
    }
}

impl SessionManager {
    pub async fn send_with_attachments(
        &self,
        orch_id: i64,
        text: String,
        client_message_id: Option<String>,
        attachments: Vec<SendAttachment>,
    ) -> Result<String, CoreError> {
        let orch = self.require_chat_orch(orch_id)?;
        let session = self.get_or_create_session(&orch).await?;
        self.ensure_not_busy(&session).await?;
        let prompt_text = prepare_prompt(&self.store, &orch, &text)?;
        let item_id = record_user_prompt_with_attachments(
            &self.store,
            &self.events,
            &session.buffer,
            orch_id,
            &text,
            client_message_id,
            attachments.clone(),
        )
        .await?;
        session.begin_turn().await;
        if let Err(err) = self.ensure_started(&orch, &session).await {
            self.fail_active_turn(&session, &err.to_string(), SessionState::Exited)
                .await;
            return Err(err);
        }
        if let Err(err) = self
            .spawn_prompt_with_attachments(&session, prompt_text, attachments)
            .await
        {
            self.fail_active_turn(&session, &err.to_string(), SessionState::Exited)
                .await;
            return Err(err);
        }
        mark_prompt_sent(&self.store, &orch);
        Ok(item_id)
    }

    pub(super) async fn spawn_prompt_with_attachments(
        &self,
        session: &Arc<OrchestratorSession>,
        text: String,
        attachments: Vec<SendAttachment>,
    ) -> Result<(), CoreError> {
        let adapter = session
            .adapter
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::Invalid("session adapter not ready".into()))?;
        self.set_state(session, SessionState::Working).await;
        let event_tx = session.event_tx.lock().await.clone();
        let prompt_handle = tokio::spawn(async move {
            let start = Instant::now();
            let res = adapter.prompt_with_attachments(&text, &attachments).await;
            tokio::task::yield_now().await;
            let ev = match res {
                Ok(stop_reason) => AdapterEvent::TurnEnd {
                    stop_reason,
                    duration_ms: start.elapsed().as_millis() as u64,
                },
                Err(err) => AdapterEvent::Error {
                    message: err.to_string(),
                },
            };
            if let Some(tx) = event_tx {
                let _ = tx.send(ev).await;
            }
        });
        if let Some(prev) = session.prompt_task.lock().await.replace(prompt_handle) {
            prev.abort();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::item::ItemKind;
    use crate::session::tests::setup_chat_env;
    use crate::store::orchestrator::NewOrchestrator;

    fn write_temp_png(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("pandora-core-att-{name}.png"));
        let png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
        std::fs::write(&p, png).unwrap();
        p
    }

    #[test]
    fn claude_payload_with_image_and_without_attachments() {
        let plain = build_claude_user_message("hello", &[]).unwrap();
        assert_eq!(
            plain,
            json!({
                "type": "user",
                "message": { "role": "user", "content": [{ "type": "text", "text": "hello" }] }
            })
        );

        let img = write_temp_png("claude");
        let att = vec![SendAttachment {
            path: img.to_string_lossy().into_owned(),
            mime: Some("image/png".into()),
        }];
        let with_img = build_claude_user_message("look", &att).unwrap();
        let content = with_img["message"]["content"].as_array().unwrap();
        assert_eq!(content.len(), 2);
        assert_eq!(content[0], json!({ "type": "text", "text": "look" }));
        assert_eq!(content[1]["type"], "image");
        assert_eq!(content[1]["source"]["type"], "base64");
        assert_eq!(content[1]["source"]["media_type"], "image/png");
        assert!(!content[1]["source"]["data"].as_str().unwrap().is_empty());
        let _ = std::fs::remove_file(img);
    }

    #[test]
    fn acp_payload_with_and_without_image_capability() {
        let img = write_temp_png("acp");
        let path_str = img.to_string_lossy().into_owned();
        let att = vec![SendAttachment {
            path: path_str.clone(),
            mime: Some("image/png".into()),
        }];

        let with_cap = build_acp_prompt_blocks("check", &att, true).unwrap();
        assert_eq!(with_cap.len(), 2);
        assert_eq!(with_cap[0], json!({ "type": "text", "text": "check" }));
        assert_eq!(with_cap[1]["type"], "image");
        assert_eq!(with_cap[1]["mimeType"], "image/png");
        assert!(!with_cap[1]["data"].as_str().unwrap().is_empty());

        let without_cap = build_acp_prompt_blocks("check", &att, false).unwrap();
        assert_eq!(without_cap.len(), 1);
        let text = without_cap[0]["text"].as_str().unwrap();
        assert!(text.contains("Attached files:"));
        assert!(text.contains(&path_str));
        let _ = std::fs::remove_file(img);
    }

    #[test]
    fn non_image_files_included_as_attached_files_text() {
        let att = vec![SendAttachment {
            path: "/tmp/report.pdf".into(),
            mime: Some("application/pdf".into()),
        }];
        let claude = build_claude_user_message("summarize", &att).unwrap();
        let text = claude["message"]["content"][0]["text"].as_str().unwrap();
        assert_eq!(text, "summarize\n\nAttached files:\n- /tmp/report.pdf");

        let acp = build_acp_prompt_blocks("", &att, true).unwrap();
        assert_eq!(acp[0]["text"], "Attached files:\n- /tmp/report.pdf");
    }

    #[test]
    fn history_user_item_persists_attachments_and_reads_legacy_rows() {
        let (store, _, _, orch_id) = setup_chat_env("claude");
        let legacy = json!({
            "item_id": "item-1",
            "seq": 1,
            "kind": "user",
            "text": "old msg"
        });
        store
            .upsert_chat_item(orch_id, "item-1", 1, "user", &legacy)
            .unwrap();

        let with_att = json!({
            "item_id": "item-2",
            "seq": 2,
            "kind": "user",
            "text": "new msg",
            "attachments": [{ "path": "/tmp/a.png", "mime": "image/png" }]
        });
        store
            .upsert_chat_item(orch_id, "item-2", 2, "user", &with_att)
            .unwrap();

        let rows = store.list_chat_items(orch_id).unwrap();
        let item1: super::super::item::SessionItem =
            serde_json::from_value(rows[0].data.clone()).unwrap();
        let item2: super::super::item::SessionItem =
            serde_json::from_value(rows[1].data.clone()).unwrap();
        assert!(matches!(item1.kind, ItemKind::User { attachments, .. } if attachments.is_empty()));
        assert!(
            matches!(item2.kind, ItemKind::User { attachments, .. } if attachments.len() == 1 && attachments[0].path == "/tmp/a.png")
        );
        let _ = NewOrchestrator {
            project_id: 1,
            number: 1,
            slug: None,
            agent: "claude",
            worktree_path: None,
            branch: None,
        };
    }
}
