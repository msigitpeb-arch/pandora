pub mod guard;
pub mod read;
pub mod search;
pub mod watch;
pub mod write;

#[cfg(test)]
#[path = "fs_ops_tests.rs"]
mod tests;
