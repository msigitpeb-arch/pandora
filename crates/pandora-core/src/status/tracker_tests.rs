use super::*;

#[test]
fn single_observation_does_not_change_state() {
    let mut d = Debouncer::new();
    let t0 = Instant::now();
    assert_eq!(d.observe(AgentState::Working, t0), None);
    assert_eq!(d.current(), None);
}

#[test]
fn two_observations_at_least_300ms_apart_change_state() {
    let mut d = Debouncer::new();
    let t0 = Instant::now();
    assert_eq!(d.observe(AgentState::Working, t0), None);
    assert_eq!(
        d.observe(AgentState::Working, t0 + Duration::from_millis(299)),
        None
    );
    assert_eq!(
        d.observe(AgentState::Working, t0 + Duration::from_millis(300)),
        Some(AgentState::Working)
    );
    assert_eq!(d.current(), Some(AgentState::Working));
}

#[test]
fn flicker_a_b_a_does_not_trigger_b() {
    let mut d = Debouncer::new();
    let t0 = Instant::now();
    assert_eq!(d.observe(AgentState::Working, t0), None);
    assert_eq!(
        d.observe(AgentState::Working, t0 + Duration::from_millis(300)),
        Some(AgentState::Working)
    );

    let t1 = t0 + Duration::from_millis(500);
    assert_eq!(d.observe(AgentState::Blocked, t1), None);
    assert_eq!(
        d.observe(AgentState::Working, t1 + Duration::from_millis(100)),
        None
    );
    assert_eq!(
        d.observe(AgentState::Blocked, t1 + Duration::from_millis(400)),
        None
    );
    assert_eq!(d.current(), Some(AgentState::Working));
}

#[test]
fn done_transitions_immediately() {
    let mut d = Debouncer::new();
    let t0 = Instant::now();
    assert_eq!(d.observe(AgentState::Done, t0), Some(AgentState::Done));
    assert_eq!(d.current(), Some(AgentState::Done));
    assert_eq!(
        d.observe(AgentState::Done, t0 + Duration::from_millis(10)),
        None
    );
}
