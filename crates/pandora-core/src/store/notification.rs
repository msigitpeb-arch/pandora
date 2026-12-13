use rusqlite::Row;
use serde::{Deserialize, Serialize};

use super::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NotificationRecord {
    pub id: i64,
    pub kind: String,
    pub orchestrator_id: Option<i64>,
    pub pane_id: Option<i64>,
    pub task_id: Option<i64>,
    pub title: String,
    pub action: Option<String>,
    pub read: bool,
    pub created_at: i64,
}

pub struct NewNotification<'a> {
    pub kind: &'a str,
    pub orchestrator_id: Option<i64>,
    pub pane_id: Option<i64>,
    pub task_id: Option<i64>,
    pub title: &'a str,
    pub action: Option<&'a str>,
}

impl Store {
    pub fn insert_notification(
        &self,
        new: NewNotification<'_>,
    ) -> Result<NotificationRecord, CoreError> {
        let created_at = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO notification
             (kind, orchestrator_id, pane_id, task_id, title, action, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            (
                new.kind,
                new.orchestrator_id,
                new.pane_id,
                new.task_id,
                new.title,
                new.action,
                created_at,
            ),
        )?;
        Ok(NotificationRecord {
            id: conn.last_insert_rowid(),
            kind: new.kind.to_owned(),
            orchestrator_id: new.orchestrator_id,
            pane_id: new.pane_id,
            task_id: new.task_id,
            title: new.title.to_owned(),
            action: new.action.map(str::to_owned),
            read: false,
            created_at,
        })
    }

    pub fn has_unread_pane_notification(
        &self,
        pane_id: i64,
        kind: &str,
    ) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let exists: i64 = conn.query_row(
            "SELECT EXISTS(
                SELECT 1 FROM notification
                WHERE pane_id = ?1 AND kind = ?2 AND read = 0
            )",
            (pane_id, kind),
            |row| row.get(0),
        )?;
        Ok(exists != 0)
    }

    pub fn list_notifications(
        &self,
        unread_only: bool,
        limit: usize,
    ) -> Result<Vec<NotificationRecord>, CoreError> {
        let conn = self.lock()?;
        let sql = if unread_only {
            "SELECT id, kind, orchestrator_id, pane_id, task_id, title, action, read, created_at
             FROM notification WHERE read = 0 ORDER BY id DESC LIMIT ?1"
        } else {
            "SELECT id, kind, orchestrator_id, pane_id, task_id, title, action, read, created_at
             FROM notification ORDER BY id DESC LIMIT ?1"
        };
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([limit as i64], map_notification)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn mark_notifications_read(&self, ids: &[i64]) -> Result<usize, CoreError> {
        if ids.is_empty() {
            return Ok(0);
        }
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        let mut updated = 0usize;
        for &id in ids {
            updated += tx.execute(
                "UPDATE notification SET read = 1 WHERE id = ?1 AND read = 0",
                [id],
            )?;
        }
        tx.commit()?;
        Ok(updated)
    }
}

fn map_notification(row: &Row<'_>) -> rusqlite::Result<NotificationRecord> {
    let read: i64 = row.get(7)?;
    Ok(NotificationRecord {
        id: row.get(0)?,
        kind: row.get(1)?,
        orchestrator_id: row.get(2)?,
        pane_id: row.get(3)?,
        task_id: row.get(4)?,
        title: row.get(5)?,
        action: row.get(6)?,
        read: read != 0,
        created_at: row.get(8)?,
    })
}
