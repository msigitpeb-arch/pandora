use rusqlite::Connection;

use crate::CoreError;

const MIGRATIONS: &[(i64, &str)] = &[
    (1, include_str!("migrations/0001_init.sql")),
    (2, include_str!("migrations/0002_skills.sql")),
    (3, include_str!("migrations/0003_orch.sql")),
    (4, include_str!("migrations/0004_chat_archive.sql")),
    (5, include_str!("migrations/0005_notification.sql")),
    (6, include_str!("migrations/0006_chat_session.sql")),
    (7, include_str!("migrations/0007_orch_title.sql")),
    (8, include_str!("migrations/0008_project_kind.sql")),
    (9, include_str!("migrations/0009_orch_parent.sql")),
    (10, include_str!("migrations/0010_worker_chat.sql")),
];

pub fn migration_count() -> i64 {
    MIGRATIONS.len() as i64
}

pub fn run(conn: &mut Connection) -> Result<(), CoreError> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    for &(version, sql) in MIGRATIONS {
        if version > current {
            let tx = conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", version)?;
            tx.commit()?;
        }
    }
    Ok(())
}
