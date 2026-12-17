use std::collections::BTreeMap;

use crate::session::adapter::ModelOption;

pub mod login_stamp;
pub mod probe_agy;
pub mod probe_claude;
pub mod probe_codex;
pub mod probe_opencode;
pub mod rpc;
pub mod run;
pub mod sync;

pub use sync::run;

pub const EFFORT_LEVELS: &[&str] = &["none", "minimal", "low", "medium", "high", "xhigh", "max"];

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ProbeResult {
    pub models: Vec<ModelOption>,
    pub model_efforts: BTreeMap<String, Vec<ModelOption>>,
    /// What the CLI says an update would unlock, e.g. "Update to 2.1.280+ to use Opus 5.5".
    pub update_hint: Option<String>,
}

pub fn effort_label(level: &str) -> String {
    match level {
        "xhigh" => "Extra high".to_owned(),
        "minimal" => "Minimal".to_owned(),
        other => capitalize_first(other),
    }
}

pub fn capitalize_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}
