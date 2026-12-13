use std::str::FromStr;

use serde::{Deserialize, Serialize};

use crate::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskState {
    Ready,
    OnGoing,
    Review,
    Done,
    NeedsYou,
    Failed,
}

impl TaskState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ready => "ready",
            Self::OnGoing => "on_going",
            Self::Review => "review",
            Self::Done => "done",
            Self::NeedsYou => "needs_you",
            Self::Failed => "failed",
        }
    }
}

impl FromStr for TaskState {
    type Err = CoreError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "ready" => Ok(Self::Ready),
            "on_going" => Ok(Self::OnGoing),
            "review" => Ok(Self::Review),
            "done" => Ok(Self::Done),
            "needs_you" => Ok(Self::NeedsYou),
            "failed" => Ok(Self::Failed),
            _ => Err(CoreError::Invalid(format!("unknown task status: {s}"))),
        }
    }
}

pub fn can_transition(from: TaskState, to: TaskState) -> bool {
    matches!(
        (from, to),
        (TaskState::Ready, TaskState::OnGoing)
            | (TaskState::OnGoing, TaskState::Review)
            | (TaskState::OnGoing, TaskState::NeedsYou)
            | (TaskState::NeedsYou, TaskState::OnGoing)
            | (TaskState::Review, TaskState::Done)
            | (TaskState::Review, TaskState::OnGoing)
            | (TaskState::OnGoing, TaskState::Failed)
            | (TaskState::NeedsYou, TaskState::Failed)
            | (TaskState::Failed, TaskState::Ready)
    )
}

pub fn validate_transition(from: TaskState, to: TaskState) -> Result<(), CoreError> {
    if can_transition(from, to) {
        Ok(())
    } else {
        Err(CoreError::Invalid(format!(
            "invalid task transition: {} -> {}",
            from.as_str(),
            to.as_str()
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_transitions_succeed() {
        let valid = [
            (TaskState::Ready, TaskState::OnGoing),
            (TaskState::OnGoing, TaskState::Review),
            (TaskState::OnGoing, TaskState::NeedsYou),
            (TaskState::NeedsYou, TaskState::OnGoing),
            (TaskState::Review, TaskState::Done),
            (TaskState::Review, TaskState::OnGoing),
            (TaskState::OnGoing, TaskState::Failed),
            (TaskState::NeedsYou, TaskState::Failed),
            (TaskState::Failed, TaskState::Ready),
        ];
        for (from, to) in valid {
            assert!(
                can_transition(from, to),
                "{from:?} -> {to:?} should be valid"
            );
        }
    }

    #[test]
    fn invalid_transitions_rejected() {
        let invalid = [
            (TaskState::Done, TaskState::Review),
            (TaskState::Done, TaskState::Ready),
            (TaskState::Ready, TaskState::Done),
            (TaskState::Ready, TaskState::Review),
            (TaskState::Review, TaskState::NeedsYou),
            (TaskState::Failed, TaskState::OnGoing),
            (TaskState::Ready, TaskState::Ready),
            (TaskState::OnGoing, TaskState::OnGoing),
        ];
        for (from, to) in invalid {
            assert!(!can_transition(from, to), "{from:?} -> {to:?} should fail");
            assert!(validate_transition(from, to).is_err());
        }
    }
}
