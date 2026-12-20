pub mod acp;
mod acp_config;
mod acp_parse;
pub mod adapter;
pub mod attachments;
mod auto_allow;
mod cancel;
pub mod claude;
mod claude_auth;
mod claude_map;
mod claude_stream_map;
mod codex;
mod codex_input;
mod codex_map;
mod connect;
mod context;
mod history;
pub mod item;
pub mod jsonrpc;
mod lifecycle;
mod manager;
mod model_note;
pub(crate) mod models_cache;
pub mod orchestrator_brief;
mod paths;
pub mod process;
pub mod rpc;
mod stderr;
mod switch;
mod turn;
mod turn_items;

#[cfg(test)]
mod tests;

pub use attachments::SendAttachment;
pub use history::SessionHistory;
pub use item::{
    ItemKind, PermissionOption, PermissionStatus, PlanEntry, SessionItem, SessionState, ToolStatus,
};
pub use manager::SessionManager;
