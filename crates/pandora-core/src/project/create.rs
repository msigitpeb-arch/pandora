use std::path::{Component, Path, PathBuf};

use super::git::git;
use super::service::ProjectService;
use crate::store::project::Project;
use crate::CoreError;

impl<'a> ProjectService<'a> {
    pub fn clone_project(
        &self,
        url: &str,
        parent_dir: &Path,
        name: Option<&str>,
    ) -> Result<Project, CoreError> {
        let clean_url = url.trim();
        if clean_url.is_empty() {
            return Err(CoreError::Invalid(
                "repository URL must not be empty".into(),
            ));
        }
        if clean_url.starts_with('-') {
            return Err(CoreError::Invalid(
                "repository URL must not start with '-'".into(),
            ));
        }
        let parent = validate_parent_dir(parent_dir)?;
        let custom_name = name.map(str::trim).filter(|n| !n.is_empty());
        let folder_name = match custom_name {
            Some(n) => validate_folder_name(n)?,
            None => derive_repo_name(clean_url)?,
        };
        let target = parent.join(&folder_name);
        if target.exists() {
            return Err(CoreError::Invalid("target directory already exists".into()));
        }
        let target_str = target
            .to_str()
            .ok_or_else(|| CoreError::Invalid("non-utf8 target path".into()))?;
        git(&parent, &["clone", "--", clean_url, target_str])?;
        self.add_project_with_name(&target, custom_name)
    }

    pub fn create_project(&self, parent_dir: &Path, name: &str) -> Result<Project, CoreError> {
        self.create_project_with_git_args(parent_dir, name, &[])
    }

    pub(crate) fn create_project_with_git_args(
        &self,
        parent_dir: &Path,
        name: &str,
        extra_git_args: &[&str],
    ) -> Result<Project, CoreError> {
        let parent = validate_parent_dir(parent_dir)?;
        let folder_name = validate_folder_name(name.trim())?;
        let target = parent.join(&folder_name);
        if target.exists() {
            return Err(CoreError::Invalid("target directory already exists".into()));
        }
        std::fs::create_dir(&target)?;
        if let Err(err) = init_empty_repo(&target, extra_git_args) {
            let _ = std::fs::remove_dir_all(&target);
            return Err(err);
        }
        self.add_project_with_name(&target, Some(&folder_name))
    }
}

fn init_empty_repo(target: &Path, extra: &[&str]) -> Result<(), CoreError> {
    git(target, &["init"])?;
    let mut args = Vec::with_capacity(extra.len() + 4);
    args.extend_from_slice(extra);
    args.extend_from_slice(&["commit", "--allow-empty", "-m", "Initial commit"]);
    git(target, &args).map_err(map_commit_error)?;
    Ok(())
}

fn map_commit_error(err: CoreError) -> CoreError {
    match &err {
        CoreError::Git(msg) if is_missing_git_identity(msg) => CoreError::Invalid(
            "git belum punya user.name/user.email. Atur dengan git config --global user.name dan user.email, lalu coba lagi.".into(),
        ),
        _ => err,
    }
}

fn is_missing_git_identity(msg: &str) -> bool {
    msg.contains("Author identity unknown") || msg.contains("unable to auto-detect email")
}

fn validate_parent_dir(path: &Path) -> Result<PathBuf, CoreError> {
    if !path.is_absolute() {
        return Err(CoreError::Invalid(
            "parent_dir must be an absolute path".into(),
        ));
    }
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(CoreError::Invalid(
            "parent_dir must not contain '..'".into(),
        ));
    }
    if !path.is_dir() {
        return Err(CoreError::Invalid(
            "parent_dir is not an existing directory".into(),
        ));
    }
    Ok(path.to_path_buf())
}

fn validate_folder_name(name: &str) -> Result<String, CoreError> {
    if name.is_empty() || name == "." || name == ".." {
        return Err(CoreError::Invalid("project name must not be empty".into()));
    }
    if name.contains('/') || name.contains('\\') || name.contains('\0') {
        return Err(CoreError::Invalid(
            "project name must not contain path separators".into(),
        ));
    }
    Ok(name.to_owned())
}

fn derive_repo_name(url: &str) -> Result<String, CoreError> {
    let trimmed = url.trim_end_matches(['/', '\\']);
    let last = trimmed.rsplit(['/', '\\', ':']).next().unwrap_or("");
    let stem = last.strip_suffix(".git").unwrap_or(last);
    validate_folder_name(stem)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Store;

    fn temp_root(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pandora-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn create_project_inits_repo_with_commit_and_rejects_existing() {
        let root = temp_root("proj-create");
        let data = root.join("data");
        std::fs::create_dir_all(&data).unwrap();
        let store = Store::open_in_memory().unwrap();
        let svc = ProjectService::new(&store, &data);

        let extra = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
        let proj = svc
            .create_project_with_git_args(&root, "my-app", &extra)
            .unwrap();
        assert_eq!(proj.name, "my-app");
        let count = git(Path::new(&proj.path), &["rev-list", "--count", "HEAD"]).unwrap();
        assert_eq!(count, "1");

        let dup = svc.create_project_with_git_args(&root, "my-app", &extra);
        assert!(dup.is_err());

        let rel = svc.create_project_with_git_args(Path::new("relative/dir"), "other", &extra);
        assert!(rel.is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn map_commit_error_maps_missing_identity_to_invalid() {
        let cases = [
            "Author identity unknown\n*** Please tell me who you are.",
            "fatal: unable to auto-detect email address (got 'user@host')",
        ];
        for msg in cases {
            match map_commit_error(CoreError::Git(msg.into())) {
                CoreError::Invalid(text) => assert!(text.contains("user.name/user.email")),
                other => panic!("expected Invalid, got {other:?}"),
            }
        }
        match map_commit_error(CoreError::Git("other git failure".into())) {
            CoreError::Git(text) => assert_eq!(text, "other git failure"),
            other => panic!("expected Git, got {other:?}"),
        }
    }

    #[test]
    fn clone_project_from_local_repo_and_rejects_existing() {
        let root = temp_root("proj-clone");
        let src = root.join("src-repo");
        let dest_parent = root.join("dest");
        let data = root.join("data");
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&dest_parent).unwrap();
        std::fs::create_dir_all(&data).unwrap();

        git(&src, &["init", "-b", "main"]).unwrap();
        git(&src, &["config", "user.name", "Test"]).unwrap();
        git(&src, &["config", "user.email", "test@example.com"]).unwrap();
        std::fs::write(src.join("README.md"), "hi\n").unwrap();
        git(&src, &["add", "README.md"]).unwrap();
        git(&src, &["commit", "-m", "init"]).unwrap();

        let store = Store::open_in_memory().unwrap();
        let svc = ProjectService::new(&store, &data);
        let src_url = src.to_string_lossy().into_owned();
        let cloned = svc.clone_project(&src_url, &dest_parent, None).unwrap();
        assert_eq!(cloned.name, "src-repo");
        assert!(Path::new(&cloned.path).join("README.md").exists());

        let dup = svc.clone_project(&src_url, &dest_parent, None);
        assert!(dup.is_err());
        let _ = std::fs::remove_dir_all(&root);
    }
}
