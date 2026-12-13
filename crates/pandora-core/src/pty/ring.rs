pub const DEFAULT_SCROLLBACK_BYTES: usize = 1024 * 1024;
const SCROLLBACK_ENV: &str = "PANDORA_SCROLLBACK_BYTES";

pub fn default_capacity() -> usize {
    std::env::var(SCROLLBACK_ENV)
        .ok()
        .and_then(|val| val.trim().parse::<usize>().ok())
        .unwrap_or(DEFAULT_SCROLLBACK_BYTES)
}

#[derive(Debug, Clone)]
pub struct RingBuffer {
    buf: Vec<u8>,
    cap: usize,
    head: usize,
    len: usize,
}

impl RingBuffer {
    pub fn new(cap: usize) -> Self {
        Self {
            buf: vec![0; cap],
            cap,
            head: 0,
            len: 0,
        }
    }

    pub fn capacity(&self) -> usize {
        self.cap
    }

    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn push(&mut self, data: &[u8]) {
        if self.cap == 0 || data.is_empty() {
            return;
        }
        if data.len() >= self.cap {
            let tail = &data[data.len() - self.cap..];
            self.buf.copy_from_slice(tail);
            self.head = 0;
            self.len = self.cap;
            return;
        }
        let overflow = (self.len + data.len()).saturating_sub(self.cap);
        if overflow > 0 {
            self.head = (self.head + overflow) % self.cap;
            self.len -= overflow;
        }
        let start = (self.head + self.len) % self.cap;
        let first = (self.cap - start).min(data.len());
        self.buf[start..start + first].copy_from_slice(&data[..first]);
        let rest = data.len() - first;
        if rest > 0 {
            self.buf[..rest].copy_from_slice(&data[first..]);
        }
        self.len += data.len();
    }

    pub fn snapshot(&self) -> Vec<u8> {
        if self.len == 0 {
            return Vec::new();
        }
        let end = self.head + self.len;
        if end <= self.cap {
            return self.buf[self.head..end].to_vec();
        }
        let mut out = Vec::with_capacity(self.len);
        out.extend_from_slice(&self.buf[self.head..]);
        out.extend_from_slice(&self.buf[..end - self.cap]);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn push_under_capacity_preserves_order() {
        let mut rb = RingBuffer::new(8);
        rb.push(b"abc");
        rb.push(b"de");
        assert_eq!(rb.len(), 5);
        assert_eq!(rb.snapshot(), b"abcde");
    }

    #[test]
    fn wrap_drops_oldest_bytes() {
        let mut rb = RingBuffer::new(5);
        rb.push(b"abcd");
        rb.push(b"efg");
        assert_eq!(rb.len(), 5);
        assert_eq!(rb.snapshot(), b"cdefg");

        rb.push(b"1234567");
        assert_eq!(rb.snapshot(), b"34567");
    }

    #[test]
    fn zero_and_one_capacity_are_safe() {
        let mut zero = RingBuffer::new(0);
        zero.push(b"hello");
        assert!(zero.is_empty());
        assert_eq!(zero.snapshot(), Vec::<u8>::new());

        let mut one = RingBuffer::new(1);
        one.push(b"ab");
        assert_eq!(one.len(), 1);
        assert_eq!(one.snapshot(), b"b");
        one.push(b"");
        assert_eq!(one.snapshot(), b"b");
        one.push(b"z");
        assert_eq!(one.snapshot(), b"z");
    }
}
