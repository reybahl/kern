use super::*;
use serde::Deserialize;
use std::{collections::BTreeSet, sync::Arc};

#[derive(Clone, Default, Serialize, Deserialize)]
struct Session {
    folder: Option<PathBuf>,
    documents: Vec<PathBuf>,
    #[serde(default)]
    metadata: BTreeSet<PathBuf>,
}

type Share = Arc<Mutex<BTreeSet<PathBuf>>>;
struct Watch {
    _watch: RecommendedWatcher,
    allowed: Share,
}
#[derive(Default)]
pub struct Registry {
    config: Option<PathBuf>,
    folder: Option<PathBuf>,
    bound: HashMap<PathBuf, PathBuf>,
    recent: HashMap<PathBuf, PathBuf>,
    history: BTreeSet<PathBuf>,
    watches: HashMap<(PathBuf, bool), Watch>,
    scans: usize,
    #[cfg(feature = "bench")]
    choice: Option<Option<PathBuf>>,
}
#[derive(Default)]
pub struct Workspace(pub Mutex<Registry>);

#[derive(Serialize, Clone)]
pub struct Document {
    root: PathBuf,
    name: String,
    fresh: bool,
    readonly: bool,
}
#[derive(Serialize)]
pub struct Tree {
    root: PathBuf,
    files: Vec<String>,
}
#[derive(Default, Serialize)]
pub struct Change {
    replace: bool,
    tree: Option<Tree>,
    documents: Vec<Document>,
    restored: bool,
    errors: Vec<String>,
}

fn allowed(path: &Path) -> Result<()> {
    #[cfg(feature = "bench")]
    {
        let fixture = PathBuf::from(std::env::var("KERN_FIXTURE").map_err(err)?)
            .canonicalize()
            .map_err(err)?;
        if !path.starts_with(fixture) {
            return Err("Outside the disposable test folder".into());
        }
    }
    #[cfg(not(feature = "bench"))]
    let _ = path;
    Ok(())
}

fn string(path: &Path) -> Result<String> {
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| "Unsupported file name".into())
}
fn canonical_document(path: &Path) -> Result<PathBuf> {
    if !supported(path) || path.is_symlink() {
        return Err("Choose a supported file, excluding symbolic links".into());
    }
    let parent = path
        .parent()
        .ok_or("Missing parent folder")?
        .canonicalize()
        .map_err(err)?;
    allowed(&parent)?;
    if !parent.is_dir() {
        return Err("Parent is not a folder".into());
    }
    let path = resolve(
        &parent,
        &string(Path::new(path.file_name().ok_or("Missing file name")?))?,
    )?;
    if !path.try_exists().map_err(err)? {
        return Ok(path);
    }
    if !path.is_file() {
        return Err("Not a regular file".into());
    }
    let actual = path.canonicalize().map_err(err)?;
    allowed(&actual)?;
    Ok(actual)
}
fn relative(root: &Path, file: &Path) -> Result<String> {
    string(file.strip_prefix(root).map_err(err)?).map(|s| s.replace(std::path::MAIN_SEPARATOR, "/"))
}
fn watch(app: &AppHandle, dir: &Path, recursive: bool, paths: BTreeSet<PathBuf>) -> Result<Watch> {
    let allowed = Arc::new(Mutex::new(paths));
    let filter = allowed.clone();
    let base = dir.to_owned();
    let handle = app.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(event) = res else {
            let _ = handle.emit("watch-error", ());
            return;
        };
        if event.kind.is_access() {
            return;
        }
        let Ok(set) = filter.lock() else { return };
        let changed: Vec<_> = event
            .paths
            .into_iter()
            .filter(|p| {
                if !recursive {
                    return set.contains(p);
                }
                let Ok(rel) = p.strip_prefix(&base) else {
                    return false;
                };
                !rel.components()
                    .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
                    && (supported(p)
                        || p.is_dir()
                        || event.kind.is_remove()
                        || matches!(
                            event.kind,
                            notify::EventKind::Modify(notify::event::ModifyKind::Name(_))
                        ))
            })
            .collect();
        if !changed.is_empty() {
            let _ = handle.emit("disk-change", changed);
        }
    })
    .map_err(err)?;
    watcher
        .watch(
            dir,
            if recursive {
                RecursiveMode::Recursive
            } else {
                RecursiveMode::NonRecursive
            },
        )
        .map_err(err)?;
    Ok(Watch {
        _watch: watcher,
        allowed,
    })
}

