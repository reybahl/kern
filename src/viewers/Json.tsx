import { createSignal, createMemo, For, Show, untrack } from "solid-js";
import { Copy, Link, ChevronRight, Search } from "lucide-solid";
import { copy } from "../clipboard";
import { parseJson } from "../lib/json";
import css from "./Viewer.module.css";
interface Entry {
  key: string;
  path: string;
  value: unknown;
}
export default function Json(p: { text: string; notice: (s: string) => void }) {
  const [query, setQuery] = createSignal("");
  const parsed = createMemo(() => {
    try {
      return { value: parseJson(p.text) };
    } catch (e) {
      return { error: String(e) };
    }
  });
  const expanded = new Set(["$"]);
  const object = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object";
  function entries(e: Entry) {
    return object(e.value)
      ? Object.entries(e.value).map(([key, value]) => ({
          key,
          value,
          path:
            e.path +
            (Array.isArray(e.value)
              ? "[" + key + "]"
              : /^[A-Za-z_$][\w$]*$/.test(key)
                ? "." + key
                : "[" + JSON.stringify(key) + "]"),
        }))
      : [];
  }
  const roots = createMemo(() => {
    const base = { value: parsed().value, key: "Root", path: "$" };
    const search = query().trim().toLowerCase();
    if (!search) return [base];
    const matches: Entry[] = [];
    function visit(row: Entry) {
      if (matches.length >= 500) return;
      if (
        (row.key + " " + (object(row.value) ? "" : String(row.value)))
          .toLowerCase()
          .includes(search)
      )
        matches.push(row);
      for (const child of entries(row)) visit(child);
    }
    visit(base);
    return matches;
  });
  function Node(props: { entry: Entry; depth: number }) {
    const e = untrack(() => props.entry);
    const group = object(e.value);
    const [open, setOpen] = createSignal(expanded.has(e.path));
    function toggle() {
      if (setOpen(!open())) expanded.add(e.path);
      else expanded.delete(e.path);
    }
    function send(path = false) {
      void copy(path ? e.path : JSON.stringify(e.value, null, 2))
        .then(() => {
          p.notice(path ? "Path copied" : "Value copied");
        })
        .catch(() => {
          p.notice("Couldn’t access clipboard");
        });
    }
    return (
      <>
        <div
          class={css.node}
          style={{
            "padding-left": "min(32%, " + (18 + props.depth * 18) + "px)",
          }}
        >
          <button
            title={e.path}
            aria-expanded={group ? open() : undefined}
            onClick={() => {
              if (group) toggle();
              else send();
            }}
          >
            <Show when={group}>
              <ChevronRight size={13} />
            </Show>
            {query() && !props.depth ? e.path : e.key}
          </button>
          <button
            class={css.value}
            onClick={() => {
              send();
            }}
            title="Copy value"
          >
            {group
              ? (Array.isArray(e.value) ? "Array" : "Object") +
                " · " +
                Object.keys(e.value as object).length
              : JSON.stringify(e.value)}
          </button>
          <button
            title="Copy path"
            onClick={() => {
              send(true);
            }}
          >
            <Link size={13} />
          </button>
          <button
            title="Copy value"
            onClick={() => {
              send();
            }}
          >
            <Copy size={13} />
          </button>
        </div>
        <Show when={group && open()}>
          <For each={entries(e)}>
            {(child) => <Node entry={child} depth={props.depth + 1} />}
          </For>
        </Show>
      </>
    );
  }
  return (
    <div class={css.scroll} tabIndex={0}>
      <label class={css.search}>
        <Search size={16} />
        <input
          type="search"
          aria-label="Find keys and values"
          placeholder="Find keys and values"
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <Show when={query()}>
          {roots().length}
          {roots().length === 500 ? "+" : ""} matches
        </Show>
      </label>
      <Show when={!parsed().error} fallback={<p>{parsed().error}</p>}>
        <For each={roots()}>{(e) => <Node entry={e} depth={0} />}</For>
      </Show>
    </div>
  );
}
