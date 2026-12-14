pub mod acp;
mod acp_parse;
pub mod adapter;
pub mod claude;
mod claude_map;
mod history;
pub mod item;
pub mod jsonrpc;
mod lifecycle;
pub mod manager;
pub mod process;
pub mod rpc;
mod turn;
mod turn_items;

#[cfg(test)]
mod tests;

pub use history::SessionHistory;
pub use item::{
    ItemKind, PermissionOption, PermissionStatus, PlanEntry, SessionItem, SessionState, ToolStatus,
};
pub use manager::SessionManager;
