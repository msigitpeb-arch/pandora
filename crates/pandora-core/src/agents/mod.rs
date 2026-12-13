pub mod detect;
pub mod launch;
pub mod registry;
pub mod spec;

pub use detect::{detect, Detection};
pub use launch::{build_args, LaunchOptions, Resume};
pub use registry::Registry;
pub use spec::{
    parse, parse_for_id, AgentSpec, BypassSpec, ChatMode, EffortSpec, ModelSpec, ResumeSpec,
    SkillsSpec, StatusSpec,
};
