use std::collections::{BTreeSet, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use pandora_proto::Event;
use serde_json::json;
use tokio::sync::{broadcast, mpsc};
use tokio::task::JoinHandle;
use tokio::time::Instant;

use super::guard::{canonical_path, guard_dir, to_slash};
use crate::events::topics;
use crate::store::Store;
use crate::CoreError;

const DEBOUNCE_DURATION: Duration = Duration::from_millis(150);

struct WatchEntry {
    refs: usize,
    _watcher: RecommendedWatcher,
    task: JoinHandle<()>,
}

pub struct FsWatchManager {
    events: broadcast::Sender<Event>,
    watchers: Mutex<HashMap<PathBuf, WatchEntry>>,
}

impl FsWatchManager {
    pub fn new(events: broadcast::Sender<Event>) -> Self {
        Self {
            events,
            watchers: Mutex::new(HashMap::new()),
        }
    }

    pub fn watch(&self, store: &Store, root_path: &Path) -> Result<(), CoreError> {
        let root = guard_dir(store, root_path)?.resolved;
        let mut map = self
            .watchers
            .lock()
            .map_err(|_| CoreError::Store("watcher lock poisoned".into()))?;
        if let Some(entry) = map.get_mut(&root) {
            if !entry.task.is_finished() {
                entry.refs += 1;
                return Ok(());
            }
            map.remove(&root);
        }
        let entry = spawn_watch_entry(&root, self.events.clone())?;
        map.insert(root, entry);
        Ok(())
    }

    pub fn unwatch(&self, store: &Store, root_path: &Path) -> Result<(), CoreError> {
        let guarded = guard_dir(store, root_path);
        let mut map = self
            .watchers
            .lock()
            .map_err(|_| CoreError::Store("watcher lock poisoned".into()))?;
        match guarded {
            Ok(g) => decrement_or_remove(&mut map, &g.resolved),
            Err(err) => {
                let Some(key) = find_watched_key(&map, root_path) else {
                    return Err(err);
                };
                decrement_or_remove(&mut map, &key);
            }
        }
        Ok(())
    }

    pub fn remove_path(&self, root_path: &Path) {
        let Ok(mut map) = self.watchers.lock() else {
            return;
        };
        if let Some(key) = find_watched_key(&map, root_path) {
            if let Some(removed) = map.remove(&key) {
                removed.task.abort();
            }
        }
    }

    pub fn stop_all(&self) {
        if let Ok(mut map) = self.watchers.lock() {
            for (_, entry) in map.drain() {
                entry.task.abort();
            }
        }
    }

    pub fn ref_count(&self, root: &Path) -> usize {
        let Ok(canon) = canonical_path(root) else {
            return 0;
        };
        self.watchers
            .lock()
            .ok()
            .and_then(|m| m.get(&canon).map(|e| e.refs))
            .unwrap_or(0)
    }
}

fn spawn_watch_entry(
    root: &Path,
    events: broadcast::Sender<Event>,
) -> Result<WatchEntry, CoreError> {
    let (tx, rx) = mpsc::unbounded_channel();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            if !matches!(ev.kind, EventKind::Access(_)) && !ev.paths.is_empty() {
                let _ = tx.send(ev.paths);
            }
        }
    })
    .map_err(|e| CoreError::Io(std::io::Error::other(e)))?;
    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|e| CoreError::Io(std::io::Error::other(e)))?;
    let task = tokio::spawn(debounce_loop(root.to_path_buf(), rx, events));
    Ok(WatchEntry {
        refs: 1,
        _watcher: watcher,
        task,
    })
}

async fn debounce_loop(
    root: PathBuf,
    mut rx: mpsc::UnboundedReceiver<Vec<PathBuf>>,
    events: broadcast::Sender<Event>,
) {
    let root_str = root.to_string_lossy().into_owned();
    while let Some(first) = rx.recv().await {
        let mut pending = BTreeSet::new();
        collect_filtered(&root, &first, &mut pending);
        let closed = drain_debounced(&root, &mut rx, &mut pending).await;
        if !pending.is_empty() {
            let paths: Vec<String> = pending.into_iter().collect();
            let _ = events.send(Event::new(
                topics::FS_CHANGED,
                json!({
                    "rootPath": root_str,
                    "paths": paths,
                }),
            ));
        }
        if closed {
            break;
        }
    }
}

