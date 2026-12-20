//! Same-volume recovery. Never unlink the only copy of a document or its notes.
use super::*;
use serde::Deserialize;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Debug)]
pub struct Entry {
    #[serde(default)]
    pub root: PathBuf,
    pub id: String,
    pub name: String,
    pub time: u64,
}

fn trash_root(root: &Path) -> Result<PathBuf> {
    let dir = root.join(".kern");
    let trash = dir.join("trash");
    if dir.is_symlink() || trash.is_symlink() {
        return Err("Cannot use a symlink as Trash".into());
    }
    Ok(trash)
}
fn record(root: &Path, id: &str) -> Result<(Entry, PathBuf)> {
    if id.is_empty() || !id.bytes().all(|c| c.is_ascii_digit()) {
        return Err("Invalid recovery ID".into());
    }
    let dir = trash_root(root)?.join(id);
    let meta = dir.join("entry.json");
    if dir.is_symlink() || meta.is_symlink() {
        return Err("Unexpected symlink in Trash".into());
    }
    let mut entry: Entry = serde_json::from_slice(&fs::read(meta).map_err(err)?).map_err(err)?;
    entry.root = root.to_owned();
    if entry.id != id {
        return Err("Recovery record does not match".into());
    }
    resolve(root, &entry.name)?;
    let file = dir.join("document");
    if file.is_symlink() || !file.is_file() || dir.join("comments.json").is_symlink() {
        return Err("Missing recovery data".into());
    }
    Ok((entry, dir))
}
fn listing(root: &Path) -> Result<Vec<Entry>> {
    let trash = trash_root(root)?;
    if !trash.try_exists().map_err(err)? {
        return Ok(vec![]);
    }
    let mut entries = Vec::new();
    for item in fs::read_dir(trash).map_err(err)?.flatten() {
        if let Ok((entry, _)) = record(root, &item.file_name().to_string_lossy()) {
            entries.push(entry)
        }
    }
    entries.sort_by(|a, b| b.id.cmp(&a.id));
    Ok(entries)
}
fn archive(root: &Path, name: &str, expected: &str) -> Result<Entry> {
    let file = resolve(root, name)?;
    let notes = sidecar(root, name)?;
    if !file.is_file() || fs::read(&file).map_err(err)? != expected.as_bytes() {
        return Err("conflict".into());
    }
    if notes.exists() && !notes.is_file() {
        return Err("Cannot move the comment file".into());
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?;
    let entry = Entry {
        root: root.to_owned(),
        id: now.as_nanos().to_string(),
        time: now.as_millis() as u64,
        name: name.to_owned(),
    };
    let trash = trash_root(root)?;
    fs::create_dir_all(&trash).map_err(err)?;
    let dir = trash.join(&entry.id);
    fs::create_dir(&dir).map_err(err)?;
    let meta = dir.join("entry.json");
    let backup = dir.join("comments.json");
    let doc = dir.join("document");
    let result = (|| {
        atomic(&meta, None, &serde_json::to_string(&entry).map_err(err)?)?;
        if notes.try_exists().map_err(err)? {
            fs::hard_link(&notes, &backup).map_err(err)?
        }
        if file.is_symlink() || fs::read(&file).map_err(err)? != expected.as_bytes() {
            return Err("conflict".to_string());
        }
        fs::rename(&file, &doc).map_err(err)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&backup);
        let _ = fs::remove_file(&meta);
        let _ = fs::remove_dir(dir);
        return Err(e);
    }
    if backup.exists() {
        let _ = fs::remove_file(notes);
    }
    #[cfg(unix)]
    for path in [&dir, &trash, file.parent().unwrap()] {
        let _ = fs::File::open(path).and_then(|f| f.sync_all());
    }
    Ok(entry)
}
fn recover(root: &Path, id: &str) -> Result<String> {
    let (entry, dir) = record(root, id)?;
    let dest = resolve(root, &entry.name)?;
    let notes = sidecar(root, &entry.name)?;
    if dest.try_exists().map_err(err)? || notes.try_exists().map_err(err)? {
        return Err("The original name or comments are in use. Rename that file first.".into());
    }
    let backup = dir.join("comments.json");
    let doc = dir.join("document");
    if backup.exists() {
        fs::create_dir_all(notes.parent().unwrap()).map_err(err)?;
        fs::hard_link(&backup, &notes).map_err(err)?
    }
    if let Err(e) = fs::hard_link(&doc, &dest) {
        if backup.exists() {
            let _ = fs::remove_file(notes);
        }
        return Err(err(e));
    }
    #[cfg(unix)]
    fs::File::open(dest.parent().unwrap())
        .and_then(|f| f.sync_all())
        .map_err(err)?;
    fs::remove_file(doc).map_err(err)?;
    let _ = fs::remove_file(backup);
    let _ = fs::remove_file(dir.join("entry.json"));
    let _ = fs::remove_dir(dir);
    Ok(entry.name)
}
#[tauri::command]
pub async fn trash_file(
    app: AppHandle,
    state: State<'_, Workspace>,
    root: String,
    name: String,
    expected: String,
) -> Result<Entry> {
    let _lock = WRITE.lock().map_err(err)?;
    let path = state.document(&root, &name)?;
    let mut reg = state.0.lock().map_err(err)?;
    let base = reg.metadata_root(&path)?;
    let relative = path
        .strip_prefix(&base)
        .map_err(err)?
        .to_str()
        .ok_or("Invalid file name")?;
    let entry = archive(&base, relative, &expected)?;
    reg.register_history(base);
    if let Err(e) = reg.persist() {
        let _ = app.emit("session-error", e);
    }
    Ok(entry)
}
#[tauri::command]
pub async fn trash_entries(state: State<'_, Workspace>) -> Result<Vec<Entry>> {
    let _lock = WRITE.lock().map_err(err)?;
    let mut entries = vec![];
    for path in state.0.lock().map_err(err)?.metadata_paths() {
        if let Ok(mut list) = listing(&path) {
            entries.append(&mut list)
        }
    }
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.time));
    Ok(entries)
}
#[tauri::command]
pub async fn restore_file(
    app: AppHandle,
    state: State<'_, Workspace>,
    root: String,
    id: String,
) -> Result<Document> {
    let _lock = WRITE.lock().map_err(err)?;
    let dir = PathBuf::from(root);
    if !state.0.lock().map_err(err)?.metadata_paths().contains(&dir) {
        return Err("Unknown recovery folder".into());
    }
    let name = recover(&dir, &id)?;
    let mut reg = state.0.lock().map_err(err)?;
    let doc = reg.bind(&app, &dir.join(name), false)?;
    if let Err(e) = reg.persist() {
        let _ = app.emit("session-error", e);
    }
    Ok(doc)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recover_with_comments_without_overwrite() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let name = "folder/A note.md";
        let dst = root.join(name);
        fs::create_dir(root.join("folder")).unwrap();
        fs::write(&dst, "before").unwrap();
        let notes = sidecar(root, name).unwrap();
        fs::create_dir_all(notes.parent().unwrap()).unwrap();
        fs::write(&notes, "[]").unwrap();
        assert_eq!(archive(root, name, "old").unwrap_err(), "conflict");
        assert!(dst.exists() && notes.exists());
        let id = archive(root, name, "before").unwrap().id;
        assert!(!dst.exists() && !notes.exists());
        assert!(list(root).unwrap().is_empty());
        assert_eq!(listing(root).unwrap()[0].id, id);
        fs::write(&dst, "agent").unwrap();
        assert!(recover(root, &id).is_err());
        assert_eq!(fs::read_to_string(&dst).unwrap(), "agent");
        fs::rename(&dst, root.join("other.md")).unwrap();
        assert_eq!(recover(root, &id).unwrap(), name);
        assert_eq!(fs::read_to_string(&notes).unwrap(), "[]");
        assert_eq!(fs::read_to_string(&dst).unwrap(), "before");
        assert!(listing(root).unwrap().is_empty());
        assert!(recover(root, "..").is_err())
    }
    #[cfg(unix)]
    #[test]
    fn reject_redirected_trash() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir(root.join(".kern")).unwrap();
        std::os::unix::fs::symlink(root, root.join(".kern/trash")).unwrap();
        fs::write(root.join("one.csv"), "1").unwrap();
        assert!(archive(root, "one.csv", "1").is_err());
        assert!(root.join("one.csv").exists());
    }
}