impl Registry {
    fn sync(&mut self, app: &AppHandle) -> Result<()> {
        let mut want = HashMap::<(PathBuf, bool), BTreeSet<PathBuf>>::new();
        if let Some(dir) = &self.folder {
            want.entry((dir.clone(), true)).or_default();
        }
        for file in self.bound.keys() {
            if self.folder.as_ref().is_some_and(|f| file.starts_with(f)) {
                continue;
            }
            want.entry((file.parent().unwrap().to_owned(), false))
                .or_default()
                .insert(file.clone());
        }
        // Register new watchers before releasing the old ones during a root change.
        let mut new = HashMap::new();
        for ((dir, deep), files) in &want {
            if !self.watches.contains_key(&(dir.clone(), *deep)) {
                new.insert((dir.clone(), *deep), watch(app, dir, *deep, files.clone())?);
            }
        }
        self.watches.extend(new);
        self.watches.retain(|key, watcher| {
            if let Some(files) = want.remove(key) {
                if let Ok(mut guard) = watcher.allowed.lock() {
                    *guard = files
                }
                true
            } else {
                false
            }
        });
        Ok(())
    }
    fn initialize(&mut self, app: &AppHandle) -> Result<Session> {
        if self.config.is_some() {
            return Ok(Session::default());
        }
        #[cfg(feature = "bench")]
        let dir = PathBuf::from(std::env::var("KERN_FIXTURE").map_err(err)?).join(".test-session");
        #[cfg(not(feature = "bench"))]
        let dir = app.path().app_config_dir().map_err(err)?;
        let _ = app;
        let file = dir.join("session-v2.json");
        let session: Session = if file.try_exists().map_err(err)? {
            serde_json::from_slice(&fs::read(&file).map_err(err)?).map_err(err)?
        } else {
            Session::default()
        };
        self.history = session.metadata.clone();
        // Legacy folder.txt may be a parent inferred by older Kern. It is a
        // metadata hint only and is never browsed or watched on that basis.
        if let Ok(old) = fs::read_to_string(dir.join("folder.txt")) {
            let old = PathBuf::from(old);
            if old.is_absolute() && allowed(&old).is_ok() {
                self.history.insert(old);
            }
        }
        self.config = Some(file);
        Ok(session)
    }
    pub fn persist(&self) -> Result<()> {
        let Some(path) = &self.config else {
            return Ok(());
        };
        let mut documents: Vec<_> = self.bound.keys().cloned().collect();
        documents.sort();
        let session = Session {
            folder: self.folder.clone(),
            documents,
            metadata: self.history.clone(),
        };
        fs::create_dir_all(path.parent().unwrap()).map_err(err)?;
        let text = serde_json::to_string(&session).map_err(err)?;
        let old = fs::read_to_string(path).ok();
        if old.as_deref() != Some(&text) {
            atomic(path, old.as_deref(), &text)?
        }
        Ok(())
    }
    fn tree(&mut self, app: &AppHandle, path: Option<&Path>) -> Result<Option<Tree>> {
        let tree = if let Some(p) = path {
            if p.is_symlink() {
                return Err("Symbolic links are skipped".into());
            }
            let root = p.canonicalize().map_err(err)?;
            allowed(&root)?;
            self.scans += 1;
            Some(Tree {
                files: list(&root)?,
                root,
            })
        } else {
            None
        };
        let before = self.folder.clone();
        self.folder = tree.as_ref().map(|t| t.root.clone());
        if let Err(e) = self.sync(app) {
            self.folder = before;
            return Err(e);
        }
        if let Some(path) = &self.folder {
            self.history.insert(path.clone());
        }
        Ok(tree)
    }
    pub fn metadata_root(&self, file: &Path) -> Result<PathBuf> {
        if let Some(root) = self.bound.get(file) {
            return Ok(root.clone());
        }
        // Probe exact legacy SHA-256 paths only. Never list a loose file's
        // siblings, even when its old review was created in a higher folder.
        let mut found = None;
        for dir in file.ancestors().skip(1) {
            if allowed(dir).is_err() {
                break;
            }
            let Ok(name) = relative(dir, file) else {
                continue;
            };
            let Ok(side) = sidecar(dir, &name) else {
                continue;
            };
            if side.is_file() {
                if found.is_some() {
                    if let Some(explicit) = &self.folder {
                        if let Ok(n) = relative(explicit, file) {
                            if sidecar(explicit, &n)?.is_file() {
                                return Ok(explicit.clone());
                            }
                        }
                    }
                    return Err("Multiple review sidecars found. Both are preserved. Open the intended folder explicitly and choose the file there.".into());
                }
                found = Some(dir.to_owned())
            }
        }
        Ok(found
            .or_else(|| {
                self.folder
                    .as_ref()
                    .filter(|p| file.starts_with(p))
                    .cloned()
            })
            .unwrap_or_else(|| file.parent().unwrap().to_owned()))
    }
    pub fn bind(&mut self, app: &AppHandle, path: &Path, allow_new: bool) -> Result<Document> {
        let file = canonical_document(path)?;
        let root = self.metadata_root(&file)?;
        let name = relative(&root, &file)?;
        let fresh = !file.try_exists().map_err(err)?;
        if !self.bound.contains_key(&file) {
            if fresh && !allow_new {
                return Err("File no longer exists".into());
            }
            if !fresh {
                fs::File::open(&file).map_err(err)?;
            }
            self.bound.insert(file.clone(), root.clone());
            if let Err(e) = self.sync(app) {
                self.bound.remove(&file);
                return Err(e);
            }
        }
        self.history.insert(root.clone());
        for parent in file.ancestors().skip(1) {
            if allowed(parent).is_err() {
                break;
            }
            if parent.join(".kern/trash").is_dir() {
                self.history.insert(parent.to_owned());
            }
        }
        let readonly = fs::metadata(&file).is_ok_and(|m| m.permissions().readonly())
            || fs::metadata(file.parent().unwrap()).is_ok_and(|m| m.permissions().readonly());
        Ok(Document {
            root,
            name,
            fresh,
            readonly,
        })
    }
    fn end(&mut self, app: &AppHandle, file: PathBuf) -> Result<()> {
        if let Some(root) = self.bound.remove(&file) {
            self.recent.insert(file, root);
        }
        self.sync(app)?;
        self.persist()
    }
    pub fn renamed(&mut self, app: &AppHandle, src: &Path, dest: &Path, root: &Path) -> Result<()> {
        self.bound.remove(src);
        self.bound.insert(dest.to_owned(), root.to_owned());
        self.sync(app)?;
        if let Err(e) = self.persist() {
            let _ = app.emit("session-error", e);
        }
        Ok(())
    }
    pub fn register_history(&mut self, base: PathBuf) {
        self.history.insert(base);
    }
    pub fn metadata_paths(&self) -> Vec<PathBuf> {
        self.history
            .iter()
            .filter(|p| allowed(p).is_ok())
            .cloned()
            .collect()
    }
}
impl Workspace {
    pub fn document(&self, root: &str, name: &str) -> Result<PathBuf> {
        let reg = self.0.lock().map_err(err)?;
        let p = Path::new(root);
        let file = resolve(p, name)?;
        if reg.bound.get(&file).map(PathBuf::as_path) == Some(p) || reg.folder.as_deref() == Some(p)
        {
            return Ok(file);
        }
        Err("File is not open".into())
    }
    pub fn path(&self, root: &str) -> Result<PathBuf> {
        let reg = self.0.lock().map_err(err)?;
        let p = Path::new(root);
        if reg.folder.as_deref() == Some(p) || reg.bound.values().any(|v| v == p) {
            return Ok(p.to_owned());
        }
        Err("No file open at this location".into())
    }
}

