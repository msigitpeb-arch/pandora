use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};

use interprocess::local_socket::tokio::{Listener as LocalListener, Stream};
use interprocess::local_socket::traits::tokio::{Listener as _, Stream as _};
#[cfg(unix)]
use interprocess::local_socket::{GenericFilePath, ToFsName};
use interprocess::local_socket::{GenericNamespaced, ListenerOptions, Name, ToNsName};
#[cfg(windows)]
use interprocess::os::windows::local_socket::ListenerOptionsExt;
#[cfg(windows)]
use interprocess::os::windows::security_descriptor::SecurityDescriptor;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader, ReadBuf};

use crate::codec::{decode, encode, ProtoError, MAX_LINE_BYTES};
use crate::message::Message;

pub struct Listener {
    inner: LocalListener,
}

pub struct Connection {
    reader: ReadHalf,
    writer: WriteHalf,
}

#[derive(Clone)]
struct SharedStream(Arc<Stream>);

impl AsyncRead for SharedStream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        Pin::new(&mut &*self.0).poll_read(cx, buf)
    }
}

impl AsyncWrite for SharedStream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        Pin::new(&mut &*self.0).poll_write(cx, buf)
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut &*self.0).poll_flush(cx)
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut &*self.0).poll_shutdown(cx)
    }
}

pub struct ReadHalf {
    inner: BufReader<SharedStream>,
    buf: Vec<u8>,
    poisoned: bool,
}

pub struct WriteHalf {
    inner: SharedStream,
}

pub use crate::endpoint::default_endpoint;

fn to_socket_name(endpoint: &str) -> Result<Name<'_>, ProtoError> {
    #[cfg(windows)]
    {
        endpoint
            .to_ns_name::<GenericNamespaced>()
            .map_err(ProtoError::Io)
    }
    #[cfg(unix)]
    {
        if endpoint.contains('/') {
            std::path::Path::new(endpoint)
                .to_fs_name::<GenericFilePath>()
                .map_err(ProtoError::Io)
        } else {
            endpoint
                .to_ns_name::<GenericNamespaced>()
                .map_err(ProtoError::Io)
        }
    }
}

pub async fn listen(endpoint: &str) -> Result<Listener, ProtoError> {
    #[cfg(unix)]
    prepare_unix_socket_path(endpoint)?;

    let name = to_socket_name(endpoint)?;
    let opts = ListenerOptions::new().name(name);
    #[cfg(windows)]
    let opts = {
        let sd = windows_owner_system_sd()?;
        opts.security_descriptor(sd)
    };
    let inner = opts.create_tokio()?;

    #[cfg(unix)]
    set_unix_socket_permissions(endpoint)?;

    Ok(Listener { inner })
}

#[cfg(windows)]
fn windows_owner_system_sd() -> Result<SecurityDescriptor, ProtoError> {
    let sddl = widestring::u16cstr!("D:P(A;;GA;;;OW)(A;;GA;;;SY)");
    SecurityDescriptor::deserialize(sddl).map_err(ProtoError::Io)
}

#[cfg(unix)]
fn prepare_unix_socket_path(endpoint: &str) -> Result<(), ProtoError> {
    let path = std::path::Path::new(endpoint);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(ProtoError::Io(e)),
    }
}

#[cfg(unix)]
fn set_unix_socket_permissions(endpoint: &str) -> Result<(), ProtoError> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(endpoint, std::fs::Permissions::from_mode(0o600))?;
    Ok(())
}

impl Listener {
    pub async fn accept(&self) -> Result<Connection, ProtoError> {
        let stream = self.inner.accept().await?;
        Ok(Connection::from_stream(stream))
    }
}

pub async fn connect(endpoint: &str) -> Result<Connection, ProtoError> {
    let name = to_socket_name(endpoint)?;
    let stream = Stream::connect(name).await?;
    Ok(Connection::from_stream(stream))
}

impl Connection {
    fn from_stream(stream: Stream) -> Self {
        let shared = SharedStream(Arc::new(stream));
        Self {
            reader: ReadHalf {
                inner: BufReader::new(shared.clone()),
                buf: Vec::new(),
                poisoned: false,
            },
            writer: WriteHalf { inner: shared },
        }
    }

    pub fn split(self) -> (ReadHalf, WriteHalf) {
        (self.reader, self.writer)
    }

    pub async fn send(&mut self, msg: &Message) -> Result<(), ProtoError> {
        self.writer.send(msg).await
    }

    pub async fn send_raw(&mut self, bytes: &[u8]) -> Result<(), ProtoError> {
        self.writer.send_raw(bytes).await
    }

    pub async fn recv(&mut self) -> Result<Option<Message>, ProtoError> {
        self.reader.recv().await
    }
}

impl WriteHalf {
    pub async fn send(&mut self, msg: &Message) -> Result<(), ProtoError> {
        let bytes = encode(msg)?;
        self.send_raw(&bytes).await
    }

    pub async fn send_raw(&mut self, bytes: &[u8]) -> Result<(), ProtoError> {
        self.inner.write_all(bytes).await?;
        self.inner.flush().await?;
        Ok(())
    }
}

impl ReadHalf {
    pub async fn recv(&mut self) -> Result<Option<Message>, ProtoError> {
        if self.poisoned {
            return Err(ProtoError::Closed);
        }
        self.buf.clear();
        loop {
            let available = self.inner.fill_buf().await?;
            if available.is_empty() {
                if self.buf.is_empty() {
                    return Ok(None);
                }
                self.buf.clear();
                return Err(ProtoError::InvalidMessage(
                    "unexpected EOF before newline".into(),
                ));
            }
            if let Some(pos) = available.iter().position(|&b| b == b'\n') {
                return self.finish_line(pos);
            }
            let len = available.len();
            let total = self.buf.len() + len;
            if total > MAX_LINE_BYTES {
                return Err(self.reject_oversize(total, len));
            }
            self.buf.extend_from_slice(available);
            self.inner.consume(len);
        }
    }

    fn finish_line(&mut self, pos: usize) -> Result<Option<Message>, ProtoError> {
        let total = self.buf.len() + pos;
        if total > MAX_LINE_BYTES {
            return Err(self.reject_oversize(total, pos + 1));
        }
        self.buf.extend_from_slice(&self.inner.buffer()[..pos]);
        self.inner.consume(pos + 1);
        let res = decode(&self.buf);
        self.buf.clear();
        res.map(Some)
    }

    fn reject_oversize(&mut self, total: usize, consume: usize) -> ProtoError {
        self.inner.consume(consume);
        self.buf.clear();
        self.poisoned = true;
        ProtoError::TooLarge(total)
    }
}
