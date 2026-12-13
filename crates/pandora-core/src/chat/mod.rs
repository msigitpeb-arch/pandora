pub mod claude;
pub mod message;
pub mod service;
pub mod tail;

pub use message::{ChatKind, ChatMessage};
pub use service::{poll_transcript, ChatService, TailState};
pub use tail::TranscriptTail;
