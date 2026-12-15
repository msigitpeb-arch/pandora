pub mod compare;
pub mod diff;
pub mod mutate;
pub mod remote;
pub mod status;

#[cfg(test)]
#[path = "git_ops_tests.rs"]
mod tests;
