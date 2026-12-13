CREATE TABLE notification (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    orchestrator_id INTEGER,
    pane_id INTEGER,
    task_id INTEGER,
    title TEXT NOT NULL,
    action TEXT,
    read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE INDEX idx_notification_read_id ON notification(read, id DESC);
CREATE INDEX idx_notification_pane_unread ON notification(pane_id, kind, read);
