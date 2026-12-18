use rusqlite::{OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use super::{now_unix, Store};
use crate::CoreError;

pub const NO_AGENT: &str = "none";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Orchestrator {
    pub id: i64,
    pub project_id: i64,
    pub number: i64,
    pub slug: Option<String>,
    pub agent: String,
    pub worktree_path: Option<String>,
    pub branch: Option<String>,
    pub pane_id: Option<i64>,
    pub open_in: String,
    pub agent_session_id: Option<String>,
    pub title: Option<String>,
    pub created_at: i64,
    pub parent_id: Option<i64>,
    pub is_orchestrator: bool,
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
    fn into_record(self, id: i64, created_at: i64, parent_id: Option<i64>) -> Orchestrator {
        Orchestrator {
            id,
            project_id: self.project_id,
            number: self.number,
            slug: self.slug.map(str::to_owned),
            agent: self.agent.to_owned(),
            worktree_path: self.worktree_path.map(str::to_owned),
            branch: self.branch.map(str::to_owned),
            pane_id: None,
            open_in: "terminal".to_owned(),
            agent_session_id: None,
            title: None,
            created_at,
            parent_id,
            is_orchestrator: false,
        }
    }
}

impl Store {
    pub fn insert_orchestrator(
        &self,
        input: NewOrchestrator<'_>,
    ) -> Result<Orchestrator, CoreError> {
        self.insert_orchestrator_with_parent(input, None)
    }

    pub fn insert_orchestrator_with_parent(
        &self,
        input: NewOrchestrator<'_>,
        parent_id: Option<i64>,
    ) -> Result<Orchestrator, CoreError> {
        let created_at = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO orchestrator
             (project_id, number, slug, agent, worktree_path, branch, created_at, parent_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            (
                input.project_id,
                input.number,
                input.slug,
                input.agent,
                input.worktree_path,
                input.branch,
                created_at,
                parent_id,
            ),
        )?;
        Ok(input.into_record(conn.last_insert_rowid(), created_at, parent_id))
    }

    pub fn get_orchestrator(&self, id: i64) -> Result<Option<Orchestrator>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, project_id, number, slug, agent, worktree_path, branch, pane_id, open_in, agent_session_id, title, created_at, parent_id, is_orchestrator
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
            "SELECT id, project_id, number, slug, agent, worktree_path, branch, pane_id, open_in, agent_session_id, title, created_at, parent_id, is_orchestrator
             FROM orchestrator WHERE project_id = ?1 ORDER BY number ASC",
        )?;
        let rows = stmt.query_map([project_id], map_orchestrator)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn list_child_orchestrators(&self, parent_id: i64) -> Result<Vec<Orchestrator>, CoreError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, project_id, number, slug, agent, worktree_path, branch, pane_id, open_in, agent_session_id, title, created_at, parent_id, is_orchestrator
             FROM orchestrator WHERE parent_id = ?1 ORDER BY number ASC",
        )?;
        let rows = stmt.query_map([parent_id], map_orchestrator)?;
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

    pub fn set_orchestrator_pane(&self, id: i64, pane_id: Option<i64>) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE orchestrator SET pane_id = ?2 WHERE id = ?1",
            (id, pane_id),
        )?;
        Ok(changed > 0)
    }

    pub fn set_orchestrator_agent(&self, id: i64, agent: &str) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE orchestrator SET agent = ?2 WHERE id = ?1",
            (id, agent),
        )?;
        Ok(changed > 0)
    }

    pub fn set_orchestrator_open_in(&self, id: i64, open_in: &str) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE orchestrator SET open_in = ?2 WHERE id = ?1",
            (id, open_in),
        )?;
        Ok(changed > 0)
    }

    pub fn set_orchestrator_agent_session_id(
        &self,
        id: i64,
        session_id: Option<&str>,
    ) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE orchestrator SET agent_session_id = ?2 WHERE id = ?1",
            (id, session_id),
        )?;
        Ok(changed > 0)
    }

    pub fn set_orchestrator_title(&self, id: i64, title: &str) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE orchestrator SET title = ?2 WHERE id = ?1",
            (id, title),
        )?;
        Ok(changed > 0)
    }

    pub fn set_orchestrator_is_orchestrator(
        &self,
        id: i64,
        is_orchestrator: bool,
    ) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute(
            "UPDATE orchestrator SET is_orchestrator = ?2 WHERE id = ?1",
            (id, i64::from(is_orchestrator)),
        )?;
        Ok(changed > 0)
    }

    pub fn list_all_orchestrator_worktrees(&self) -> Result<Vec<String>, CoreError> {
        let conn = self.lock()?;
        let mut stmt =
            conn.prepare("SELECT worktree_path FROM orchestrator WHERE worktree_path IS NOT NULL")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn get_orchestrator_pane(&self, id: i64) -> Result<Option<i64>, CoreError> {
        let conn = self.lock()?;
        let pane_id: Option<Option<i64>> = conn
            .query_row(
                "SELECT pane_id FROM orchestrator WHERE id = ?1",
                [id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(pane_id.flatten())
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
        pane_id: row.get(7)?,
        open_in: row.get(8)?,
        agent_session_id: row.get(9)?,
        title: row.get(10)?,
        created_at: row.get(11)?,
        parent_id: row.get(12)?,
        is_orchestrator: row.get(13)?,
    })
}
