pub mod opening;
pub mod trash;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
pub use opening::*;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::{
    fs,
    io::Write,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};
#[cfg(not(feature = "bench"))]
use tauri::Manager;
use tauri::{AppHandle, Emitter, State};

pub type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
#[derive(Default)]
pub struct Routes(pub Mutex<VecDeque<PathBuf>>);
pub fn target(arg: &str, cwd: &Path, home: &Path) -> PathBuf {
    if arg == "~" {
        home.to_owned()
    } else if let Some(tail) = arg.strip_prefix("~/") {
        home.join(tail)
    } else {
        cwd.join(arg)
    }
}
pub fn queue(args: Vec<String>, cwd: PathBuf, state: &Routes) {
    let home = std::env::home_dir().unwrap_or_else(|| cwd.clone());
    if let Ok(mut q) = state.0.lock() {
        for arg in args.iter().skip(1).filter(|arg| !arg.starts_with('-')) {
            q.push_back(target(arg, &cwd, &home))
        }
    }
}
const TYPES: &[&str] = &["md", "html", "svg", "diff", "patch", "csv", "json"];
fn supported(p: &Path) -> bool {
    p.extension()
        .and_then(|s| s.to_str())
        .is_some_and(|e| TYPES.contains(&e.to_lowercase().as_str()))
}

fn resolve(root: &Path, name: &str) -> Result<PathBuf> {
    if !supported(Path::new(name)) {
        return Err("Choose a supported file".into());
    }
    local_path(root, name)
}
fn local_path(root: &Path, name: &str) -> Result<PathBuf> {
    let mut p = root.to_owned();
    for c in Path::new(name).components() {
        match c {
            Component::Normal(n) if !n.to_string_lossy().starts_with('.') => p.push(n),
            _ => return Err("Invalid path".into()),
        }
        if p.is_symlink() {
            return Err("Symbolic links are skipped".into());
        }
    }
    Ok(p)
}
fn collect(root: &Path, dir: &Path, files: &mut Vec<String>) -> Result<()> {
    for item in fs::read_dir(dir).map_err(err)?.flatten() {
        let Ok(kind) = item.file_type() else { continue };
        let name = item.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let path = item.path();
        if kind.is_dir()
            && !matches!(
                name.to_str(),
                Some("node_modules" | "target" | "vendor" | "dist")
            )
        {
            let _ = collect(root, &path, files);
        } else if kind.is_file() && supported(&path) {
            files.push(
                path.strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace(std::path::MAIN_SEPARATOR, "/"),
            );
        }
    }
    Ok(())
}
fn list(dir: &Path) -> Result<Vec<String>> {
    let mut files = vec![];
    collect(dir, dir, &mut files)?;
    files.sort();
    Ok(files)
}

