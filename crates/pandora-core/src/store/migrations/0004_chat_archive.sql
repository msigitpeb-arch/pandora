CREATE TABLE chat_archive (
    id INTEGER PRIMARY KEY,
    orchestrator_id INTEGER NOT NULL REFERENCES orchestrator(id) ON DELETE CASCADE,
    agent TEXT NOT NULL,
    mode TEXT NOT NULL,
    messages TEXT NOT NULL,
    ended_at INTEGER NOT NULL
);
