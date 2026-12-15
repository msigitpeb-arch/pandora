pub const ENV_CHANGED: &str = "env_changed";
pub const PANE_OUTPUT: &str = "pane_output";
pub const PANE_EXITED: &str = "pane_exited";
pub const STATUS_CHANGED: &str = "status_changed";
pub const CHAT_APPENDED: &str = "chat_appended";
pub const TASK_CHANGED: &str = "task_changed";
pub const INBOX_MESSAGE: &str = "inbox_message";
pub const HANDOFF_STARTED: &str = "handoff_started";
pub const HANDOFF_DONE: &str = "handoff_done";
pub const HANDOFF_FAILED: &str = "handoff_failed";
pub const CORE_STARTED: &str = "core_started";
pub const NOTIFICATION: &str = "notification";
pub const SESSION_ITEM: &str = "session_item";
pub const SESSION_STATE: &str = "session_state";
pub const ORCH_CHANGED: &str = "orch_changed";
pub const ORCH_REMOVED: &str = "orch_removed";
pub const PROJECT_CHANGED: &str = "project_changed";
pub const FS_CHANGED: &str = "fs_changed";
pub const GIT_CHANGED: &str = "git_changed";

pub const ALL_TOPICS: &[&str] = &[
    ENV_CHANGED,
    PANE_OUTPUT,
    PANE_EXITED,
    STATUS_CHANGED,
    CHAT_APPENDED,
    TASK_CHANGED,
    INBOX_MESSAGE,
    HANDOFF_STARTED,
    HANDOFF_DONE,
    HANDOFF_FAILED,
    CORE_STARTED,
    NOTIFICATION,
    SESSION_ITEM,
    SESSION_STATE,
    ORCH_CHANGED,
    ORCH_REMOVED,
    PROJECT_CHANGED,
    FS_CHANGED,
    GIT_CHANGED,
];

pub fn is_known_topic(topic: &str) -> bool {
    ALL_TOPICS.contains(&topic)
}