async fn drain_debounced(
    root: &Path,
    rx: &mut mpsc::UnboundedReceiver<Vec<PathBuf>>,
    pending: &mut BTreeSet<String>,
) -> bool {
    let deadline = Instant::now() + DEBOUNCE_DURATION;
    loop {
        tokio::select! {
            _ = tokio::time::sleep_until(deadline) => return false,
            msg = rx.recv() => match msg {
                Some(paths) => collect_filtered(root, &paths, pending),
                None => return true,
            }
        }
    }
}

fn collect_filtered(root: &Path, paths: &[PathBuf], out: &mut BTreeSet<String>) {
    for path in paths {
        if let Some(rel) = filter_watched_path(root, path) {
            out.insert(rel);
        }
    }
}

pub(crate) fn filter_watched_path(root: &Path, raw: &Path) -> Option<String> {
    let rel = relative_watched_path(root, raw)?;
    if rel.is_empty() {
        return None;
    }
    if rel.eq_ignore_ascii_case(".git") {
        return None;
    }
    if let Some(rest) = strip_git_prefix(&rel) {
        if rest.eq_ignore_ascii_case("HEAD") || rest.eq_ignore_ascii_case("index") {
            return Some(rel);
        }
        return None;
    }
    Some(rel)
}

fn strip_git_prefix(rel: &str) -> Option<&str> {
    if rel.len() >= 5 && rel.as_bytes()[..5].eq_ignore_ascii_case(b".git/") {
        Some(&rel[5..])
    } else {
        None
    }
}

fn relative_watched_path(root: &Path, raw: &Path) -> Option<String> {
    let cleaned = strip_verbatim(raw);
    if let Ok(rel) = cleaned.strip_prefix(root) {
        return Some(to_slash(rel));
    }
    let root_parts = normal_components(root);
    let raw_parts = normal_components(&cleaned);
    if raw_parts.len() < root_parts.len()
        || !components_equal(&root_parts, &raw_parts[..root_parts.len()])
    {
        return None;
    }
    Some(raw_parts[root_parts.len()..].join("/"))
}

fn decrement_or_remove(map: &mut HashMap<PathBuf, WatchEntry>, key: &Path) {
    if let Some(entry) = map.get_mut(key) {
        entry.refs = entry.refs.saturating_sub(1);
        if entry.refs == 0 {
            if let Some(removed) = map.remove(key) {
                removed.task.abort();
            }
        }
    }
}

fn find_watched_key(map: &HashMap<PathBuf, WatchEntry>, raw: &Path) -> Option<PathBuf> {
    if let Ok(canon) = canonical_path(raw) {
        if map.contains_key(&canon) {
            return Some(canon);
        }
    }
    if !raw.is_absolute() {
        return None;
    }
    let raw_parts = normal_components(&lexical_normalize(raw));
    map.keys()
        .find(|key| {
            let key_parts = normal_components(key);
            key_parts.len() == raw_parts.len() && components_equal(&key_parts, &raw_parts)
        })
        .cloned()
}

fn lexical_normalize(path: &Path) -> PathBuf {
    let cleaned = strip_verbatim(path);
    let mut out = PathBuf::new();
    for comp in cleaned.components() {
        match comp {
            Component::Prefix(p) => out.push(p.as_os_str()),
            Component::RootDir => out.push(comp.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            Component::Normal(s) => out.push(s),
        }
    }
    out
}

fn components_equal(a: &[String], b: &[String]) -> bool {
    #[cfg(windows)]
    {
        a.iter()
            .zip(b.iter())
            .all(|(x, y)| x.eq_ignore_ascii_case(y))
    }
    #[cfg(not(windows))]
    {
        a.iter().zip(b.iter()).all(|(x, y)| x == y)
    }
}

fn normal_components(path: &Path) -> Vec<String> {
    path.components()
        .filter_map(|c| match c {
            Component::Prefix(p) => Some(p.as_os_str().to_string_lossy().into_owned()),
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect()
}

fn strip_verbatim(path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(s) = path.to_str() {
            if let Some(stripped) = s.strip_prefix(r"\\?\") {
                if stripped.as_bytes().get(1) == Some(&b':') {
                    return PathBuf::from(stripped);
                }
            }
        }
    }
    path.to_path_buf()
}
