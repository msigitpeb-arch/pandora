use rusqlite::{OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Task {
    pub id: i64,
    pub orchestrator_id: i64,
    pub title: String,
    pub spec: String,
    pub agent: Option<String>,
    pub status: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Worker {
    pub id: i64,
    pub orchestrator_id: i64,
    pub task_id: Option<i64>,
    pub agent: String,
    pub pane_id: Option<i64>,
    pub status: String,
    pub created_at: i64,
    pub chat_orch_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MessageRecord {
    pub id: i64,
    pub orchestrator_id: i64,
    pub worker_id: Option<i64>,
    pub kind: String,
    pub body: Value,
    pub read: bool,
    pub created_at: i64,
}

impl Store {
    pub fn insert_task(
        &self,
        orchestrator_id: i64,
        title: &str,
        spec: &str,
        agent: Option<&str>,
        status: &str,
    ) -> Result<Task, CoreError> {
        let now = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO task (orchestrator_id, title, spec, agent, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            (orchestrator_id, title, spec, agent, status, now, now),
        )?;
        Ok(Task {
            id: conn.last_insert_rowid(),
            orchestrator_id,
            title: title.to_owned(),
            spec: spec.to_owned(),
            agent: agent.map(str::to_owned),
            status: status.to_owned(),
            created_at: now,
            updated_at: now,
        })
    }

    pub fn get_task(&self, id: i64) -> Result<Option<Task>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, orchestrator_id, title, spec, agent, status, created_at, updated_at
             FROM task WHERE id = ?1",
            [id],
            map_task,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_tasks(&self, orchestrator_id: i64) -> Result<Vec<Task>, CoreError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, orchestrator_id, title, spec, agent, status, created_at, updated_at
             FROM task WHERE orchestrator_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([orchestrator_id], map_task)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn update_task_status(&self, id: i64, status: &str) -> Result<bool, CoreError> {
        let now = now_unix();
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE task SET status = ?2, updated_at = ?3 WHERE id = ?1",
            (id, status, now),
        )?;
        Ok(changed > 0)
    }

    pub fn insert_worker(
        &self,
        orchestrator_id: i64,
        task_id: Option<i64>,
        agent: &str,
        pane_id: Option<i64>,
        status: &str,
    ) -> Result<Worker, CoreError> {
        let created_at = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO worker (orchestrator_id, task_id, agent, pane_id, status, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            (orchestrator_id, task_id, agent, pane_id, status, created_at),
        )?;
        Ok(Worker {
            id: conn.last_insert_rowid(),
            orchestrator_id,
            task_id,
            agent: agent.to_owned(),
            pane_id,
            status: status.to_owned(),
            created_at,
            chat_orch_id: None,
        })
    }

    pub fn get_worker(&self, id: i64) -> Result<Option<Worker>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, orchestrator_id, task_id, agent, pane_id, status, created_at, chat_orch_id
             FROM worker WHERE id = ?1",
            [id],
            map_worker,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn get_worker_by_chat_orch(&self, chat_orch_id: i64) -> Result<Option<Worker>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, orchestrator_id, task_id, agent, pane_id, status, created_at, chat_orch_id
             FROM worker WHERE chat_orch_id = ?1 ORDER BY id DESC LIMIT 1",
            [chat_orch_id],
            map_worker,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_workers(&self, orchestrator_id: i64) -> Result<Vec<Worker>, CoreError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, orchestrator_id, task_id, agent, pane_id, status, created_at, chat_orch_id
             FROM worker WHERE orchestrator_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([orchestrator_id], map_worker)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn count_running_chat_workers(&self, orchestrator_id: i64) -> Result<usize, CoreError> {
        let conn = self.lock()?;
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM worker
             WHERE orchestrator_id = ?1 AND chat_orch_id IS NOT NULL
               AND status NOT IN ('done', 'failed', 'prompt_failed')",
            [orchestrator_id],
            |row| row.get(0),
        )?;
        Ok(count.max(0) as usize)
    }

    pub fn update_worker_status(&self, id: i64, status: &str) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute("UPDATE worker SET status = ?2 WHERE id = ?1", (id, status))?;
        Ok(changed > 0)
    }

    pub fn update_worker_pane(&self, id: i64, pane_id: Option<i64>) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE worker SET pane_id = ?2 WHERE id = ?1",
            (id, pane_id),
        )?;
        Ok(changed > 0)
    }

    pub fn update_worker_chat_orch(
        &self,
        id: i64,
        chat_orch_id: Option<i64>,
    ) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE worker SET chat_orch_id = ?2 WHERE id = ?1",
            (id, chat_orch_id),
        )?;
        Ok(changed > 0)
    }

    pub fn insert_message(
        &self,
        orchestrator_id: i64,
        worker_id: Option<i64>,
        kind: &str,
        body: &Value,
    ) -> Result<MessageRecord, CoreError> {
        let created_at = now_unix();
        let raw = serde_json::to_string(body).map_err(|e| CoreError::Store(e.to_string()))?;
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO message (orchestrator_id, worker_id, kind, body, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            (orchestrator_id, worker_id, kind, raw, created_at),
        )?;
        Ok(MessageRecord {
            id: conn.last_insert_rowid(),
            orchestrator_id,
            worker_id,
            kind: kind.to_owned(),
            body: body.clone(),
            read: false,
            created_at,
        })
    }

    pub fn get_message(&self, id: i64) -> Result<Option<MessageRecord>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, orchestrator_id, worker_id, kind, body, read, created_at
             FROM message WHERE id = ?1",
            [id],
            map_message,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_messages(&self, orchestrator_id: i64) -> Result<Vec<MessageRecord>, CoreError> {
        self.list_messages_filtered(orchestrator_id, false)
    }

    pub fn list_messages_filtered(
        &self,
        orchestrator_id: i64,
        unread_only: bool,
    ) -> Result<Vec<MessageRecord>, CoreError> {
        let conn = self.lock()?;
        let sql = if unread_only {
            "SELECT id, orchestrator_id, worker_id, kind, body, read, created_at
             FROM message WHERE orchestrator_id = ?1 AND read = 0 ORDER BY id ASC"
        } else {
            "SELECT id, orchestrator_id, worker_id, kind, body, read, created_at
             FROM message WHERE orchestrator_id = ?1 ORDER BY id ASC"
        };
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([orchestrator_id], map_message)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn count_unread_messages(&self, orchestrator_id: i64) -> Result<usize, CoreError> {
        let conn = self.lock()?;
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM message WHERE orchestrator_id = ?1 AND read = 0",
            [orchestrator_id],
            |row| row.get(0),
        )?;
        Ok(count.max(0) as usize)
    }

    pub fn mark_messages_read(&self, ids: &[i64]) -> Result<usize, CoreError> {
        if ids.is_empty() {
            return Ok(0);
        }
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        let mut updated = 0usize;
        for &id in ids {
            updated += tx.execute(
                "UPDATE message SET read = 1 WHERE id = ?1 AND read = 0",
                [id],
            )?;
        }
        tx.commit()?;
        Ok(updated)
    }
}

fn map_task(row: &Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        id: row.get(0)?,
        orchestrator_id: row.get(1)?,
        title: row.get(2)?,
        spec: row.get(3)?,
        agent: row.get(4)?,
        status: row.get(5)?,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

fn map_worker(row: &Row<'_>) -> rusqlite::Result<Worker> {
    Ok(Worker {
        id: row.get(0)?,
        orchestrator_id: row.get(1)?,
        task_id: row.get(2)?,
        agent: row.get(3)?,
        pane_id: row.get(4)?,
        status: row.get(5)?,
        created_at: row.get(6)?,
        chat_orch_id: row.get(7)?,
    })
}

fn map_message(row: &Row<'_>) -> rusqlite::Result<MessageRecord> {
    let raw: String = row.get(4)?;
    let body: Value = serde_json::from_str(&raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let read: i64 = row.get(5)?;
    Ok(MessageRecord {
        id: row.get(0)?,
        orchestrator_id: row.get(1)?,
        worker_id: row.get(2)?,
        kind: row.get(3)?,
        body,
        read: read != 0,
        created_at: row.get(6)?,
    })
}
