pub mod chat_dispatch;
pub mod chat_wake;
pub mod handoff;
pub mod inbox;
pub mod prompt;
pub mod rpc;
mod rpc_create;
mod rpc_set_chat;
mod rpc_switch;
mod rpc_task;
pub mod switch;
pub mod task_state;
pub mod tasks;
pub mod title;
pub mod wake;

pub use switch::SwitchCoordinator;
pub use task_state::{can_transition, TaskState};
pub use wake::{WakeCoordinator, WakePolicy};
