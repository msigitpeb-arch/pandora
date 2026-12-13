use std::path::PathBuf;

use rusqlite::Row;
use serde::{Deserialize, Serialize};

use super::{now_unix, Store};
use crate::pty::{PaneInfo, PaneStatus};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PaneRecord {
    pub id: u64,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub cols: u16,
    pub rows: u16,
    pub status: PaneStatus,
    pub created_at: i64,
}

impl PaneRecord {
    pub fn to_pane_info(&self) -> PaneInfo {
        PaneInfo {
            id: self.id,
            command: self.command.clone(),
            args: self.args.clone(),
            cwd: self.cwd.clone(),
            cols: self.cols,
            rows: self.rows,
            status: self.status,
        }
    }
}

impl Store {
    pub fn pane_upsert(&self, info: &PaneInfo) -> Result<(), CoreError> {
        let args =
            serde_json::to_string(&info.args).map_err(|e| CoreError::Store(e.to_string()))?;
        let cwd = info.cwd.to_string_lossy().into_owned();
        let (status, exit_code) = status_parts(info.status);
        let created_at = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO pane (id, command, args, cwd, cols, rows, status, exit_code, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                command = excluded.command,
                args = excluded.args,
                cwd = excluded.cwd,
                cols = excluded.cols,
                rows = excluded.rows,
                status = excluded.status,
                exit_code = excluded.exit_code",
            (
                info.id as i64,
                &info.command,
                args,
                cwd,
                i64::from(info.cols),
                i64::from(info.rows),
                status,
                exit_code,
                created_at,
            ),
        )?;
        Ok(())
    }

    pub fn pane_set_exited(&self, id: u64, exit_code: Option<i32>) -> Result<(), CoreError> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE pane SET status = 'exited', exit_code = ?2 WHERE id = ?1",
            (id as i64, exit_code),
        )?;
        Ok(())
    }

    pub fn pane_delete(&self, id: u64) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute("DELETE FROM pane WHERE id = ?1", [id as i64])?;
        Ok(changed > 0)
    }

    pub fn list_panes(&self) -> Result<Vec<PaneRecord>, CoreError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, command, args, cwd, cols, rows, status, exit_code, created_at
             FROM pane ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([], map_pane)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn max_pane_id(&self) -> Result<u64, CoreError> {
        let conn = self.lock()?;
        let max_id: i64 =
            conn.query_row("SELECT COALESCE(MAX(id), 0) FROM pane", [], |r| r.get(0))?;
        Ok(max_id.max(0) as u64)
    }

    pub fn mark_running_panes_exited(&self) -> Result<usize, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE pane SET status = 'exited' WHERE status = 'running'",
            [],
        )?;
        Ok(changed)
    }
}

fn status_parts(status: PaneStatus) -> (&'static str, Option<i32>) {
    match status {
        PaneStatus::Running => ("running", None),
        PaneStatus::Exited { code } => ("exited", code),
    }
}

fn map_pane(row: &Row<'_>) -> rusqlite::Result<PaneRecord> {
    let id: i64 = row.get(0)?;
    let command: Option<String> = row.get(1)?;
    let raw_args: Option<String> = row.get(2)?;
    let args: Vec<String> = raw_args
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default();
    let cwd: Option<String> = row.get(3)?;
    let cols: Option<i64> = row.get(4)?;
    let rows: Option<i64> = row.get(5)?;
    let status_str: String = row.get(6)?;
    let exit_code: Option<i32> = row.get(7)?;
    let created_at: i64 = row.get(8)?;
    let status = match status_str.as_str() {
        "running" => PaneStatus::Running,
        _ => PaneStatus::Exited { code: exit_code },
    };
    Ok(PaneRecord {
        id: id.max(0) as u64,
        command: command.unwrap_or_default(),
        args,
        cwd: PathBuf::from(cwd.unwrap_or_default()),
        cols: cols.unwrap_or(80).clamp(0, i64::from(u16::MAX)) as u16,
        rows: rows.unwrap_or(24).clamp(0, i64::from(u16::MAX)) as u16,
        status,
        created_at,
    })
}
