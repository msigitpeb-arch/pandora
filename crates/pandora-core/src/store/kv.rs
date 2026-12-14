use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Layout {
    pub name: String,
    pub data: Value,
    pub updated_at: i64,
}

impl Store {
    pub fn save_layout(&self, name: &str, data: &Value) -> Result<(), CoreError> {
        let json = serde_json::to_string(data).map_err(|e| CoreError::Store(e.to_string()))?;
        let updated_at = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO layout (name, data, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(name) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
            (name, json, updated_at),
        )?;
        Ok(())
    }

    pub fn load_layout(&self, name: &str) -> Result<Option<Layout>, CoreError> {
        let conn = self.lock()?;
        let row: Option<(String, String, i64)> = conn
            .query_row(
                "SELECT name, data, updated_at FROM layout WHERE name = ?1",
                [name],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        match row {
            Some((name, raw, updated_at)) => {
                let data =
                    serde_json::from_str(&raw).map_err(|e| CoreError::Store(e.to_string()))?;
                Ok(Some(Layout {
                    name,
                    data,
                    updated_at,
                }))
            }
            None => Ok(None),
        }
    }

    pub fn set_setting(&self, key: &str, value: &Value) -> Result<(), CoreError> {
        let json = serde_json::to_string(value).map_err(|e| CoreError::Store(e.to_string()))?;
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO setting (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, json),
        )?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<Value>, CoreError> {
        let conn = self.lock()?;
        let raw: Option<String> = conn
            .query_row("SELECT value FROM setting WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()?;
        match raw {
            Some(s) => serde_json::from_str(&s)
                .map(Some)
                .map_err(|e| CoreError::Store(e.to_string())),
            None => Ok(None),
        }
    }

    pub fn delete_setting(&self, key: &str) -> Result<(), CoreError> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM setting WHERE key = ?1", [key])?;
        Ok(())
    }
}
