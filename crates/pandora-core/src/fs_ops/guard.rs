use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

use crate::store::Store;
use crate::CoreError;

#[derive(Debug, Clone)]
pub struct GuardedPath {
    pub resolved: PathBuf,
    pub exact: PathBuf,
    pub root: PathBuf,
}

impl GuardedPath {
    pub fn is_root(&self) -> bool {
        self.resolved == self.root
    }

    pub fn relative_slash(&self) -> String {
        match self.resolved.strip_prefix(&self.root) {
            Ok(rel) => to_slash(rel),
            Err(_) => String::new(),
        }
    }
}

pub fn canonical_path(path: &Path) -> Result<PathBuf, CoreError> {
    let canon = std::fs::canonicalize(path)?;
    Ok(strip_windows_verbatim(canon))
}

#[cfg(windows)]
pub fn is_symlink_or_reparse(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
    meta.file_type().is_symlink() || (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0
}

#[cfg(not(windows))]
pub fn is_symlink_or_reparse(meta: &std::fs::Metadata) -> bool {
    meta.file_type().is_symlink()
}

pub fn allowed_roots(store: &Store) -> Result<Vec<PathBuf>, CoreError> {
    let mut roots = Vec::new();
    for proj in store.list_projects()? {
        if let Ok(canon) = canonical_path(Path::new(&proj.path)) {
            if canon.is_dir() {
                roots.push(canon);
            }
        }
    }
    for wt in store.list_all_orchestrator_worktrees()? {
        if let Ok(canon) = canonical_path(Path::new(&wt)) {
            if canon.is_dir() {
                roots.push(canon);
            }
        }
    }
    roots.sort();
    roots.dedup();
    Ok(roots)
}

pub fn guard_path(store: &Store, raw: &Path) -> Result<GuardedPath, CoreError> {
    if !raw.is_absolute() {
        return Err(outside_err());
    }
    let roots = allowed_roots(store)?;
    if roots.is_empty() {
        return Err(outside_err());
    }
    let (resolved, exact) = resolve_path(raw, &roots)?;
    let root = find_matching_root(&resolved, &roots).ok_or_else(outside_err)?;
    reject_git_component(&resolved, &root)?;
    Ok(GuardedPath {
        resolved,
        exact,
        root,
    })
}

pub fn guard_dir(store: &Store, raw: &Path) -> Result<GuardedPath, CoreError> {
    let guarded = guard_path(store, raw)?;
    if !guarded.resolved.is_dir() {
        return Err(CoreError::Invalid("path is not a directory".into()));
    }
    Ok(guarded)
}

pub fn guard_rel_in_root(
    store: &Store,
    root: &GuardedPath,
    rel: &str,
) -> Result<(GuardedPath, String), CoreError> {
    if rel.trim().is_empty() {
        return Err(CoreError::Invalid("path must not be empty".into()));
    }
    let candidate = Path::new(rel);
    let full = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else {
        root.resolved.join(candidate)
    };
    let guarded = guard_path(store, &full)?;
    if guarded.root != root.root && !guarded.resolved.starts_with(&root.resolved) {
        return Err(outside_err());
    }
    if !guarded.resolved.starts_with(&root.resolved) {
        return Err(outside_err());
    }
    let rel_out = guarded
        .resolved
        .strip_prefix(&root.resolved)
        .map(to_slash)
        .map_err(|_| outside_err())?;
    if rel_out.is_empty() {
        return Err(CoreError::Invalid("path must be inside worktree".into()));
    }
    Ok((guarded, rel_out))
}

pub fn to_slash(path: &Path) -> String {
    let parts: Vec<String> = path
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    parts.join("/")
}

fn resolve_path(raw: &Path, roots: &[PathBuf]) -> Result<(PathBuf, PathBuf), CoreError> {
    match std::fs::symlink_metadata(raw) {
        Ok(_) => {
            let resolved = canonical_path(raw).map_err(|_| outside_err())?;
            let exact = exact_preserving_leaf(raw, &resolved)?;
            Ok((resolved, exact))
        }
        Err(err) if err.kind() == ErrorKind::NotFound => resolve_nonexistent(raw, roots),
        Err(err) => Err(err.into()),
    }
}

fn resolve_nonexistent(raw: &Path, roots: &[PathBuf]) -> Result<(PathBuf, PathBuf), CoreError> {
    let comps: Vec<Component<'_>> = raw.components().collect();
    let (prefix_len, prefix_path) = find_existing_prefix(&comps).ok_or_else(outside_err)?;
    let mut cur = canonical_path(&prefix_path).map_err(|_| outside_err())?;
    for comp in &comps[prefix_len..] {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if !cur.pop() || find_matching_root(&cur, roots).is_none() {
                    return Err(outside_err());
                }
            }
            Component::Normal(seg) => {
                if is_git_os_str(seg) {
                    return Err(git_err());
                }
                cur.push(seg);
            }
            _ => return Err(outside_err()),
        }
    }
    Ok((cur.clone(), cur))
}

fn find_existing_prefix(comps: &[Component<'_>]) -> Option<(usize, PathBuf)> {
    for len in (1..=comps.len()).rev() {
        let candidate: PathBuf = comps[..len].iter().collect();
        if std::fs::symlink_metadata(&candidate).is_ok() {
            return Some((len, candidate));
        }
    }
    None
}

fn exact_preserving_leaf(raw: &Path, resolved: &Path) -> Result<PathBuf, CoreError> {
    let Some(name) = raw.file_name() else {
        return Ok(resolved.to_path_buf());
    };
    let Some(parent) = raw.parent() else {
        return Ok(resolved.to_path_buf());
    };
    let canon_parent = canonical_path(parent).map_err(|_| outside_err())?;
    Ok(canon_parent.join(name))
}

fn find_matching_root(path: &Path, roots: &[PathBuf]) -> Option<PathBuf> {
    roots
        .iter()
        .filter(|r| path.starts_with(r))
        .max_by_key(|r| r.as_os_str().len())
        .cloned()
}

fn reject_git_component(resolved: &Path, root: &Path) -> Result<(), CoreError> {
    let Ok(rel) = resolved.strip_prefix(root) else {
        return Err(outside_err());
    };
    for comp in rel.components() {
        if let Component::Normal(seg) = comp {
            if is_git_os_str(seg) {
                return Err(git_err());
            }
        }
    }
    Ok(())
}

fn is_git_os_str(seg: &std::ffi::OsStr) -> bool {
    let Some(s) = seg.to_str() else {
        return false;
    };
    #[cfg(windows)]
    {
        s.eq_ignore_ascii_case(".git")
    }
    #[cfg(not(windows))]
    {
        s == ".git"
    }
}

fn strip_windows_verbatim(canon: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(s) = canon.to_str() {
            if let Some(stripped) = s.strip_prefix(r"\\?\") {
                if stripped.as_bytes().get(1) == Some(&b':') {
                    return PathBuf::from(stripped);
                }
            }
        }
    }
    canon
}

fn outside_err() -> CoreError {
    CoreError::Invalid("path outside workspace".into())
}

fn git_err() -> CoreError {
    CoreError::Invalid("access to .git is not allowed".into())
}
