import { required } from "./lib/assert";
import type { Deleted } from "./trash";
import { editing } from "./format";
import { themes, paintTheme, savedTheme } from "./lib/themes";
import { createMemo, createSignal, For, Show, onMount } from "solid-js";
import {
  Search,
  FileText,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
  Check,
  Command,
  X,
} from "lucide-solid";
import { shortcuts, score, templates, modes } from "./actions";
import css from "./styles/Palette.module.css";
export function Palette(p: {
  type: string;
  hasFile: boolean;
  folder: boolean;
  feedback: boolean;
  theme: string;
  deleted: Deleted[];
  artifact: boolean;
  writing: boolean;
  files: string[];
  run: (action: string) => void;
  close: () => void;
  selected: string[];
}) {
  const [query, setQuery] = createSignal(""),
    [index, setIndex] = createSignal(0);
  let dialog!: HTMLDialogElement,
    field!: HTMLInputElement,
    results!: HTMLDivElement;
  const title: Record<string, string> = {
    trash: "Restore deleted file",
    themes: "Switch Theme",
    files: "Quick open",
    commands: "Search commands and files",
    copy: "Copy as",
    templates: "New from template",
    keys: "Keyboard shortcuts",
    settings: "Preferences",
  };
  const search = () => ["commands", "files"].includes(p.type);
  const items = createMemo(() => {
    const list: Record<string, string> = {};
    const excluded = new Set<string>();
    const prefs = {
      themes: "Switch Theme",
      theme: "Toggle light / dark",
      serif: "Serif prose",
      sans: "Sans-serif prose",
      focus: "Focus mode",
      outline: "Show outline",
      sidebar: "Show sidebar",
    };
    if (p.type === "themes") {
      list["theme:system"] = "System";
      for (const t of themes) list["theme:" + t.id] = t.label;
    }
    if (p.type === "trash")
      for (const [i, entry] of p.deleted.entries())
        list["restore:" + i] = entry.root
          ? entry.root + "/" + entry.name
          : entry.name;
    if (p.type === "commands") {
      list["trash"] = "Restore deleted file…";
      if (p.folder) list["close-folder"] = "Close Folder";
      list["install"] = "Install kern CLI";
      if (p.feedback) list["feedback"] = "Copy Comments as Agent Feedback";
    }
    if (p.type === "templates")
      for (const key of Object.keys(templates)) list["template:" + key] = key;
    if (p.type === "commands" || p.type === "copy")
      for (const key of ["Rich Text", "HTML", "Markdown"])
        list["export:" + key] = p.type === "copy" ? key : "Copy as " + key;
    if (p.type === "commands" || p.type === "settings")
      Object.assign(list, prefs);
    if (p.type === "commands" && p.writing)
      for (const [key, [label]] of Object.entries(editing)) list[key] = label;
    if (p.type === "commands" || p.type === "keys")
      for (const [key, [label]] of Object.entries(shortcuts)) list[key] = label;
    if (p.type === "commands")
      for (const key of modes)
        list["mode:" + key] =
          key === "Read"
            ? "Read · Live agent plan"
            : key === "Split"
              ? "Split preview"
              : "Write · Editor";
    if (p.artifact && p.type === "commands") {
      for (const id of [
        "comment",
        "focus",
        "feedback",
        "outline",
        "serif",
        "sans",
        "mode:Write",
        "mode:Split",
        "mode:Read",
        "export:Rich Text",
        "export:HTML",
        "export:Markdown",
      ])
        excluded.add(id);
      list["mode"] = "Toggle Preview / Source";
      list["copy"] = "Copy source";
    }
    if (!p.hasFile && p.type === "commands") {
      for (const action of [
        "delete",
        "close",
        "prev",
        "next",
        "save",
        "rename",
        "copy",
        "mode",
        "outline",
        "focus",
        "comment",
        "feedback",
      ])
        excluded.add(action);
      for (const key in list)
        if (key.startsWith("export:") || key.startsWith("mode:"))
          excluded.add(key);
    }
    if (search()) for (const name of p.files) list["open:" + name] = name;
    if (p.type === "keys")
      return [
        ...Object.entries({ ...shortcuts, ...editing }).map(
          ([key, [label, hint]]) => ({
            key,
            label,
            hint,
          }),
        ),
        { key: "indent", label: "Indent / outdent", hint: "Tab / ⇧Tab" },
        { key: "move", label: "Move lines", hint: "⌥↑ / ⌥↓" },
      ];
    return Object.entries(list)
      .filter(([key]) => !excluded.has(key))
      .map(([key, label]) => ({
        key,
        label,
        hint: shortcuts[key]?.[1] ?? editing[key]?.[1],
        score: (() => {
          const match = score(label, query());
          if (match < 0 || !query().trim()) return match;
          const s = label.toLowerCase(),
            q = query().trim().toLowerCase();
          return (
            match +
            (s === q
              ? 110
              : s.startsWith(q)
                ? 34
                : s.split(" ").includes(q)
                  ? 14
                  : 0) +
            (key === "close" ? 5 : 0)
          );
        })(),
      }))
      .filter((i) => i.score >= 0)
      .sort((a, b) => b.score - a.score);
  });
  function select(i: number) {
    setIndex(i);
    if (p.type === "themes") {
      document.documentElement.dataset["preview"] = "";
      paintTheme(required(items()[i], "items()[i]").key.slice(6));
    }
  }
  function move(next: number) {
    const count = items().length;
    if (!count) return;
    select((next + count) % count);
    results.children[index()]?.scrollIntoView({ block: "nearest" });
  }
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      p.close();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const close = dialog.querySelector<HTMLButtonElement>("header button");
      const target = field || results;
      if (document.activeElement === target) close?.focus();
      else target.focus();
      return;
    }
    if (p.type === "keys") return;
    if (e.isComposing) return;
    if (e.key === "Enter" && e.target instanceof HTMLButtonElement) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const item = items()[index()];
      if (item) p.run(item.key);
    }
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      move(index() + (e.key === "ArrowDown" ? 1 : -1));
    }
  }
  onMount(() => {
    if (p.type === "themes")
      setIndex(items().findIndex((t) => t.key === "theme:" + savedTheme()));
    dialog.showModal();
    (field || results).focus();
    if (p.type === "themes")
      results.children[index()]?.scrollIntoView({ block: "nearest" });
  });
  return (
    <dialog
      ref={dialog}
      class={css.palette}
      data-panel={p.type}
      aria-label={title[p.type]}
      onKeyDown={keys}
      onClick={(e) => {
        if (e.target === dialog) p.close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        p.close();
      }}
    >
      <div>
        <header>
          {search() ? (
            <>
              <Search size={18} />
              <input
                aria-label={title[p.type]}
                ref={field}
                placeholder={title[p.type] + "…"}
                value={query()}
                onInput={(e) => {
                  setQuery(e.currentTarget.value);
                  setIndex(0);
                  results.scrollTop = 0;
                }}
              />
            </>
          ) : (
            <strong>{title[p.type]}</strong>
          )}
          <button
            title="Close"
            aria-label="Close"
            onClick={() => {
              p.close();
            }}
          >
            <X size={16} />
          </button>
        </header>
        <div
          ref={results}
          class={css.list}
          tabIndex={-1}
          role="listbox"
          aria-label={title[p.type]}
        >
          <For
            each={items()}
            fallback={
              <p>
                {p.type === "trash"
                  ? "Trash is empty for this folder."
                  : `No results for “${query()}”`}
              </p>
            }
          >
            {(item, i) => (
              <button
                role="option"
                tabIndex={-1}
                disabled={p.type === "keys"}
                aria-selected={index() === i() && p.type !== "keys"}
                onMouseMove={() => {
                  if (i() !== index()) select(i());
                }}
                onClick={() => {
                  p.run(item.key);
                }}
              >
                <Show when={search()}>
                  {item.key.startsWith("open:") ? (
                    <FileText size={16} />
                  ) : (
                    <Command size={15} />
                  )}
                </Show>
                <Show when={p.type === "themes"}>
                  {(() => {
                    const t = themes.find((t) => t.id === item.key.slice(6));
                    return (
                      <i
                        style={{
                          background:
                            t?.swatch ??
                            "linear-gradient(90deg,#faf9f5 50%,#141413 50%)",
                          color: t?.accent,
                          "box-shadow": "inset 0 0 0 1px #8886",
                          "border-radius": "6px",
                          width: "24px",
                          height: "21px",
                          font: "bold 16px var(--serif)",
                        }}
                      >
                        {t ? "A" : ""}
                      </i>
                    );
                  })()}
                </Show>
                <span
                  title={item.label}
                  classList={{ [css.path]: item.label.startsWith("/") }}
                >
                  <bdi dir="auto">{item.label.replace(/^untitled:/, "")}</bdi>
                </span>
                <Show when={p.selected.includes(item.key)}>
                  <Check size={16} />
                </Show>
                <kbd>
                  {item.key === "themes"
                    ? p.theme
                    : p.type === "trash"
                      ? new Date(
                          required(p.deleted[i()], "p.deleted[i()]").time,
                        ).toLocaleString()
                      : item.hint}
                </kbd>
              </button>
            )}
          </For>
        </div>
        <Show when={p.type !== "keys"}>
          <footer>
            <ArrowUp />
            <ArrowDown /> Navigate <CornerDownLeft /> Select <kbd>esc</kbd>{" "}
            Close
          </footer>
        </Show>
      </div>
    </dialog>
  );
}
