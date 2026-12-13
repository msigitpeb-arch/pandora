mod common;

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::{Duration, SystemTime};

use common::{rpc_params, shell_cmd, shutdown_and_wait, start_core};
use pandora_core::chat::claude::{cwd_slug, find_transcript, parse_line, transcript_dir};
use pandora_core::chat::{
    poll_transcript, ChatKind, ChatMessage, ChatService, TailState, TranscriptTail,
};
use pandora_core::pty::{PtyManager, SpawnSpec};
use pandora_core::status::StatusTracker;
use serde_json::json;
use tokio::sync::broadcast;

fn temp_dir(label: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "pandora-chat-test-{label}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn parses_claude_transcript_fixture_in_exact_order() {
    let raw = include_str!("fixtures/claude-transcript.jsonl");
    assert!(raw.lines().count() >= 10);
    let actual: Vec<ChatMessage> = raw.lines().flat_map(parse_line).collect();
    let expected = vec![
        ChatMessage {
            id: "u1#0".into(),
            ts: Some("2026-01-01T00:00:01Z".into()),
            kind: ChatKind::User {
                text: "Check Cargo.toml".into(),
            },
        },
        ChatMessage {
            id: "a1#0".into(),
            ts: Some("2026-01-01T00:00:02Z".into()),
            kind: ChatKind::Agent {
                text: "Let me check.".into(),
            },
        },
        ChatMessage {
            id: "a1#2".into(),
            ts: Some("2026-01-01T00:00:02Z".into()),
            kind: ChatKind::ToolCall {
                tool_id: "t1".into(),
                name: "Bash".into(),
                summary: "cat Cargo.toml".into(),
            },
        },
        ChatMessage {
            id: "u2#0".into(),
            ts: Some("2026-01-01T00:00:03Z".into()),
            kind: ChatKind::ToolResult {
                tool_id: "t1".into(),
                text: "[package]\nname = \"demo\"".into(),
                is_error: false,
            },
        },
        ChatMessage {
            id: "a2#0".into(),
            ts: Some("2026-01-01T00:00:04Z".into()),
            kind: ChatKind::ToolCall {
                tool_id: "t2".into(),
                name: "Edit".into(),
                summary: "src/main.rs".into(),
            },
        },
        ChatMessage {
            id: "u3#0".into(),
            ts: Some("2026-01-01T00:00:05Z".into()),
            kind: ChatKind::Permission {
                tool_id: "t2".into(),
                denied: true,
            },
        },
        ChatMessage {
            id: "a3#0".into(),
            ts: Some("2026-01-01T00:00:07Z".into()),
            kind: ChatKind::Agent {
                text: "Understood, stopping here.".into(),
            },
        },
    ];
    assert_eq!(actual, expected);
}

#[test]
fn slug_handles_windows_and_unix_paths() {
    assert_eq!(
        cwd_slug(Path::new(r"D:\WorkStation\Personal Project\Orca x Herdr")),
        "D--WorkStation-Personal-Project-Orca-x-Herdr"
    );
    assert_eq!(cwd_slug(Path::new("/home/u/my repo")), "-home-u-my-repo");
}

