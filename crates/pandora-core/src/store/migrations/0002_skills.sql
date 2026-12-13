CREATE TABLE skill_install (
    skill TEXT NOT NULL,
    agent TEXT NOT NULL,
    target TEXT NOT NULL,
    hash TEXT NOT NULL,
    installed_at INTEGER NOT NULL,
    PRIMARY KEY (skill, agent)
);
