use rusqlite::Row;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatArchive {
    pub id: i64,
    pub orchestrator_id: i64,
    pub agent: String,
    pub mode: String,
    pub messages: Value,
    pub ended_at: i64,
}

impl Store {
    pub fn insert_chat_archive(
        &self,
        orchestrator_id: i64,
        agent: &str,
        mode: &str,
        messages: &Value,
    ) -> Result<ChatArchive, CoreError> {
        let ended_at = now_unix();
        let raw = serde_json::to_string(messages)
            .map_err(|e| CoreError::Store(format!("serialize chat archive: {e}")))?;
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO chat_archive (orchestrator_id, agent, mode, messages, ended_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            (orchestrator_id, agent, mode, raw, ended_at),
        )?;
        Ok(ChatArchive {
            id: conn.last_insert_rowid(),
            orchestrator_id,
            agent: agent.to_owned(),
            mode: mode.to_owned(),
            messages: messages.clone(),
            ended_at,
        })
    }

    pub fn list_chat_archives(&self, orchestrator_id: i64) -> Result<Vec<ChatArchive>, CoreError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, orchestrator_id, agent, mode, messages, ended_at
             FROM chat_archive WHERE orchestrator_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([orchestrator_id], map_chat_archive)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }
}

fn map_chat_archive(row: &Row<'_>) -> rusqlite::Result<ChatArchive> {
    let raw: String = row.get(4)?;
    let messages: Value = serde_json::from_str(&raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(e))
    })?;
    Ok(ChatArchive {
        id: row.get(0)?,
        orchestrator_id: row.get(1)?,
        agent: row.get(2)?,
        mode: row.get(3)?,
        messages,
        ended_at: row.get(5)?,
    })
}
