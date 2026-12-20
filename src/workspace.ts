import { errorMessage } from "./lib/errors";
import { required } from "./lib/assert";
import { archive, deleted, restore, type Deleted } from "./trash";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createSignal, batch, onCleanup } from "solid-js";
import type { Mode } from "./actions";

export const native = isTauri();
interface Folder {
  root: string;
  files: string[];
  fresh?: boolean;
  selected?: string;
}
export interface Binding {
  root: string;
  name: string;
  fresh: boolean;
  readonly: boolean;
}
interface Change {
  replace: boolean;
  tree: Folder | null;
  documents: Binding[];
  restored: boolean;
  errors: string[];
}
export const identity = (d: Pick<Draft, "root" | "name">) =>
  d.root
    ? (d.root.endsWith("/") ? d.root : d.root + "/") + d.name
    : "untitled:" + d.name;
export const extension = (name: string) =>
  name.split(".").at(-1)?.toLowerCase() ?? "";
export const isMarkdown = (name: string) => extension(name) === "md";
export interface Draft {
  root: string;
  fresh?: boolean | undefined;
  readonly?: boolean | undefined;
  registration?: Promise<void>;
  source?: boolean | undefined;
  mode?: Mode | undefined;
  name: string;
  text: string;
  base: string | null;
  scroll: number;
  readScroll: number;
  viewport?: { key: string; x: number; y: number }[];
  caret: number;
  end?: number | undefined;
  direction?: "backward" | "forward" | "none" | undefined;
  missing?: boolean;
  conflict: boolean;
  error?: string | undefined;
  saving?: Promise<void> | undefined;
  timer?: number;
  revision: number;
  pending?: boolean;
}
const demo = import.meta.glob<string>("../notebook/**/*.md", {
  query: "?raw",
  eager: true,
  import: "default",
});
const names = Object.keys(demo).map((k) => k.slice("../notebook/".length));
function previewFolder(): Folder {
  return {
    root: "Notebook",
    files: [
      ...new Set([
        ...names.filter((n) => !localStorage.getItem("hidden:" + n)),
        ...Object.keys(localStorage)
          .filter((k) => k.startsWith("md:"))
          .map((k) => k.slice(3)),
      ]),
    ],
  };
}
function read(root: string, name: string) {
  return native
    ? invoke<string>("read", { root, name })
    : Promise.resolve(
        localStorage.getItem("md:" + name) ??
          (localStorage.getItem("hidden:" + name)
            ? undefined
            : demo["../notebook/" + name]),
      );
}
async function write(
  root: string,
  name: string,
  text: string,
  expected: string | null,
) {
  if (native) {
    await invoke<undefined>("save", { root, name, text, expected });
    return;
  }
  if (((await read(root, name)) ?? null) !== expected)
    throw new Error("conflict");
  localStorage.setItem("md:" + name, text);
}

