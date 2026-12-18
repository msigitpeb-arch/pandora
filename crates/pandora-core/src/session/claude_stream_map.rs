use std::collections::HashMap;

use serde_json::Value;

use super::adapter::AdapterEvent;
use super::claude_map::ClaudeAction;

#[derive(Default)]
pub(super) struct StreamParseState {
    pub current_msg_id: Option<String>,
    stream_text_ordinals: HashMap<u64, usize>,
    next_stream_text_ordinal: usize,
    assistant_text_ordinals: HashMap<String, usize>,
}

impl StreamParseState {
    pub(super) fn next_assistant_text_key(&mut self, msg_id: &str) -> String {
        let ordinal = self
            .assistant_text_ordinals
            .entry(msg_id.to_owned())
            .or_insert(0);
        let key = format!("{msg_id}:t{}", *ordinal);
        *ordinal += 1;
        key
    }

    fn reset_stream_message(&mut self, msg_id: Option<String>) {
        self.current_msg_id = msg_id;
        self.stream_text_ordinals.clear();
        self.next_stream_text_ordinal = 0;
    }

    fn next_stream_text_event(&mut self, index: u64, text: &str) -> AdapterEvent {
        match &self.current_msg_id {
            Some(msg_id) => {
                let ordinal = *self.stream_text_ordinals.entry(index).or_insert_with(|| {
                    let n = self.next_stream_text_ordinal;
                    self.next_stream_text_ordinal += 1;
                    n
                });
                AdapterEvent::KeyedAgentChunk {
                    key: format!("{msg_id}:t{ordinal}"),
                    text: text.to_owned(),
                }
            }
            None => AdapterEvent::AgentChunk {
                text: text.to_owned(),
            },
        }
    }
}

pub(super) fn parse_stream_event(state: &mut StreamParseState, val: &Value) -> ClaudeAction {
    let Some(event) = val.get("event") else {
        return ClaudeAction::Ignore;
    };
    let ev_type = event.get("type").and_then(Value::as_str).unwrap_or("");
    match ev_type {
        "message_start" => {
            let msg_id = event
                .pointer("/message/id")
                .and_then(Value::as_str)
                .map(str::to_owned);
            state.reset_stream_message(msg_id);
            ClaudeAction::Ignore
        }
        "message_stop" => {
            state.reset_stream_message(None);
            ClaudeAction::Ignore
        }
        "content_block_delta" => parse_block_delta(state, event),
        _ => ClaudeAction::Ignore,
    }
}

fn parse_block_delta(state: &mut StreamParseState, event: &Value) -> ClaudeAction {
    let Some(delta) = event.get("delta") else {
        return ClaudeAction::Ignore;
    };
    let delta_type = delta.get("type").and_then(Value::as_str).unwrap_or("");
    let index = event.get("index").and_then(Value::as_u64).unwrap_or(0);
    match delta_type {
        "text_delta" => {
            let text = delta.get("text").and_then(Value::as_str).unwrap_or("");
            if text.is_empty() {
                return ClaudeAction::Ignore;
            }
            ClaudeAction::Events(vec![state.next_stream_text_event(index, text)])
        }
        "thinking_delta" => {
            let text = delta.get("thinking").and_then(Value::as_str).unwrap_or("");
            if text.is_empty() {
                return ClaudeAction::Ignore;
            }
            ClaudeAction::Events(vec![AdapterEvent::ThoughtChunk {
                text: text.to_owned(),
            }])
        }
        _ => ClaudeAction::Ignore,
    }
}
