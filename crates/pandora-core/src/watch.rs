use std::collections::BTreeMap;
use std::time::Duration;

use pandora_proto::Event;
use serde_json::json;
use tokio::sync::{broadcast, watch};
use tokio::time::MissedTickBehavior;

use crate::env;
use crate::events::topics;
use crate::server::Exit;
use crate::CoreError;

const DEFAULT_POLL_SECS: u64 = 30;

pub fn poll_interval() -> Duration {
    let secs = std::env::var("PANDORA_ENV_POLL_SECS")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(DEFAULT_POLL_SECS);
    Duration::from_secs(secs)
}

pub async fn run(
    initial_env: BTreeMap<String, String>,
    events: broadcast::Sender<Event>,
    shutdown_rx: watch::Receiver<Option<Exit>>,
) {
    run_with_provider(
        initial_env,
        poll_interval(),
        events,
        shutdown_rx,
        env::fresh_env,
    )
    .await;
}

pub async fn run_with_provider<F>(
    initial_env: BTreeMap<String, String>,
    interval: Duration,
    events: broadcast::Sender<Event>,
    mut shutdown_rx: watch::Receiver<Option<Exit>>,
    mut provider: F,
) where
    F: FnMut() -> Result<BTreeMap<String, String>, CoreError>,
{
    let mut current_env = initial_env;
    let mut current_fp = env::fingerprint(&current_env);
    let mut ticker = tokio::time::interval(interval);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Delay);
    ticker.tick().await;

    loop {
        tokio::select! {
            changed = shutdown_rx.changed() => {
                if changed.is_err() || shutdown_rx.borrow().is_some() {
                    break;
                }
            }
            _ = ticker.tick() => {
                poll_once(&mut current_env, &mut current_fp, &events, &mut provider);
            }
        }
    }
}

fn poll_once<F>(
    current_env: &mut BTreeMap<String, String>,
    current_fp: &mut u64,
    events: &broadcast::Sender<Event>,
    provider: &mut F,
) where
    F: FnMut() -> Result<BTreeMap<String, String>, CoreError>,
{
    match provider() {
        Ok(next_env) => {
            let next_fp = env::fingerprint(&next_env);
            if next_fp != *current_fp {
                let keys = env::changed_keys(current_env, &next_env);
                if !keys.is_empty() {
                    tracing::info!(changed_count = keys.len(), "system environment changed");
                    let _ = events.send(Event::new(topics::ENV_CHANGED, json!({ "keys": keys })));
                }
                *current_fp = next_fp;
                *current_env = next_env;
            }
        }
        Err(err) => {
            tracing::warn!(error = %err, "failed to poll system environment");
        }
    }
}
