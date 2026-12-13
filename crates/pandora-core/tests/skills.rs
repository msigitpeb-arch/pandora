use std::path::{Path, PathBuf};

use pandora_core::agents::Registry;
use pandora_core::skills::{
    hash::hash_dir, install, list, manifest, resolve_source_dir, uninstall, SkillState,
};
use pandora_core::store::Store;

struct TempSandbox {
    root: PathBuf,
    source: PathBuf,
    home: PathBuf,
    data: PathBuf,
}

impl TempSandbox {
    fn new(tag: &str) -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "pandora-skills-{tag}-{}-{nanos}",
            std::process::id()
        ));
        let source = root.join("source");
        let home = root.join("home");
        let data = root.join("data");
        std::fs::create_dir_all(&source).unwrap();
        std::fs::create_dir_all(&home).unwrap();
        std::fs::create_dir_all(&data).unwrap();
        Self {
            root,
            source,
            home,
            data,
        }
    }

    fn write_skill(&self, name: &str, body: &str) {
        let dir = self.source.join(name);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("SKILL.md"), body).unwrap();
    }
}

impl Drop for TempSandbox {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn state_for(skills: &[pandora_core::skills::SkillInfo], name: &str, agent: &str) -> SkillState {
    skills
        .iter()
        .find(|s| s.name == name)
        .unwrap()
        .agents
        .get(agent)
        .copied()
        .unwrap()
}

fn agents(ids: &[&str]) -> Vec<String> {
    ids.iter().map(|s| (*s).to_owned()).collect()
}

#[test]
fn install_update_and_uninstall_across_agents() {
    let sb = TempSandbox::new("lifecycle");
    sb.write_skill("demo", "# Demo v1\n");
    let reg = Registry::builtin().unwrap();
    let store = Store::open_in_memory().unwrap();

    let report = install(
        &sb.source,
        "demo",
        &agents(&["claude", "agy"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap();
    assert_eq!(report.installed, vec!["claude", "agy"]);
    assert!(report.conflicts.is_empty());

    let claude_target = sb.home.join(".claude/skills/demo");
    let agy_target = sb.home.join(".agents/skills/demo");
    assert!(claude_target.join("SKILL.md").is_file());
    assert!(agy_target.join("SKILL.md").is_file());

    let items = list(&sb.source, &reg, &sb.home, &store).unwrap();
    assert_eq!(state_for(&items, "demo", "claude"), SkillState::Installed);
    assert_eq!(state_for(&items, "demo", "agy"), SkillState::Installed);

    sb.write_skill("demo", "# Demo v2\n");
    let items = list(&sb.source, &reg, &sb.home, &store).unwrap();
    assert_eq!(state_for(&items, "demo", "claude"), SkillState::Outdated);

    let report = install(
        &sb.source,
        "demo",
        &agents(&["claude", "agy"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap();
    assert_eq!(report.installed, vec!["claude", "agy"]);
    assert_eq!(
        std::fs::read_to_string(claude_target.join("SKILL.md")).unwrap(),
        "# Demo v2\n"
    );

    let un = uninstall("demo", &agents(&["agy"]), false, &reg, &sb.home, &store).unwrap();
    assert_eq!(un.uninstalled, vec!["agy"]);
    assert!(!agy_target.exists());
    assert!(manifest::get(&store, "demo", "agy").unwrap().is_none());

    let items = list(&sb.source, &reg, &sb.home, &store).unwrap();
    assert_eq!(state_for(&items, "demo", "agy"), SkillState::NotInstalled);
}

#[test]
fn modified_target_conflicts_unless_forced() {
    let sb = TempSandbox::new("modified");
    sb.write_skill("demo", "# Demo v1\n");
    let reg = Registry::builtin().unwrap();
    let store = Store::open_in_memory().unwrap();

    install(
        &sb.source,
        "demo",
        &agents(&["claude", "agy"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap();

    let claude_md = sb.home.join(".claude/skills/demo/SKILL.md");
    std::fs::write(&claude_md, "# User edited\n").unwrap();
    sb.write_skill("demo", "# Demo v2\n");

    let items = list(&sb.source, &reg, &sb.home, &store).unwrap();
    assert_eq!(state_for(&items, "demo", "claude"), SkillState::Modified);
    assert_eq!(state_for(&items, "demo", "agy"), SkillState::Outdated);

    let report = install(
        &sb.source,
        "demo",
        &agents(&["claude", "agy"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap();
    assert_eq!(report.installed, vec!["agy"]);
    assert_eq!(report.conflicts.len(), 1);
    assert_eq!(report.conflicts[0].agent, "claude");
    assert_eq!(report.conflicts[0].state, SkillState::Modified);
    assert_eq!(
        std::fs::read_to_string(&claude_md).unwrap(),
        "# User edited\n"
    );
    assert_eq!(
        std::fs::read_to_string(sb.home.join(".agents/skills/demo/SKILL.md")).unwrap(),
        "# Demo v2\n"
    );

    let un = uninstall("demo", &agents(&["claude"]), false, &reg, &sb.home, &store).unwrap();
    assert_eq!(un.conflicts.len(), 1);
    assert_eq!(un.conflicts[0].state, SkillState::Modified);
    assert!(claude_md.exists());

    let un_force = uninstall("demo", &agents(&["claude"]), true, &reg, &sb.home, &store).unwrap();
    assert_eq!(un_force.uninstalled, vec!["claude"]);
    assert!(!sb.home.join(".claude/skills/demo").exists());
}

#[test]
fn foreign_folder_conflicts_without_force() {
    let sb = TempSandbox::new("foreign");
    sb.write_skill("demo", "# Demo\n");
    let reg = Registry::builtin().unwrap();
    let store = Store::open_in_memory().unwrap();

    let foreign_dir = sb.home.join(".claude/skills/demo");
    std::fs::create_dir_all(&foreign_dir).unwrap();
    std::fs::write(foreign_dir.join("SKILL.md"), "# Pre-existing\n").unwrap();

    let items = list(&sb.source, &reg, &sb.home, &store).unwrap();
    assert_eq!(state_for(&items, "demo", "claude"), SkillState::Foreign);

    let report = install(
        &sb.source,
        "demo",
        &agents(&["claude"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap();
    assert!(report.installed.is_empty());
    assert_eq!(report.conflicts.len(), 1);
    assert_eq!(report.conflicts[0].state, SkillState::Foreign);
    assert_eq!(
        std::fs::read_to_string(foreign_dir.join("SKILL.md")).unwrap(),
        "# Pre-existing\n"
    );

    let un = uninstall("demo", &agents(&["claude"]), false, &reg, &sb.home, &store).unwrap();
    assert_eq!(un.conflicts.len(), 1);
    assert_eq!(un.conflicts[0].state, SkillState::Foreign);
}

#[test]
fn rejects_traversal_name_and_agent_without_skills() {
    let sb = TempSandbox::new("invalid");
    sb.write_skill("demo", "# Demo\n");
    let store = Store::open_in_memory().unwrap();

    let agents_dir = sb.data.join("agents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    std::fs::write(
        agents_dir.join("noskill.toml"),
        "id = \"noskill\"\nname = \"NoSkill\"\nbinary = \"ns\"\nversion_pattern = \"ns\"\n",
    )
    .unwrap();
    let reg = Registry::load(&sb.data).unwrap();

    let err = install(
        &sb.source,
        "../x",
        &agents(&["claude"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap_err();
    assert!(err.to_string().contains("invalid skill name"));

    let err = install(
        &sb.source,
        "demo",
        &agents(&["noskill"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap_err();
    assert!(err.to_string().contains("does not support skills"));
}

#[test]
fn resolve_source_dir_and_hash_stability() {
    let sb = TempSandbox::new("source");
    let store = Store::open_in_memory().unwrap();
    assert_eq!(
        resolve_source_dir(&store, &sb.data).unwrap(),
        sb.data.join("skills")
    );

    store
        .set_setting(
            "skills.source_dir",
            &serde_json::json!(sb.source.to_string_lossy()),
        )
        .unwrap();
    assert_eq!(resolve_source_dir(&store, &sb.data).unwrap(), sb.source);

    sb.write_skill("demo", "# Demo\n");
    let h1 = hash_dir(&sb.source.join("demo")).unwrap();
    let h2 = hash_dir(Path::new(&sb.source.join("demo"))).unwrap();
    assert_eq!(h1, h2);
}

#[test]
fn install_skips_symlinks_in_source_dir() {
    let sb = TempSandbox::new("symlink");
    sb.write_skill("demo", "# Demo\n");
    let outside = sb.root.join("outside.txt");
    std::fs::write(&outside, "secret").unwrap();

    let link_path = sb.source.join("demo/link.txt");
    #[cfg(windows)]
    let link_res = std::os::windows::fs::symlink_file(&outside, &link_path);
    #[cfg(unix)]
    let link_res = std::os::unix::fs::symlink(&outside, &link_path);
    if link_res.is_err() {
        return;
    }

    let reg = Registry::builtin().unwrap();
    let store = Store::open_in_memory().unwrap();
    let report = install(
        &sb.source,
        "demo",
        &agents(&["claude"]),
        false,
        &reg,
        &sb.home,
        &store,
    )
    .unwrap();
    assert_eq!(report.installed, vec!["claude"]);

    let target_dir = sb.home.join(".claude/skills/demo");
    assert!(target_dir.join("SKILL.md").is_file());
    assert!(std::fs::symlink_metadata(target_dir.join("link.txt")).is_err());
}
