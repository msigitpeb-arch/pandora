use serde_json::{json, Value};

use super::attachments::{append_attached_files_text, infer_image_mime, SendAttachment};

pub(super) fn build_codex_input(text: &str, attachments: &[SendAttachment]) -> Vec<Value> {
    let mut images = Vec::new();
    let mut files = Vec::new();
    for att in attachments {
        if infer_image_mime(att).is_some() {
            images.push(att.path.as_str());
        } else {
            files.push(att.path.as_str());
        }
    }
    let final_text = append_attached_files_text(text, &files);
    let mut input = Vec::new();
    if !final_text.is_empty() || images.is_empty() {
        input.push(json!({ "type": "text", "text": final_text, "text_elements": [] }));
    }
    for path in images {
        input.push(json!({ "type": "localImage", "path": path }));
    }
    input
}
