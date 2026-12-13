use std::path::Path;

use pandora_core::agents::{parse, Registry};
use pandora_core::status::{classify, AgentState, StatusRules};

fn parse_state_prefix(filename: &str) -> AgentState {
    let stem = filename.strip_suffix(".txt").unwrap_or(filename);
    let prefix = stem.split('-').next().unwrap_or("");
    match prefix {
        "working" => AgentState::Working,
        "blocked" => AgentState::Blocked,
        "idle" => AgentState::Idle,
        other => panic!("unexpected fixture state prefix '{other}' in {filename}"),
    }
}

fn split_screen_lines(content: &str) -> Vec<String> {
    content
        .lines()
        .map(|l| l.trim_end_matches(' ').to_owned())
        .collect()
}

fn check_fixture_cases(rules: &StatusRules, cases: &[(&str, &str)]) {
    for (filename, content) in cases {
        let expected = parse_state_prefix(filename);
        let lines = split_screen_lines(content);
        assert_eq!(
            classify(rules, &lines),
            Some(expected),
            "fixture {filename} mismatch"
        );
    }
}

#[test]
fn status_fixtures_directory() {
    let fixtures_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../agents/fixtures");
    if !fixtures_dir.is_dir() {
        return;
    }

    let registry = Registry::builtin().expect("builtin registry should load");
    let mut agent_dirs = std::fs::read_dir(&fixtures_dir)
        .expect("read fixtures dir")
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect::<Vec<_>>();
    agent_dirs.sort();

    let mut checked = 0usize;
    for agent_dir in agent_dirs {
        let agent_id = agent_dir
            .file_name()
            .and_then(|s| s.to_str())
            .expect("valid agent dir name");
        let rules = registry
            .status_rules(agent_id)
            .unwrap_or_else(|| panic!("unknown agent fixture dir: {agent_id}"));

        let mut files = std::fs::read_dir(&agent_dir)
            .expect("read agent fixture dir")
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("txt"))
            .collect::<Vec<_>>();
        files.sort();

        for file in files {
            let name = file
                .file_name()
                .and_then(|s| s.to_str())
                .expect("valid fixture filename");
            let content = std::fs::read_to_string(&file).expect("read fixture file");
            check_fixture_cases(rules, &[(name, &content)]);
            checked += 1;
        }
    }
    assert!(
        checked >= 10,
        "expected at least 10 fixture files, got {checked}"
    );
}

#[test]
fn harness_inline_agent_and_fixtures() {
    let spec = parse(
        r#"
id = "mock-agent"
name = "Mock Agent"
binary = "mock-agent"
version_pattern = "1\\.0"

[status]
blocked = ["Allow tool\\? \\[y/n\\]"]
working = ["Running command\\.\\.\\."]
idle = ["^>\\s*$"]
"#,
    )
    .expect("inline spec should parse");
    let rules = StatusRules::compile(&spec.status).expect("rules should compile");

    let cases = [
        ("working-spinner.txt", "step 1\nRunning command...\n"),
        (
            "blocked-confirm.txt",
            "Running command...\nAllow tool? [y/n]\n>\n",
        ),
        ("idle-prompt.txt", "Done.\n>\n"),
    ];
    check_fixture_cases(&rules, &cases);
}
