use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};

use crate::store::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SkillManifest {
    pub skill: String,
    pub agent: String,
    pub target: String,
    pub hash: String,
    pub installed_at: i64,
}

pub fn get(store: &Store, skill: &str, agent: &str) -> Result<Option<SkillManifest>, CoreError> {
    let conn = store.lock()?;
    conn.query_row(
        "SELECT skill, agent, target, hash, installed_at
         FROM skill_install WHERE skill = ?1 AND agent = ?2",
        (skill, agent),
        |r| {
            Ok(SkillManifest {
                skill: r.get(0)?,
                agent: r.get(1)?,
                target: r.get(2)?,
                hash: r.get(3)?,
                installed_at: r.get(4)?,
            })
        },
    )
    .optional()
    .map_err(Into::into)
}

pub fn put(
    store: &Store,
    skill: &str,
    agent: &str,
    target: &str,
    hash: &str,
) -> Result<(), CoreError> {
    let installed_at = now_unix();
    let conn = store.lock()?;
    conn.execute(
        "INSERT INTO skill_install (skill, agent, target, hash, installed_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(skill, agent) DO UPDATE SET
            target = excluded.target,
            hash = excluded.hash,
            installed_at = excluded.installed_at",
        (skill, agent, target, hash, installed_at),
    )?;
    Ok(())
}

pub fn delete(store: &Store, skill: &str, agent: &str) -> Result<bool, CoreError> {
    let conn = store.lock()?;
    let rows = conn.execute(
        "DELETE FROM skill_install WHERE skill = ?1 AND agent = ?2",
        (skill, agent),
    )?;
    Ok(rows > 0)
}
