use std::fs::{File, OpenOptions, TryLockError};
use std::path::Path;
use std::time::{Duration, Instant};

use crate::CoreError;

pub struct InstanceLock(File);

impl Drop for InstanceLock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

pub fn acquire(data_dir: &Path, wait: Duration) -> Result<InstanceLock, CoreError> {
    let path = data_dir.join("core.lock");
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    let deadline = Instant::now() + wait;
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(InstanceLock(file)),
            Err(TryLockError::WouldBlock) => {
                let now = Instant::now();
                if now >= deadline {
                    return Err(CoreError::AlreadyRunning);
                }
                std::thread::sleep(Duration::from_millis(50).min(deadline - now));
            }
            Err(TryLockError::Error(err)) => return Err(CoreError::Io(err)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("pandora-lock-test-{name}-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn second_acquire_fails_until_first_dropped() {
        let dir = temp_dir("reacquire");
        let first = acquire(&dir, Duration::ZERO).unwrap();
        let err = acquire(&dir, Duration::ZERO).err().unwrap();
        assert!(matches!(err, CoreError::AlreadyRunning));
        drop(first);
        let second = acquire(&dir, Duration::ZERO);
        assert!(second.is_ok());
        drop(second);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
