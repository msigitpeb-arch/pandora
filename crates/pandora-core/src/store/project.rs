use rusqlite::{OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use super::{now_unix, Store};
use crate::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProjectKind {
    #[default]
    Git,
    Folder,
}

impl ProjectKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Git => "git",
            Self::Folder => "folder",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, CoreError> {
        Self::from_db(raw).ok_or_else(|| {
            CoreError::Invalid(format!(
                "invalid project kind '{raw}': expected 'git' or 'folder'"
            ))
        })
    }

    fn from_db(raw: &str) -> Option<Self> {
        match raw {
            "git" => Some(Self::Git),
            "folder" => Some(Self::Folder),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Project {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub created_at: i64,
    pub kind: ProjectKind,
}

impl Store {
    pub fn insert_project(&self, path: &str, name: &str) -> Result<Project, CoreError> {
        self.insert_project_with_kind(path, name, ProjectKind::Git)
    }

    pub fn insert_project_with_kind(
        &self,
        path: &str,
        name: &str,
        kind: ProjectKind,
    ) -> Result<Project, CoreError> {
        let created_at = now_unix();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO project (path, name, created_at, kind) VALUES (?1, ?2, ?3, ?4)",
            (path, name, created_at, kind.as_str()),
        )?;
        let id = conn.last_insert_rowid();
        Ok(Project {
            id,
            path: path.to_owned(),
            name: name.to_owned(),
            created_at,
            kind,
        })
    }

    pub fn get_project(&self, id: i64) -> Result<Option<Project>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, path, name, created_at, kind FROM project WHERE id = ?1",
            [id],
            map_project,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn get_project_by_path(&self, path: &str) -> Result<Option<Project>, CoreError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, path, name, created_at, kind FROM project WHERE path = ?1",
            [path],
            map_project,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_projects(&self) -> Result<Vec<Project>, CoreError> {
        let conn = self.lock()?;
        let mut stmt =
            conn.prepare("SELECT id, path, name, created_at, kind FROM project ORDER BY id ASC")?;
        let rows = stmt.query_map([], map_project)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn delete_project(&self, id: i64) -> Result<bool, CoreError> {
        let conn = self.lock()?;
        let changed = conn.execute("DELETE FROM project WHERE id = ?1", [id])?;
        Ok(changed > 0)
    }
}

fn map_project(row: &Row<'_>) -> rusqlite::Result<Project> {
    let kind_str: String = row.get(4)?;
    let kind = ProjectKind::from_db(&kind_str).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Text,
            format!("invalid project kind: {kind_str}").into(),
        )
    })?;
    Ok(Project {
        id: row.get(0)?,
        path: row.get(1)?,
        name: row.get(2)?,
        created_at: row.get(3)?,
        kind,
    })
}
