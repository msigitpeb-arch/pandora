use rusqlite::{OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use super::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Orchestrator {
    pub id: i64,
    pub project_id: i64,
    pub number: i64,
    pub slug: Option<String>,
    pub agent: String,
    pub worktree_path: Option<String>,
    pub branch: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NewOrchestrator<'a> {
    pub project_id: i64,
    pub number: i64,
    pub slug: Option<&'a str>,
    pub agent: &'a str,
    pub worktree_path: Option<&'a str>,
    pub branch: Option<&'a str>,
}

impl NewOrchestrator<'_> {
    fn into_record(self, id: i64, created_at: i64) -> Orchestrator {
        Orchestrator {
            id,
            project_id: self.project_id,
            number: self.number,
            slug: self.slug.map(str::to_owned),
            agent: self.agent.to_owned(),
            worktree_path: self.worktree_path.map(str::to_owned),
            branch: self.branch.map(str::to_owned),
            created_at,
        }
    }
}

impl Store {
    pub fn insert_orchestrator(
        &self,
        input: NewOrchestrator<'_>,
    ) -> Result<Orchestrator, CoreError> {
        let created_at = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO orchestrator
             (project_id, number, slug, agent, worktree_path, branch, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            (
                input.project_id,
                input.number,
                input.slug,
                input.agent,
                input.worktree_path,
                input.branch,
                created_at,
            ),
        )?;
        Ok(input.into_record(conn.last_insert_rowid(), created_at))
    }

    pub fn get_orchestrator(&self, id: i64) -> Result<Option<Orchestrator>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, project_id, number, slug, agent, worktree_path, branch, created_at
             FROM orchestrator WHERE id = ?1",
            [id],
            map_orchestrator,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_orchestrators(&self, project_id: i64) -> Result<Vec<Orchestrator>, CoreError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, project_id, number, slug, agent, worktree_path, branch, created_at
             FROM orchestrator WHERE project_id = ?1 ORDER BY number ASC",
        )?;
        let rows = stmt.query_map([project_id], map_orchestrator)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn max_orchestrator_number(&self, project_id: i64) -> Result<i64, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT COALESCE(MAX(number), 0) FROM orchestrator WHERE project_id = ?1",
            [project_id],
            |row| row.get(0),
        )
        .map_err(Into::into)
    }

    pub fn delete_orchestrator(&self, id: i64) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute("DELETE FROM orchestrator WHERE id = ?1", [id])?;
        Ok(changed > 0)
    }
}

fn map_orchestrator(row: &Row<'_>) -> rusqlite::Result<Orchestrator> {
    Ok(Orchestrator {
        id: row.get(0)?,
        project_id: row.get(1)?,
        number: row.get(2)?,
        slug: row.get(3)?,
        agent: row.get(4)?,
        worktree_path: row.get(5)?,
        branch: row.get(6)?,
        created_at: row.get(7)?,
    })
}