fn atomic(path: &Path, expected: Option<&str>, content: impl AsRef<[u8]>) -> Result<()> {
    let dir = path.parent().ok_or("Missing parent folder")?;
    let mut f = tempfile::Builder::new()
        .prefix(".kern-")
        .tempfile_in(dir)
        .map_err(err)?;
    f.write_all(content.as_ref()).map_err(err)?;
    if let Ok(m) = fs::metadata(path) {
        f.as_file().set_permissions(m.permissions()).map_err(err)?;
    }
    f.as_file().sync_all().map_err(err)?;
    if let Some(base) = expected {
        if fs::read(path).map_err(|_| "conflict")? != base.as_bytes() {
            return Err("conflict".into());
        }
        f.persist(path).map_err(err)?;
    } else {
        f.persist_noclobber(path).map_err(|e| {
            if e.error.kind() == std::io::ErrorKind::AlreadyExists {
                "conflict".into()
            } else {
                err(e)
            }
        })?;
    }
    #[cfg(unix)]
    fs::File::open(dir)
        .and_then(|d| d.sync_all())
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn read(state: State<'_, Workspace>, root: String, name: String) -> Result<String> {
    fs::read_to_string(state.document(&root, &name)?).map_err(err)
}
fn supported_image(p: &Path) -> bool {
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_lowercase();
    matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg"
    )
}
#[tauri::command]
pub async fn image(
    state: State<'_, Workspace>,
    root: String,
    name: String,
) -> Result<tauri::ipc::Response> {
    let p = local_path(&state.path(&root)?, &name)?;
    if !supported_image(&p) || !p.is_file() {
        return Err("Choose a local image".into());
    }
    Ok(tauri::ipc::Response::new(fs::read(p).map_err(err)?))
}
fn write_image(document: &Path, filename: &str, data: &[u8]) -> Result<()> {
    let leaf = Path::new(filename);
    if !document
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("md"))
        || leaf.file_name() != Some(leaf.as_os_str())
        || !supported_image(leaf)
        || data.is_empty()
    {
        return Err("Choose an image for a Markdown file".into());
    }
    let dir = local_path(document.parent().ok_or("Missing parent folder")?, "assets")?;
    let dest = local_path(&dir, filename)?;
    fs::create_dir_all(&dir).map_err(err)?;
    if dest.is_file()
        && fs::metadata(&dest).map_err(err)?.len() == data.len() as u64
        && fs::read(&dest).map_err(err)? == data
    {
        return Ok(());
    }
    atomic(&dest, None, data).map_err(|e| {
        if e == "conflict" {
            "An image with this name already exists".into()
        } else {
            e
        }
    })
}
#[tauri::command]
pub async fn store_image(
    state: State<'_, Workspace>,
    request: tauri::ipc::Request<'_>,
) -> Result<()> {
    // Keep the file bytes binary. Only the path headers need URL decoding.
    let header = |key: &str| -> Result<String> {
        let value = request.headers().get(key).ok_or("Missing image metadata")?;
        percent_encoding::percent_decode(value.as_bytes())
            .decode_utf8()
            .map(|s| s.into_owned())
            .map_err(err)
    };
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("Missing image data".into());
    };
    let doc = state.document(&header("x-root")?, &header("x-document")?)?;
    write_image(&doc, &header("x-image")?, data)
}
#[tauri::command]
pub async fn save(
    state: State<'_, Workspace>,
    root: String,
    name: String,
    expected: Option<String>,
    text: String,
) -> Result<()> {
    let _lock = WRITE.lock().map_err(err)?;
    let dest = state.document(&root, &name)?;
    if fs::metadata(&dest).is_ok_and(|m| m.permissions().readonly()) {
        return Err("Read-only file. Save a copy instead.".into());
    }
    atomic(&dest, expected.as_deref(), &text)
}
#[tauri::command]
pub async fn rename_file(
    app: AppHandle,
    state: State<'_, Workspace>,
    root: String,
    old: String,
    name: String,
    expected: Option<String>,
) -> Result<()> {
    let _lock = WRITE.lock().map_err(err)?;
    let dir = state.path(&root)?;
    let src = state.document(&root, &old)?;
    let dest = resolve(&dir, &name)?;
    if src.parent() != dest.parent() {
        return Err("Rename within the same directory".into());
    }
    let Some(expected) = expected else {
        if src.try_exists().map_err(err)? {
            return Err("The file now exists on disk".into());
        }
        atomic(&dest, None, "")?;
        return state
            .0
            .lock()
            .map_err(err)?
            .renamed(&app, &src, &dest, &dir);
    };
    if !src.is_file() || fs::read(&src).map_err(err)? != expected.as_bytes() {
        return Err("The file changed on disk. Review the changes before renaming.".into());
    }
    // Linking first gives us no-clobber semantics even if another writer creates dest.
    let from = sidecar(&dir, &old)?;
    let to = sidecar(&dir, &name)?;
    if to.exists() {
        return Err("Comments already exist at destination".into());
    }
    fs::hard_link(&src, &dest).map_err(err)?;
    if from.exists() {
        if let Err(e) = fs::hard_link(&from, &to) {
            let _ = fs::remove_file(&dest);
            return Err(err(e));
        }
        fs::remove_file(from).map_err(err)?;
    }
    fs::remove_file(&src).map_err(err)?;
    state
        .0
        .lock()
        .map_err(err)?
        .renamed(&app, &src, &dest, &dir)
}
fn sidecar(root: &Path, name: &str) -> Result<PathBuf> {
    resolve(root, name)?;
    let mut dir = root.to_owned();
    for part in [".kern", "comments"] {
        dir.push(part);
        if dir.is_symlink() {
            return Err("Unsafe comment folder".into());
        }
    }
    let key = format!("{:x}", Sha256::digest(name.as_bytes()));
    let path = dir.join(format!("{key}.json"));
    if path.is_symlink() {
        return Err("Unsafe comment file".into());
    }
    Ok(path)
}
#[tauri::command]
pub async fn comments(
    state: State<'_, Workspace>,
    root: String,
    name: String,
    text: Option<String>,
    expected: Option<String>,
) -> Result<Option<String>> {
    let _lock = WRITE.lock().map_err(err)?;
    state.document(&root, &name)?;
    let p = sidecar(Path::new(&root), &name)?;
    if let Some(content) = text {
        let data: serde_json::Value = serde_json::from_str(&content).map_err(err)?;
        if !data.is_array() {
            return Err("Invalid comments".into());
        }
        fs::create_dir_all(p.parent().unwrap()).map_err(err)?;
        atomic(&p, expected.as_deref(), &content)?;
        return Ok(Some(content));
    }
    if !p.try_exists().map_err(err)? {
        return Ok(None);
    }
    fs::read_to_string(p).map(Some).map_err(err)
}
#[tauri::command]
pub fn install_cli() -> Result<String> {
    #[cfg(unix)]
    {
        let bin = std::env::home_dir()
            .ok_or("Home directory unavailable")?
            .join(".local/bin");
        install_at(&bin, &std::env::current_exe().map_err(err)?)
    }
    #[cfg(not(unix))]
    Err("Add the executable to your PATH".into())
}
#[cfg(unix)]
fn install_at(bin: &Path, exec: &Path) -> Result<String> {
    fs::create_dir_all(bin).map_err(err)?;
    let link = bin.join("kern");
    if fs::read_link(&link).ok().as_deref() != Some(exec) {
        std::os::unix::fs::symlink(exec, &link)
            .map_err(|e| format!("Could not install {}: {e}", link.display()))?;
    }
    Ok(link.display().to_string())
}
static WRITE: Mutex<()> = Mutex::new(());
#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    #[test]
    fn launcher_does_not_replace_an_existing_command() {
        let dir = tempfile::tempdir().unwrap();
        let executable = std::env::current_exe().unwrap();
        let link = PathBuf::from(install_at(dir.path(), &executable).unwrap());
        assert_eq!(fs::read_link(&link).unwrap(), executable);
        assert!(install_at(dir.path(), &executable).is_ok());
        fs::remove_file(&link).unwrap();
        fs::write(&link, "my command").unwrap();
        assert!(install_at(dir.path(), &executable).is_err());
        assert_eq!(fs::read_to_string(link).unwrap(), "my command");
    }
    #[test]
    fn launch_paths() {
        let cwd = Path::new("/work");
        let home = Path::new("/home");
        assert_eq!(target("plan.md", cwd, home), cwd.join("plan.md"));
        assert_eq!(
            target("~/Drafts/test.csv", cwd, home),
            home.join("Drafts/test.csv")
        );
        assert_eq!(
            target("/tmp/my draft.md", cwd, home),
            Path::new("/tmp/my draft.md")
        );
    }
    #[test]
    fn independent_sidecars() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("plan.md");
        fs::write(&path, "- [ ] unchanged\n").unwrap();
        let side = sidecar(dir.path(), "plan.md").unwrap();
        assert_ne!(side, sidecar(dir.path(), "another.md").unwrap());
        fs::create_dir_all(side.parent().unwrap()).unwrap();
        let mut prev = None;
        for json in [r#"[{"resolved":false}]"#, r#"[{"resolved":true}]"#, "[]"] {
            atomic(&side, prev, json).unwrap();
            assert_eq!(fs::read_to_string(&path).unwrap(), "- [ ] unchanged\n");
            prev = Some(json);
        }
        assert_eq!(list(dir.path()).unwrap(), vec!["plan.md"]);
    }
    #[test]
    fn dropped_images_are_local_and_never_overwrite() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("notes");
        fs::create_dir(&folder).unwrap();
        let doc = folder.join("note.md");
        let data = b"\x89PNG\0\xff";
        write_image(&doc, "photo.png", data).unwrap();
        write_image(&doc, "photo.png", data).unwrap();
        assert!(write_image(&doc, "photo.png", b"different").is_err());
        assert_eq!(fs::read(folder.join("assets/photo.png")).unwrap(), data);
        for name in [
            "../photo.png",
            "/photo.png",
            ".hidden.png",
            "a.md",
            "nested/a.jpg",
        ] {
            assert!(write_image(&doc, name, data).is_err());
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&folder, tmp.path().join("assets")).unwrap();
            assert!(write_image(&tmp.path().join("other.md"), "photo.png", data).is_err());
        }
    }
    #[test]
    fn safe_writes() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("a.md");
        atomic(&p, None, "old").unwrap();
        assert!(atomic(&p, None, "lost").is_err());
        fs::write(&p, "agent").unwrap();
        assert_eq!(atomic(&p, Some("old"), "lost").unwrap_err(), "conflict");
        assert_eq!(fs::read_to_string(&p).unwrap(), "agent");
        atomic(&p, Some("agent"), "done").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "done");
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
        assert!(resolve(tmp.path(), "../a.md").is_err());
        assert!(resolve(tmp.path(), "a.rs").is_err());
    }
}