export function workspace(
  notice: (msg: string) => void,
  display: (d: Draft, live: boolean) => void,
  leaving: (d: Draft) => void,
) {
  const [files, setFiles] = createSignal<string[]>([]);
  const [root, setRoot] = createSignal("");
  const [current, setCurrent] = createSignal<Draft | undefined>(undefined, {
    equals: false,
  });
  const [version, bump] = createSignal(0);
  const [tabs, setTabs] = createSignal<Draft[]>([]);
  // Workspace scope is independent of a document's immutable I/O and metadata base.
  const key = (name: string, dir = root()) => identity({ name, root: dir });
  const absolute = (name: string) =>
    name.startsWith("/") ||
    name.startsWith("untitled:") ||
    (!native && name.startsWith("Notebook/"))
      ? name
      : key(name);
  const prefix = () => (root().endsWith("/") ? root() : root() + "/");
  const token = (d: Draft) =>
    root() && identity(d).startsWith(prefix())
      ? identity(d).slice(prefix().length)
      : identity(d);
  const lookup = (name: string) => drafts.get(absolute(name));
  const quick = () => {
    version();
    return [...new Set([...files(), ...tabs().map(token)])];
  };
  function label(d: Draft) {
    version();
    const parts = identity(d)
      .replace(/^untitled:/, "")
      .split("/");
    const others = tabs()
      .filter((t) => t !== d)
      .map((t) =>
        identity(t)
          .replace(/^untitled:/, "")
          .split("/"),
      );
    for (let n = 1; n < parts.length; n++) {
      const text = parts.slice(-n).join("/");
      if (!others.some((p) => p.slice(-n).join("/") === text)) return text;
    }
    return parts.join("/");
  }
  const title = (ref: string) => {
    const d = lookup(ref);
    return d ? label(d) : ref;
  };
  const external = () => {
    version();
    return tabs()
      .filter((d) => !root() || !identity(d).startsWith(prefix()))
      .map(token);
  };
  const inTree = (d: Draft) => !!root() && identity(d).startsWith(prefix());
  const listDoc = (d: Draft, add: boolean) => {
    if (!inTree(d)) return;
    const name = token(d);
    setFiles((f) =>
      add
        ? [name, ...f.filter((x) => x !== name)]
        : f.filter((x) => x !== name),
    );
  };
  const releasing = new Map<string, Promise<void>>();
  function release(d: Pick<Draft, "root" | "name">) {
    if (!native || !d.root) return;
    const path = identity(d);
    const task = invoke<undefined>("release_document", {
      root: d.root,
      name: d.name,
    })
      .catch((e: unknown) => {
        notice(String(e));
      })
      .finally(() => releasing.delete(path));
    releasing.set(path, task);
    return task;
  }
  async function bind(path: string, newFile = false) {
    if (releasing.has(path)) await releasing.get(path);
    return invoke<Binding>("bind_document", { path, newFile });
  }
  const changed = () => bump((n) => n + 1);
  const drafts = new Map<string, Draft>();
  const dirty = (d: Draft) =>
    d.text !== d.base && !((d.fresh || !d.root) && !d.text);
  let ticket = 0;
  function activate(d: Draft) {
    const old = current();
    if (old === d) return;
    if (old) leaving(old);
    batch(() => {
      drafts.set(key(d.name, d.root), d);
      if (!tabs().includes(d)) setTabs((a) => [...a, d]);
      setCurrent(d);
      if (native) localStorage.setItem("last-document", identity(d));
      else localStorage.setItem("last:" + d.root, d.name);
    });
    display(d, false);
  }
  function draft(
    name: string,
    text: string,
    base: string | null = text,
  ): Draft {
    return {
      name,
      root: root(),
      text,
      base,
      scroll: 0,
      readScroll: 0,
      caret: 0,
      conflict: false,
      revision: 0,
    };
  }
  async function check(d: Draft) {
    const rev = ++d.revision;
    while (d.saving) await d.saving;
    if (rev !== d.revision || drafts.get(key(d.name, d.root)) !== d) return;
    try {
      const text = await read(d.root, d.name);
      if (text === undefined) throw Error("No such file");
      if (rev !== d.revision || drafts.get(key(d.name, d.root)) !== d) return;
      d.missing = false;
      if (d.fresh && !d.text) {
        d.base = "";
        d.fresh = false;
      }
      if (text === d.base) {
        if (d.conflict) {
          d.conflict = false;
          changed();
        }
        return;
      }
      if (text === d.text) {
        d.base = text;
        d.conflict = false;
      } else if (d.pending || dirty(d)) {
        d.conflict = true;
      } else {
        d.base = d.text = text;
        d.error = undefined;
        d.conflict = false;
        if (current() === d) display(d, true);
      }
    } catch (e) {
      if (rev === d.revision) {
        d.conflict = true;
        d.missing = String(e).includes("No such file");
      }
    }
    changed();
  }
  async function mount(doc: Binding, id: number, background = false) {
    const cached = drafts.get(identity(doc));
    if (cached) {
      if (!background && id === ticket) activate(cached);
      return cached;
    }
    try {
      const text = doc.fresh ? "" : await read(doc.root, doc.name);
      if (typeof text !== "string") throw Error("File unavailable");
      const d =
        drafts.get(identity(doc)) ??
        Object.assign(draft(doc.name, text, doc.fresh ? null : text), doc);
      if (!background && id === ticket) activate(d);
      else if (!drafts.has(identity(d))) {
        drafts.set(identity(d), d);
        setTabs((all) => [...all, d]);
      }
      return d;
    } catch (e) {
      if (!drafts.has(identity(doc))) await release(doc);
      throw e;
    }
  }
  async function open(name: string) {
    const id = ++ticket;
    const cached = lookup(name);
    if (cached) {
      activate(cached);
      return;
    }
    try {
      const doc = native
        ? await bind(absolute(name))
        : {
            root: "Notebook",
            name: name.replace(/^Notebook\//, ""),
            fresh: false,
            readonly: false,
          };
      await mount(doc, id);
    } catch (e) {
      notice(String(e));
    }
  }
  function edit(d: Draft, text: string, immediate = false) {
    if (text === d.text || d.readonly) return;
    d.text = text;
    d.fresh = false;
    d.error = undefined;
    changed();
    window.clearTimeout(d.timer);
    if (!d.root) return;
    if (immediate) void save(d);
    else d.timer = window.setTimeout(() => void save(d), 550);
  }
  async function chooseDestination(d: Draft, proposal = d.name) {
    if (picking()) return false;
    const text = d.text;
    setPicking(true);
    try {
      let doc: Binding | null;
      if (native)
        doc = await invoke<Binding | null>("save_as", { name: proposal, text });
      else {
        const name = window.prompt("Save as", proposal);
        if (!name) return false;
        await write("Notebook", name, text, null);
        doc = { root: "Notebook", name, readonly: false, fresh: false };
      }
      if (!doc) return false;
      drafts.delete(identity(d));
      Object.assign(d, doc);
      d.base = text;
      d.error = undefined;
      drafts.set(identity(d), d);
      listDoc(d, true);
      if (current() === d) {
        setCurrent(d);
        localStorage.setItem("last-document", identity(d));
      }
      changed();
      return !dirty(d);
    } catch (e) {
      notice(String(e));
      return false;
    } finally {
      setPicking(false);
    }
  }
  async function save(d: Draft, explicit = false): Promise<boolean> {
    window.clearTimeout(d.timer);
    if (d.registration) await d.registration;
    while (d.saving) await d.saving;
    if (d.conflict) return false;
    if (!d.root) return explicit ? chooseDestination(d) : !dirty(d);
    if (d.readonly && explicit) {
      notice("Read-only file");
      return false;
    }
    if (explicit && d.fresh) d.fresh = false;
    if (!dirty(d)) return true;
    const { text, base, name } = d;
    d.error = undefined;
    d.saving = write(d.root, name, text, base)
      .then(() => {
        d.base = text;
        d.error = undefined;
      })
      .catch((e: unknown) => {
        if (errorMessage(e) === "conflict") d.conflict = true;
        else d.error = String(e);
      })
      .finally(() => {
        d.saving = undefined;
        changed();
      });
    changed();
    await d.saving;
    return !dirty(d) && !d.conflict;
  }
  async function flush() {
    await Promise.all(releasing.values());
    // Saving awaits user interactions; preserve the set of drafts being closed.
    const pendingDrafts = [...drafts.values()];
    for (const d of pendingDrafts) {
      if (!(await save(d, !d.root && dirty(d)))) {
        if (current() !== d) activate(d);
        notice("Save or resolve this draft before closing");
        return false;
      }
    }
    return true;
  }
  function create(
    body = "",
    title = "Untitled",
    ext = ".md",
    persist = !!body,
  ) {
    ++ticket;
    let name = title + ext,
      i = 2;
    while (
      files().some((n) => n.toLowerCase() === name.toLowerCase()) ||
      lookup(name)
    )
      name = title + " " + i++ + ext;
    const d = draft(name, body, null);
    d.fresh = !persist;
    if (isMarkdown(name)) d.mode = "Write";
    if (native && d.root) {
      d.registration = bind(identity(d), true)
        .then((doc) => {
          if (!doc.fresh) {
            d.conflict = true;
            changed();
          }
        })
        .catch((e: unknown) => {
          d.conflict = true;
          notice(String(e));
          changed();
        });
    }
    listDoc(d, true);
    activate(d);
    if (persist) void save(d);
    return d;
  }
  async function recover(keep: boolean) {
    const d = current();
    if (!d) return;
    const mine = d.text,
      ext = d.name.slice(d.name.lastIndexOf("."));
    const filename = required(
      d.name.split("/").pop(),
      'd.name.split("/").pop()',
    ).slice(0, -ext.length);
    try {
      const disk = await read(d.root, d.name);
      if (typeof disk !== "string") throw Error("File unavailable");
      if (current() !== d || d.text !== mine) return;
      d.text = d.base = disk;
      d.conflict = false;
      d.error = undefined;
      if (keep) create(mine, filename + " (local)", ext, true);
      else display(d, true);
      changed();
    } catch {
      if (current() !== d || d.text !== mine) return;
      if (!keep) {
        notice("File unavailable. Save a local copy to continue.");
        return;
      }
      drafts.delete(key(d.name, d.root));
      setTabs((prev) => prev.filter((t) => t !== d));
      listDoc(d, false);
      void release(d);
      create(mine, filename + " (recovered)", ext, true);
    }
  }
  function select(d: Draft) {
    ++ticket;
    activate(d);
  }
  function cycle(step: number) {
    const list = tabs();
    if (!list.length) return;
    select(
      required(
        list[
          (list.indexOf(required(current(), "current()")) +
            step +
            list.length) %
            list.length
        ],
        'list[(list.indexOf(required(current(), "current()")) + step + list.length) % list.length]',
      ),
    );
  }
  type Closed = Pick<
    Draft,
    | "root"
    | "name"
    | "caret"
    | "end"
    | "direction"
    | "scroll"
    | "readScroll"
    | "source"
    | "fresh"
    | "mode"
  >;
  const closed: Closed[] = [];
  function remove(d: Draft, deleted = false) {
    const index = tabs().indexOf(d);
    if (index < 0) return;
    ++ticket;
    d.revision++;
    window.clearTimeout(d.timer);
    drafts.delete(key(d.name, d.root));
    if (!deleted) {
      const {
        root,
        name,
        caret,
        end,
        direction,
        scroll,
        readScroll,
        source,
        fresh,
        mode,
      } = d;
      closed.unshift({
        root,
        name,
        caret,
        end,
        direction,
        scroll,
        readScroll,
        source,
        fresh,
        mode,
      });
      if (closed.length > 32) closed.pop();
    }
    setTabs((prev) => prev.filter((t) => t !== d));
    if (d.fresh || deleted) listDoc(d, false);
    void release(d);
    if (current() === d) {
      const next = tabs()[index] ?? tabs()[index - 1];
      if (next) select(next);
      else {
        setCurrent(undefined);
        localStorage.removeItem("last:" + root());
        changed();
      }
    }
  }
  async function closeTab(d = current(), choice?: "save" | "discard") {
    if (!d) return;
    if (current() === d) leaving(d);
    if (!d.root && dirty(d)) {
      if (picking() || d.pending) return;
      if (choice === "discard") remove(d, true);
      else if (choice === "save" && (await save(d, true)) && !d.pending)
        remove(d);
      return;
    }
    if (d.missing && !dirty(d)) {
      remove(d, true);
      return;
    }
    if (!(await save(d))) {
      select(d);
      notice("Resolve changes before closing");
      return;
    }
    if (!d.pending && !dirty(d)) remove(d);
  }
  async function reopen() {
    const i = closed.findIndex((t) => !drafts.has(identity(t)));
    if (i < 0) {
      notice("No recently closed tabs");
      return;
    }
    const previous = required(closed.splice(i, 1)[0], "closed tab");
    try {
      if (!previous.root) {
        select(Object.assign(draft(previous.name, "", null), previous));
        return;
      }
      const doc = native
        ? await bind(identity(previous), !!previous.fresh)
        : {
            root: previous.root,
            name: previous.name,
            fresh: !!previous.fresh,
            readonly: false,
          };
      const text = doc.fresh ? "" : await read(doc.root, doc.name);
      if (typeof text !== "string") throw Error("No file");
      const tab = Object.assign(
        draft(doc.name, text, doc.fresh ? null : text),
        previous,
        doc,
      );
      listDoc(tab, true);
      select(tab);
    } catch {
      notice("Couldn’t reopen " + previous.name);
    }
  }
  async function prepareDelete(name: string) {
    const tab = lookup(name);
    const path = absolute(name);
    const dir = tab?.root ?? root();
    const filename = tab?.name ?? name;
    const text = tab ? tab.text : await read(dir, filename);
    if (typeof text !== "string") throw Error("File no longer available");
    return { name: filename, dir, tab, text, path };
  }
  type PendingDelete = Awaited<ReturnType<typeof prepareDelete>>;
  async function trash(target: PendingDelete) {
    const { name, dir, tab: d, text, path } = target;
    if (
      drafts.get(path) !== d ||
      (!d && root() !== dir) ||
      (d && identity(d) !== path)
    )
      throw Error("The file changed. Try again.");
    if (d) {
      if (d.text !== text || d.pending)
        throw Error("Contents changed. Review the latest draft first.");
      if (!d.root || d.fresh) {
        remove(d, true);
        return;
      }
      if (!(await save(d)) || d.pending || d.text !== text)
        throw Error("Resolve unsaved changes before deleting this file.");
    }
    let entry: Deleted;
    try {
      entry = await archive(
        dir,
        name,
        text,
        native ? undefined : await read(dir, name),
      );
    } catch (e) {
      if (errorMessage(e) === "conflict") {
        if (d) void check(d);
        throw Error("The file changed on disk. Nothing was deleted.", {
          cause: e,
        });
      }
      throw e;
    }
    if (d) remove(d, true);
    else setFiles((f) => f.filter((x) => x !== name));
    return entry;
  }
  async function restoreDeleted(entry: Deleted, dir = entry.root ?? root()) {
    if (entry.root) dir = entry.root;
    if (drafts.has(key(entry.name, dir))) {
      notice("Name in use. Rename the existing file first.");
      return;
    }
    try {
      if (releasing.has(key(entry.name, dir)))
        await releasing.get(key(entry.name, dir));
      const doc = native
        ? await invoke<Binding>("restore_file", { root: dir, id: entry.id })
        : {
            name: await restore(dir, entry.id),
            root: dir,
            fresh: false,
            readonly: false,
          };
      const d = await mount(doc, ++ticket);
      if (d) listDoc(d, true);
      notice("Restored " + doc.name);
    } catch (e) {
      notice(String(e));
    }
  }
  let chain = Promise.resolve();
  function folder(action = "restore") {
    chain = chain.then(() => processFolder(action));
    return chain;
  }
  const [picking, setPicking] = createSignal(false);
  async function processFolder(action: string) {
    if (action !== "next") setPicking(true);
    try {
      let dir: Folder | null;
      if (native) {
        await Promise.all([
          ...releasing.values(),
          ...tabs().map((d) => d.registration),
        ]);
        const result = await invoke<Change | null>("folder", { action });
        if (!result) return;
        if (result.replace) {
          batch(() => {
            setRoot(result.tree?.root ?? "");
            setFiles(result.tree?.files ?? []);
          });
        }
        const id = ++ticket;
        const wanted = result.restored
          ? localStorage.getItem("last-document")
          : undefined;
        const primary =
          result.documents.find((d) => identity(d) === wanted) ??
          result.documents.at(-1);
        for (const doc of result.documents) {
          try {
            await mount(doc, id, primary !== doc);
          } catch (e) {
            result.errors.push(String(e));
          }
        }
        if (!current() && tabs().length)
          select(required(tabs()[0], "tabs()[0]"));
        if (result.errors.length) notice(result.errors.join(" · "));
        return;
      }
      if (action === "close") {
        setRoot("");
        setFiles([]);
        return;
      } else if (action === "restore") dir = previewFolder();
      else {
        const input = document.createElement("input");
        input.type = "file";
        input.multiple = true;
        input.accept = ".md,.html,.svg,.patch,.diff,.csv,.json";
        if (action === "pick") input.webkitdirectory = true;
        input.onchange = async () => {
          const docs = [...(input.files ?? [])].filter((f) =>
            /\.(md|html|svg|patch|diff|csv|json)$/i.test(f.name),
          );
          if (!docs.length) {
            notice("Choose supported files");
            return;
          }
          for (const f of docs) {
            let name = f.webkitRelativePath || f.name;
            if (files().includes(name)) name = Date.now() + "-" + name;
            localStorage.setItem("md:" + name, await f.text());
            setFiles([...files(), name]);
          }
          await open(required(files().at(-1), "files().at(-1)"));
          notice("Imported into browser preview");
        };
        input.click();
        return;
      }
      if (!dir) return;
      ++ticket;
      setRoot(dir.root);
      setFiles(dir.files);
      const last = localStorage.getItem("last:" + dir.root);
      const selected =
        dir.selected ||
        (last && dir.files.includes(last)
          ? last
          : dir.files.includes("Articles/Retry strategies.md")
            ? "Articles/Retry strategies.md"
            : dir.files[0]);
      if (selected) {
        const cached = drafts.get(key(selected, dir.root));
        if (cached) {
          activate(cached);
          return;
        }
        const text = dir.fresh ? "" : await read(dir.root, selected);
        if (text === undefined) throw Error("File unavailable");
        const d = draft(selected, text, dir.fresh ? null : text);
        d.root = dir.root;
        d.fresh = dir.fresh;
        activate(d);
      } else {
        const old = current();
        if (old) leaving(old);
        setRoot(dir.root);
        setCurrent(undefined);
      }
    } catch (e) {
      notice(String(e));
    } finally {
      setPicking(false);
    }
  }
  let timer: number;
  const pending = new Set<string>();
  async function rename(title: string): Promise<string | undefined> {
    const d = current();
    if (!d) return;
    const ext = d.name.slice(d.name.lastIndexOf("."));
    title = title.trim();
    if (title.toLowerCase().endsWith(ext.toLowerCase()))
      title = title.slice(0, -ext.length).trim();
    if (!title || title.startsWith(".") || /[\\/:\0]/.test(title))
      return "Enter a name without slashes or a leading dot.";
    const name = d.name.slice(0, d.name.lastIndexOf("/") + 1) + title + ext;
    if (!d.root) {
      await chooseDestination(d, name);
      return;
    }
    if (d.registration) await d.registration;
    if (name === d.name) {
      if (d.fresh && !(await save(d, true))) return "Couldn’t save this name.";
      return;
    }
    if (
      drafts.has(key(name, d.root)) ||
      (d.root === root() &&
        files().some((f) => f.toLowerCase() === name.toLowerCase()))
    )
      return "That file already exists.";
    if (!d.fresh && !(await save(d))) return "Resolve changes before renaming.";
    if (current() !== d || d.pending)
      return "The active draft changed. Try again.";
    const old = d.name;
    try {
      if (d.fresh && !native) {
        await write(d.root, name, d.text, null);
        d.fresh = false;
        d.base = d.text;
      } else if (native)
        await invoke("rename_file", {
          root: d.root,
          old,
          name,
          expected: d.base,
        });
      else {
        localStorage.setItem("md:" + name, d.text);
        localStorage.removeItem("md:" + old);
        localStorage.removeItem("hidden:" + name);
        const notes = localStorage.getItem("review:" + old);
        if (notes) {
          localStorage.setItem("review:" + name, notes);
          localStorage.removeItem("review:" + old);
        }
        if (names.includes(old)) localStorage.setItem("hidden:" + old, "1");
      }
      if (d.fresh) {
        d.fresh = false;
        d.base = d.text;
      }
      listDoc(d, false);
      drafts.delete(key(old, d.root));
      d.name = name;
      drafts.set(key(name, d.root), d);
      listDoc(d, true);
      if (current() === d) {
        setCurrent(d);
        if (native) localStorage.setItem("last-document", identity(d));
        else localStorage.setItem("last:" + d.root, name);
      }
      changed();
    } catch (e) {
      return errorMessage(e) === "conflict"
        ? "That file already exists."
        : String(e);
    }
    return undefined;
  }
  const unlisten: (() => void)[] = [];
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    window.clearTimeout(timer);
    unlisten.forEach((f) => {
      f();
    });
    for (const d of drafts.values()) window.clearTimeout(d.timer);
  });
  async function watch() {
    if (!native) return;
    const handlers = await Promise.all([
      listen("watch-error", () => {
        notice("File watcher interrupted. Reopen the folder to resume.");
      }),
      listen("route", () => void folder("next")),
      listen<string>("session-error", (e) => {
        notice("Could not remember session: " + e.payload);
      }),
      listen<string[]>("disk-change", ({ payload }) => {
        for (const path of payload) pending.add(path);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          const paths = [...pending];
          pending.clear();
          for (const [path, d] of drafts)
            if (paths.some((p) => path === p || path.startsWith(p + "/")))
              void check(d);
          const dir = root();
          if (!dir || !paths.some((p) => p.startsWith(prefix()))) return;
          void invoke<string[]>("refresh", { root: dir })
            .then((list) => {
              if (root() !== dir) return;
              const names = [
                ...new Set([
                  ...list,
                  ...tabs()
                    .filter((d) => inTree(d) && d.fresh)
                    .map(token),
                ]),
              ];
              if (names.join("\0") !== files().join("\0")) setFiles(names);
            })
            .catch((e: unknown) => {
              if (dir === root()) notice(String(e));
            });
        }, 35);
      }),
    ]);
    if (disposed) {
      handlers.forEach((f) => {
        f();
      });
      return;
    }
    unlisten.push(...handlers);
    void folder("next");
  }
  return {
    tabs,
    select,
    cycle,
    closeTab,
    reopen,
    prepareDelete,
    trash,
    restoreDeleted,
    deleted: () => deleted(root()),
    lookup,
    external,
    token,
    quick,
    label,
    title,
    files,
    root,
    open,
    edit,
    rename,
    current,
    folder,
    watch,
    create,
    save,
    flush,
    dirty,
    recover,
    version,
    picking,
    drafts,
  };
}
