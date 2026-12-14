ALTER TABLE orchestrator ADD COLUMN open_in TEXT NOT NULL DEFAULT 'terminal';
ALTER TABLE orchestrator ADD COLUMN agent_session_id TEXT;

CREATE TABLE chat_item (
    id INTEGER PRIMARY KEY,
    orchestrator_id INTEGER NOT NULL REFERENCES orchestrator(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    kind TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(orchestrator_id, item_id)
);

CREATE INDEX idx_chat_item_orch_seq ON chat_item(orchestrator_id, seq);
