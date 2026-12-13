use serde_json::Value;
use thiserror::Error;

use crate::message::{ErrorBody, ErrorCode, Message};
use crate::PROTOCOL_VERSION;

pub const MAX_LINE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Error)]
pub enum ProtoError {
    #[error("protocol version {got} is not supported (expected {expected})")]
    UnsupportedVersion { got: u64, expected: u32 },
    #[error("invalid message: {0}")]
    InvalidMessage(String),
    #[error("message size {0} exceeds max {MAX_LINE_BYTES} bytes")]
    TooLarge(usize),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("connection closed")]
    Closed,
}

impl ProtoError {
    pub fn to_body(&self) -> ErrorBody {
        let code = match self {
            Self::UnsupportedVersion { .. } => ErrorCode::UnsupportedVersion,
            Self::InvalidMessage(_) | Self::TooLarge(_) => ErrorCode::InvalidMessage,
            Self::Io(_) | Self::Closed => ErrorCode::Internal,
        };
        ErrorBody::new(code, self.to_string())
    }
}

pub fn encode(msg: &Message) -> Result<Vec<u8>, ProtoError> {
    let mut buf = serde_json::to_vec(msg).map_err(|e| ProtoError::InvalidMessage(e.to_string()))?;
    buf.push(b'\n');
    if buf.len() > MAX_LINE_BYTES {
        return Err(ProtoError::TooLarge(buf.len()));
    }
    Ok(buf)
}

pub fn decode(line: &[u8]) -> Result<Message, ProtoError> {
    if line.len() > MAX_LINE_BYTES {
        return Err(ProtoError::TooLarge(line.len()));
    }
    let val: Value =
        serde_json::from_slice(line).map_err(|e| ProtoError::InvalidMessage(e.to_string()))?;
    let v = val
        .get("v")
        .ok_or_else(|| ProtoError::InvalidMessage("missing field 'v'".into()))?;
    let got = v.as_u64().ok_or_else(|| {
        ProtoError::InvalidMessage("field 'v' must be an unsigned integer".into())
    })?;
    if got != u64::from(PROTOCOL_VERSION) {
        return Err(ProtoError::UnsupportedVersion {
            got,
            expected: PROTOCOL_VERSION,
        });
    }
    serde_json::from_value(val).map_err(|e| ProtoError::InvalidMessage(e.to_string()))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::message::{Event, Request, Response};

    #[test]
    fn round_trip_all_message_variants() {
        let cases = [
            Message::Request(Request::new(1, "ping", json!({"x": 42}))),
            Message::Response(Response::ok(1, json!({"pong": true}))),
            Message::Response(Response::err(
                2,
                ErrorBody::new(ErrorCode::UnknownMethod, "nope"),
            )),
            Message::Event(Event::new("status", json!({"ready": true}))),
        ];
        for msg in cases {
            let encoded = encode(&msg).unwrap();
            assert!(encoded.ends_with(b"\n"));
            let decoded = decode(&encoded).unwrap();
            assert_eq!(decoded, msg);
        }
    }

    #[test]
    fn decode_rejects_unsupported_version() {
        let raw = br#"{"v":2,"kind":"request","id":1,"method":"ping"}"#;
        let err = decode(raw).unwrap_err();
        assert!(matches!(
            err,
            ProtoError::UnsupportedVersion {
                got: 2,
                expected: 1
            }
        ));
        let msg = err.to_string();
        assert!(msg.contains('2') && msg.contains('1'));
    }

    #[test]
    fn decode_rejects_invalid_json() {
        let err = decode(b"{not json").unwrap_err();
        assert!(matches!(err, ProtoError::InvalidMessage(_)));
    }

    #[test]
    fn decode_rejects_missing_version() {
        let err = decode(br#"{"kind":"request","id":1,"method":"ping"}"#).unwrap_err();
        assert!(matches!(err, ProtoError::InvalidMessage(_)));
    }

    #[test]
    fn decode_rejects_oversized_line() {
        let line = vec![b' '; MAX_LINE_BYTES + 1];
        let err = decode(&line).unwrap_err();
        assert!(matches!(err, ProtoError::TooLarge(n) if n == MAX_LINE_BYTES + 1));
    }
}
