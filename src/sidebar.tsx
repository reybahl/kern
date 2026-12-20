import { required } from "./lib/assert";
import { Resize, type Panel } from "./Resize";
import { Mark } from "./Mark";
import {
  createEffect,
  on,
  onCleanup,
  For,
  Show,
  createMemo,
  createSignal,
} from "solid-js";
import {
  Folder,
  FolderOpen,
  ChevronDown,
  FileText,
  ListChecks,
  Trash2,
  Search,
  SquarePen,
  Settings2,
  PanelLeft,
  Command,
  ChevronsUpDown,
  X,
} from "lucide-solid";
import css from "./styles/Sidebar.module.css";
export function base(name: string) {
  return name.split("/").at(-1) ?? "";
}
interface Tree {
  folders: Map<string, Tree>;
  files: string[];
}
function tree(names: string[]) {
  const root: Tree = { folders: new Map(), files: [] };
  for (const name of names) {
    let node = root;
    for (const dir of name.split("/").slice(0, -1)) {
      if (!node.folders.has(dir))
        node.folders.set(dir, { folders: new Map(), files: [] });
      node = required(node.folders.get(dir), "node.folders.get(dir)");
    }
    node.files.push(name);
  }
  return root;
}
export function Sidebar(p: {
  panel: Panel;
  theme: string;
  files: string[];
  active: string;
  external: string[];
  title: (ref: string) => string;
  root: string;
  open: (n: string) => void;
  run: (action: string) => void;
  status: (n: string) => string;
  remove: (n: string) => void;
}) {
  const structure = createMemo(() => tree(p.files));
  const [hidden, setHidden] = createSignal(new Set<string>());
  let nav!: HTMLElement,
    frame = 0;
  createEffect(
    on(
      () => [p.active, p.root, p.files],
      () => {
        if (!p.active) return;
        setHidden((prev) => {
          if (!prev.size) return prev;
          return new Set([...prev].filter((dir) => !p.active.startsWith(dir)));
        });
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const active = nav.querySelector<HTMLElement>(
            '[aria-current="page"]',
          );
          if (!active) return;
          const a = active.getBoundingClientRect(),
            b = nav.getBoundingClientRect();
          if (a.top < b.top || a.bottom > b.bottom)
            active.scrollIntoView({ block: "nearest" });
        });
      },
    ),
  );
  onCleanup(() => {
    cancelAnimationFrame(frame);
  });
  function toggle(dir: string) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  }
  function Branch(props: { node: Tree; path: string; level: number }) {
    return (
      <>
        <For each={[...props.node.folders]}>
          {([label, node]) => {
            const path = props.path + label + "/";
            return (
              <div class={css.folder}>
                <button
                  aria-expanded={!hidden().has(path)}
                  onClick={() => {
                    toggle(path);
                  }}
                >
                  <ChevronDown class={css.chevron} size={13} />
                  <Folder size={16} />
                  <span title={label}>{label}</span>
                </button>
                <Show when={!hidden().has(path)}>
                  <div
                    class={css.children}
                    style={{
                      "padding-left":
                        props.level === 0
                          ? "16px"
                          : props.level < 5
                            ? "9px"
                            : "0",
                    }}
                  >
                    <Branch node={node} path={path} level={props.level + 1} />
                  </div>
                </Show>
              </div>
            );
          }}
        </For>
        <For each={props.node.files}>
          {(name) => (
            <div class={css.fileRow}>
              <button
                class={css.file}
                title={name}
                aria-current={p.active === name ? "page" : undefined}
                onClick={() => {
                  p.open(name);
                }}
              >
                {name.startsWith("Plans/") ? (
                  <ListChecks size={16} />
                ) : (
                  <FileText size={15} />
                )}
                <span>
                  {base(name).slice(0, base(name).lastIndexOf("."))}
                  <span class={css.ext}>
                    {base(name).slice(base(name).lastIndexOf("."))}
                  </span>
                </span>
                {p.status(name)}
              </button>
              <button
                class={css.remove}
                aria-label={"Delete " + name}
                title="Delete file…"
                onClick={() => {
                  p.remove(name);
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </For>
      </>
    );
  }
  return (
    <aside
      class={css.sidebar}
      aria-label="File sidebar"
      style={{ width: p.panel.value() + "px" }}
    >
      <Resize side="left" panel={p.panel} label="Resize file sidebar" />
      <div class={css.brand}>
        <Mark size={26} />
        Kern
        <button
          title="Toggle sidebar  ⌘\"
          aria-label="Toggle sidebar"
          onClick={() => {
            p.run("sidebar");
          }}
        >
          <PanelLeft size={17} />
        </button>
      </div>
      <div class={css.actions}>
        <button
          onClick={() => {
            p.run("files");
          }}
        >
          <Search />
          Quick open<kbd>⌘ P</kbd>
        </button>
        <button
          onClick={() => {
            p.run("new");
          }}
        >
          <SquarePen />
          New draft<kbd>⌘ N</kbd>
        </button>
      </div>
      <div class={css.label}>
        <span title={p.root}>{base(p.root) || "Open Editors"}</span>
        <Show when={p.root}>
          <button
            title="Close Folder"
            aria-label="Close Folder"
            onClick={() => {
              p.run("close-folder");
            }}
          >
            <X size={14} />
          </button>
        </Show>
        <button
          title="Open folder  ⌥⌘O"
          aria-label="Open folder"
          onClick={() => {
            p.run("pick");
          }}
        >
          <FolderOpen size={16} />
        </button>
      </div>
      <nav ref={nav} aria-label="Files" class={css.tree}>
        <Show
          when={p.files.length || p.external.length}
          fallback={
            <div class={css.empty}>
              {p.root
                ? "This folder has no supported files."
                : "No files open."}
            </div>
          }
        >
          <Show when={structure()} keyed>
            {(node) => <Branch node={node} path="" level={0} />}
          </Show>
          <Show when={p.root && p.external.length}>
            <div class={css.label}>Open Editors</div>
          </Show>
          <For each={p.external}>
            {(ref) => (
              <div class={css.fileRow}>
                <button
                  class={css.file}
                  title={ref}
                  aria-current={ref === p.active ? "page" : undefined}
                  onClick={() => {
                    p.open(ref);
                  }}
                >
                  <FileText size={15} />
                  <span>{p.title(ref)}</span>
                  {p.status(ref)}
                </button>
                <button
                  class={css.remove}
                  title="Delete file…"
                  aria-label={"Delete " + ref}
                  onClick={() => {
                    p.remove(ref);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </For>
        </Show>
      </nav>
      <div class={css.foot}>
        <button
          title="Switch theme"
          onClick={() => {
            p.run("themes");
          }}
        >
          <i class={css.dot} />
          {p.theme}
          <ChevronsUpDown size={13} style={{ "margin-left": "auto" }} />
        </button>
        <button
          onClick={() => {
            p.run("commands");
          }}
        >
          <Command size={16} />
          Commands<kbd>⌘ K</kbd>
        </button>
        <button
          onClick={() => {
            p.run("settings");
          }}
        >
          <Settings2 size={16} />
          Preferences<kbd>⌘ ,</kbd>
        </button>
      </div>
    </aside>
  );
}