#[tauri::command]
pub async fn folder(
    app: AppHandle,
    state: State<'_, Workspace>,
    routes: State<'_, Routes>,
    action: String,
) -> Result<Option<Change>> {
    let pick = matches!(action.as_str(), "pick" | "file");
    let mut paths = Vec::new();
    #[cfg(feature = "bench")]
    let choice = if pick {
        state.0.lock().map_err(err)?.choice.take()
    } else {
        None
    };
    #[cfg(not(feature = "bench"))]
    let choice: Option<Option<PathBuf>> = None;
    if let Some(p) = choice {
        let Some(p) = p else { return Ok(None) };
        paths.push(p)
    } else if pick {
        let picker = rfd::AsyncFileDialog::new();
        if action == "file" {
            let Some(files) = picker
                .add_filter("Kern documents", TYPES)
                .pick_files()
                .await
            else {
                return Ok(None);
            };
            paths.extend(files.into_iter().map(|p| p.path().to_owned()))
        } else {
            let Some(dir) = picker.pick_folder().await else {
                return Ok(None);
            };
            paths.push(dir.path().to_owned());
        }
    } else if action == "restore" || action == "next" {
        paths.extend(routes.0.lock().map_err(err)?.drain(..));
        if action == "next" && paths.is_empty() {
            return Ok(None);
        }
    }
    let mut reg = state.0.lock().map_err(err)?;
    let saved = reg.initialize(&app)?;
    let mut out = Change::default();
    if action == "close" {
        out.replace = true;
        reg.tree(&app, None)?;
    } else if action == "restore" && paths.is_empty() {
        out.restored = true;
        out.replace = true;
        if let Some(dir) = saved.folder {
            match reg.tree(&app, Some(&dir)) {
                Ok(tree) => out.tree = tree,
                Err(e) => out.errors.push(e),
            }
        }
        paths = saved.documents;
    }
    #[cfg(feature = "bench")]
    if action == "fixture-folder" {
        paths.push(PathBuf::from(std::env::var("KERN_FIXTURE").map_err(err)?))
    }
    for path in paths {
        if out.restored && !path.exists() {
            continue;
        }
        let result = if !out.restored && action != "file" && path.is_dir() {
            reg.tree(&app, Some(&path)).map(|tree| {
                out.tree = tree;
                out.replace = true;
            })
        } else {
            reg.bind(&app, &path, !out.restored && !pick)
                .map(|d| out.documents.push(d))
        };
        if let Err(e) = result {
            out.errors.push(format!("{} — {e}", path.display()))
        }
    }
    if let Err(e) = reg.persist() {
        out.errors.push(format!("Cannot remember session: {e}"))
    }
    Ok(Some(out))
}

