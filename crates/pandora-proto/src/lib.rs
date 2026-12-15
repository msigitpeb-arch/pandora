#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

pub const PROTOCOL_VERSION: u32 = 1;

pub mod codec;
pub mod endpoint;
pub mod message;
pub mod transport;

pub use codec::{decode, encode, ProtoError, MAX_LINE_BYTES};
pub use endpoint::default_endpoint;
pub use message::{ErrorBody, ErrorCode, Event, Message, Request, Response};
pub use transport::{connect, listen, Connection, Listener, ReadHalf, WriteHalf};