#[test]
fn tail_waits_for_complete_line() {
    let dir = temp_dir("tail-line");
    let path = dir.join("sess.jsonl");
    let line1 =
        r#"{"type":"user","uuid":"u1","message":{"role":"user","content":"hello longer message"}}"#;
    fs::write(&path, &line1[..line1.len() / 2]).unwrap();
    let mut tail = TranscriptTail::new(path.clone());
    assert!(tail.poll().unwrap().is_empty());

    let mut file = OpenOptions::new().append(true).open(&path).unwrap();
    writeln!(file, "{}", &line1[line1.len() / 2..]).unwrap();
    drop(file);

    let msgs = tail.poll().unwrap();
    assert_eq!(msgs.len(), 1);
    assert_eq!(
        msgs[0].kind,
        ChatKind::User {
            text: "hello longer message".into()
        }
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn tail_resets_on_truncate() {
    let dir = temp_dir("tail-trunc");
    let path = dir.join("sess.jsonl");
    let line1 =
        r#"{"type":"user","uuid":"u1","message":{"role":"user","content":"hello longer message"}}"#;
    let line2 = r#"{"type":"assistant","uuid":"a1","message":{"role":"assistant","content":"hi"}}"#;

    fs::write(&path, format!("{line1}\n")).unwrap();
    let mut tail = TranscriptTail::new(path.clone());
    assert_eq!(tail.poll().unwrap().len(), 1);

    fs::write(&path, format!("{line2}\n")).unwrap();
    let msgs = tail.poll().unwrap();
    assert_eq!(msgs.len(), 1);
    assert_eq!(msgs[0].kind, ChatKind::Agent { text: "hi".into() });
    let _ = fs::remove_dir_all(&dir);
}

fn write_user_line(path: &Path, uuid: &str, text: &str) {
    let line = format!(
        r#"{{"type":"user","uuid":"{uuid}","message":{{"role":"user","content":"{text}"}}}}"#
    );
    fs::write(path, format!("{line}\n")).unwrap();
}

#[test]
fn poll_transcript_uses_session_id_over_newer_file() {
    let home = temp_dir("poll-sid");
    let cwd = home.join("repo");
    let tdir = transcript_dir(&home, &cwd);
    fs::create_dir_all(&tdir).unwrap();
    let started_after = SystemTime::now() - Duration::from_secs(1);

    write_user_line(&tdir.join("older.jsonl"), "u1", "from-older");
    std::thread::sleep(Duration::from_millis(50));
    write_user_line(&tdir.join("newer.jsonl"), "u2", "from-newer");

    let mut state = TailState::default();
    let msgs = poll_transcript(&home, &cwd, started_after, &mut state, || {
        Some("older".into())
    });
    assert_eq!(msgs.len(), 1);
    assert_eq!(
        msgs[0].kind,
        ChatKind::User {
            text: "from-older".into()
        }
    );
    let _ = fs::remove_dir_all(&home);
}

#[test]
fn poll_transcript_switches_file_when_session_id_changes() {
    let home = temp_dir("poll-switch");
    let cwd = home.join("repo");
    let tdir = transcript_dir(&home, &cwd);
    fs::create_dir_all(&tdir).unwrap();
    let started_after = SystemTime::now() - Duration::from_secs(1);

    write_user_line(&tdir.join("sess-a.jsonl"), "u1", "msg-a");
    write_user_line(&tdir.join("sess-b.jsonl"), "u2", "msg-b");

    let mut state = TailState::default();
    let mut sid = Some("sess-a".to_owned());
    let first = poll_transcript(&home, &cwd, started_after, &mut state, || sid.clone());
    assert_eq!(
        first[0].kind,
        ChatKind::User {
            text: "msg-a".into()
        }
    );

    sid = Some("sess-b".to_owned());
    let second = poll_transcript(&home, &cwd, started_after, &mut state, || sid.clone());
    assert_eq!(
        second[0].kind,
        ChatKind::User {
            text: "msg-b".into()
        }
    );
    let _ = fs::remove_dir_all(&home);
}

#[test]
fn find_transcript_respects_session_id_and_started_after() {
    let home = temp_dir("find");
    let cwd = Path::new("/home/u/my repo");
    let tdir = transcript_dir(&home, cwd);
    fs::create_dir_all(&tdir).unwrap();

    let old_file = tdir.join("old.jsonl");
    fs::write(&old_file, "{}\n").unwrap();
    let creds = home.join(".claude").join(".credentials.json");
    fs::write(&creds, "{}").unwrap();

    std::thread::sleep(Duration::from_millis(50));
    let started_after = SystemTime::now();
    std::thread::sleep(Duration::from_millis(50));

    let newer_a = tdir.join("sess-a.jsonl");
    fs::write(&newer_a, "{}\n").unwrap();
    std::thread::sleep(Duration::from_millis(50));
    let newer_b = tdir.join("sess-b.jsonl");
    fs::write(&newer_b, "{}\n").unwrap();

    assert_eq!(
        find_transcript(&home, cwd, Some("sess-a"), started_after),
        Some(newer_a)
    );
    assert_eq!(
        find_transcript(&home, cwd, None, started_after),
        Some(newer_b)
    );
    assert_eq!(
        find_transcript(&home, cwd, Some("../.credentials"), started_after),
        None
    );

    let future = SystemTime::now() + Duration::from_secs(60);
    assert_eq!(find_transcript(&home, cwd, None, future), None);

    let _ = fs::remove_dir_all(&home);
}

#[tokio::test]
async fn chat_service_polls_and_emits_chat_appended() {
    let home = temp_dir("service");
    let cwd = home.join("repo");
    fs::create_dir_all(&cwd).unwrap();
    let tdir = transcript_dir(&home, &cwd);
    fs::create_dir_all(&tdir).unwrap();

    let (events_tx, mut events_rx) = broadcast::channel(32);
    let pty = PtyManager::new(events_tx.clone());
    let status = StatusTracker::new(pty.clone(), events_tx.clone());
    let chat = ChatService::new(pty.clone(), status.clone(), events_tx);

    let command = shell_cmd().to_owned();
    let pane_id = pty
        .spawn(SpawnSpec {
            command,
            args: Vec::new(),
            cwd: cwd.clone(),
            cols: 80,
            rows: 24,
            env_overrides: Default::default(),
        })
        .unwrap();

    let started_after = SystemTime::now() - Duration::from_secs(1);
    status.report_hook(
        pane_id,
        "claude",
        pandora_core::status::AgentState::Working,
        Some("sess-1".into()),
    );
    let transcript = tdir.join("sess-1.jsonl");
    fs::write(
        &transcript,
        "{\"type\":\"user\",\"uuid\":\"u1\",\"message\":{\"role\":\"user\",\"content\":\"ping\"}}\n",
    )
    .unwrap();
    chat.track_pane_with_home(pane_id, home.clone(), cwd, started_after);

    let mut got_appended = false;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
    while tokio::time::Instant::now() < deadline {
        if let Ok(Ok(ev)) = tokio::time::timeout(Duration::from_millis(200), events_rx.recv()).await
        {
            if ev.topic == "chat_appended" && ev.data["pane_id"].as_u64() == Some(pane_id) {
                assert_eq!(ev.data["messages"][0]["kind"].as_str(), Some("user"));
                assert_eq!(ev.data["messages"][0]["text"].as_str(), Some("ping"));
                got_appended = true;
                break;
            }
        }
    }
    assert!(got_appended, "expected chat_appended event");
    let history = chat.history(pane_id).unwrap();
    assert_eq!(history.len(), 1);

    let _ = fs::remove_dir_all(&home);
}

#[tokio::test]
async fn chat_history_ipc_returns_terminal_mode_for_non_claude_pane() {
    let (env, mut core, mut conn) = start_core("chat-history-terminal").await;
    let spawned = rpc_params(
        &mut conn,
        1,
        "pane.spawn",
        json!({
            "command": shell_cmd(),
            "args": [],
            "cwd": env.home,
        }),
    )
    .await;
    let pane_id = spawned.result.unwrap()["id"].as_u64().unwrap();

    let resp = rpc_params(&mut conn, 2, "chat.history", json!({ "pane_id": pane_id })).await;
    let result = resp.result.unwrap();
    assert_eq!(result["mode"].as_str(), Some("terminal"));
    assert_eq!(result["messages"].as_array().map(|a| a.len()), Some(0));

    shutdown_and_wait(conn, 3, &mut core).await;
}