#[tauri::command]
pub async fn bind_document(
    app: AppHandle,
    state: State<'_, Workspace>,
    path: PathBuf,
    new_file: bool,
) -> Result<Document> {
    let mut reg = state.0.lock().map_err(err)?;
    let p = canonical_document(&path)?;
    let in_tree = reg.folder.as_ref().is_some_and(|dir| p.starts_with(dir));
    if !in_tree && !reg.bound.contains_key(&p) && !reg.recent.contains_key(&p) {
        return Err("Open this file with Open File first.".into());
    }
    let doc = reg.bind(&app, &p, new_file)?;
    if let Err(e) = reg.persist() {
        let _ = app.emit("session-error", e);
    }
    Ok(doc)
}
#[tauri::command]
pub async fn release_document(
    app: AppHandle,
    state: State<'_, Workspace>,
    root: String,
    name: String,
) -> Result<()> {
    state
        .0
        .lock()
        .map_err(err)?
        .end(&app, resolve(Path::new(&root), &name)?)
}
#[tauri::command]
pub async fn save_as(
    app: AppHandle,
    state: State<'_, Workspace>,
    name: String,
    text: String,
) -> Result<Option<Document>> {
    #[cfg(feature = "bench")]
    {
        let choice = state.0.lock().map_err(err)?.choice.take();
        if let Some(choice) = choice {
            return choice
                .map(|path| save_new(&app, &state, &path, text))
                .transpose();
        }
    }
    let file = rfd::AsyncFileDialog::new()
        .set_file_name(&name)
        .save_file()
        .await;
    let Some(file) = file else { return Ok(None) };
    let mut path = file.path().to_owned();
    if path.extension().is_none() {
        path.set_extension("md");
    }
    save_new(&app, &state, &path, text).map(Some)
}
pub fn save_new(app: &AppHandle, state: &Workspace, path: &Path, text: String) -> Result<Document> {
    let file = canonical_document(path)?;
    let mut reg = state.0.lock().map_err(err)?;
    if reg.bound.contains_key(&file) || file.exists() {
        return Err("That file exists. Choose a new name.".into());
    }
    reg.metadata_root(&file)?;
    atomic(&file, None, &text)?;
    let doc = reg.bind(app, &file, false)?;
    if let Err(e) = reg.persist() {
        let _ = app.emit("session-error", e);
    }
    Ok(doc)
}
#[tauri::command]
pub async fn refresh(state: State<'_, Workspace>, root: PathBuf) -> Result<Vec<String>> {
    let mut reg = state.0.lock().map_err(err)?;
    if reg.folder.as_ref() != Some(&root) {
        return Err("Folder closed".into());
    }
    reg.scans += 1;
    list(&root)
}
#[cfg(feature = "bench")]
#[tauri::command]
pub fn inventory(state: State<'_, Workspace>) -> Result<serde_json::Value> {
    let reg = state.0.lock().map_err(err)?;
    let views = reg
        .watches
        .iter()
        .map(|((path, deep), watch)| {
            let count = watch.allowed.lock().map_err(err)?.len();
            Ok(serde_json::json!({"path": path, "recursive": deep, "files": count}))
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(
        serde_json::json!({"scans":reg.scans,"watches":views,"documents":reg.bound.len(),"tree":reg.folder}),
    )
}

#[cfg(feature = "bench")]
#[tauri::command]
pub fn choice(state: State<'_, Workspace>, path: Option<PathBuf>) -> Result<()> {
    if let Some(ref p) = path {
        allowed(p)?
    }
    state.0.lock().map_err(err)?.choice = Some(path);
    Ok(())
}
