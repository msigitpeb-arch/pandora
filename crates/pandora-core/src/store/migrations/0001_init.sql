CREATE TABLE project (
    id INTEGER PRIMARY KEY,
    path TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE orchestrator (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    slug TEXT,
    agent TEXT NOT NULL,
    worktree_path TEXT,
    branch TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE(project_id, number)
);

CREATE TABLE task (
    id INTEGER PRIMARY KEY,
    orchestrator_id INTEGER NOT NULL REFERENCES orchestrator(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    spec TEXT NOT NULL DEFAULT '',
    agent TEXT,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE worker (
    id INTEGER PRIMARY KEY,
    orchestrator_id INTEGER NOT NULL REFERENCES orchestrator(id) ON DELETE CASCADE,
    task_id INTEGER REFERENCES task(id) ON DELETE SET NULL,
    agent TEXT NOT NULL,
    pane_id INTEGER,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE message (
    id INTEGER PRIMARY KEY,
    orchestrator_id INTEGER NOT NULL REFERENCES orchestrator(id) ON DELETE CASCADE,
    worker_id INTEGER REFERENCES worker(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    body TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE pane (
    id INTEGER PRIMARY KEY,
    command TEXT,
    args TEXT,
    cwd TEXT,
    cols INTEGER,
    rows INTEGER,
    status TEXT NOT NULL,
    exit_code INTEGER,
    created_at INTEGER NOT NULL
);

CREATE TABLE layout (
    name TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE setting (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
