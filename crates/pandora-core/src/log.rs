use std::path::Path;

use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling::{RollingFileAppender, Rotation};

use crate::CoreError;

pub fn init(data_dir: &Path) -> Result<WorkerGuard, CoreError> {
    let logs_dir = data_dir.join("logs");
    std::fs::create_dir_all(&logs_dir)?;
    let appender = RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("core.log")
        .max_log_files(7)
        .build(&logs_dir)
        .map_err(|err| CoreError::Io(std::io::Error::other(err.to_string())))?;
    let (writer, guard) = tracing_appender::non_blocking(appender);
    let _ = tracing_subscriber::fmt()
        .with_writer(writer)
        .with_ansi(false)
        .try_init();
    Ok(guard)
}
