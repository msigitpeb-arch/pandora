use rusqlite::Row;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatItemRow {
    pub id: i64,
    pub orchestrator_id: i64,
    pub item_id: String,
    pub seq: i64,
    pub kind: String,
    pub data: Value,
    pub updated_at: i64,
}

impl Store {
    pub fn upsert_chat_item(
        &self,
        orchestrator_id: i64,
        item_id: &str,
        seq: i64,
        kind: &str,
        data: &Value,
    ) -> Result<(), CoreError> {
        let updated_at = now_unix();
        let raw = serde_json::to_string(data)
            .map_err(|e| CoreError::Store(format!("serialize chat item: {e}")))?;
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO chat_item (orchestrator_id, item_id, seq, kind, data, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(orchestrator_id, item_id) DO UPDATE SET
                seq = excluded.seq,
                kind = excluded.kind,
                data = excluded.data,
                updated_at = excluded.updated_at",
            (orchestrator_id, item_id, seq, kind, raw, updated_at),
        )?;
        Ok(())
    }

    pub fn list_chat_items(&self, orchestrator_id: i64) -> Result<Vec<ChatItemRow>, CoreError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, orchestrator_id, item_id, seq, kind, data, updated_at
             FROM chat_item WHERE orchestrator_id = ?1 ORDER BY seq ASC, id ASC",
        )?;
        let rows = stmt.query_map([orchestrator_id], map_chat_item)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn max_chat_item_seq(&self, orchestrator_id: i64) -> Result<i64, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT COALESCE(MAX(seq), 0) FROM chat_item WHERE orchestrator_id = ?1",
            [orchestrator_id],
            |row| row.get(0),
        )
        .map_err(Into::into)
    }
}

fn map_chat_item(row: &Row<'_>) -> rusqlite::Result<ChatItemRow> {
    let raw: String = row.get(5)?;
    let data: Value = serde_json::from_str(&raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(5, rusqlite::types::Type::Text, Box::new(e))
    })?;
    Ok(ChatItemRow {
        id: row.get(0)?,
        orchestrator_id: row.get(1)?,
        item_id: row.get(2)?,
        seq: row.get(3)?,
        kind: row.get(4)?,
        data,
        updated_at: row.get(6)?,
    })
}
