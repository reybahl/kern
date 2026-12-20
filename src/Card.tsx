import { required } from "./lib/assert";
import { For, Show, createSignal, onMount, onCleanup, untrack } from "solid-js";
import { Copy, Check } from "lucide-solid";
import { escape, rows, type Block } from "./markdown";

import { copy } from "./clipboard";
import style from "./styles/Card.module.css";
const languages: Record<string, string> = {
  ts: "TypeScript",
  typescript: "TypeScript",
  js: "JavaScript",
  javascript: "JavaScript",
  sh: "Shell",
  bash: "Bash",
  rs: "Rust",
  py: "Python",
  diff: "Diff",
  json: "JSON",
  sql: "SQL",
  tsx: "TSX",
  jsx: "JSX",
  css: "CSS",
  html: "HTML",
};
export default function Card(props: {
  block: Block;
  notice: (message: string) => void;
}) {
  const b = untrack(() => props.block),
    lang = b.lang || "text",
    code = required(b.code, "b.code");
  const diff = lang === "diff" || lang === "patch";
  const name =
    languages[lang] ||
    required(lang[0], "lang[0]").toUpperCase() + lang.slice(1);
  const [lines, setLines] = createSignal<string[]>();
  const [copied, setCopied] = createSignal(false);
  const table = rows(code, diff);
  let box!: HTMLElement, timer: number;
  onMount(() => {
    let alive = true;
    let release: (() => void) | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          void import("./highlight")
            .then((module) => {
              if (alive) {
                release = module.retainWorker();
                return module.highlight(b);
              }
              return undefined;
            })
            .then((result) => {
              if (alive) setLines(result);
            })
            .catch(() => {
              // Leave escaped plain text visible if a lazy grammar chunk fails.
              if (alive) setLines(undefined);
            });
        }
      },
      { rootMargin: "480px" },
    );
    observer.observe(box);
    onCleanup(() => {
      alive = false;
      release?.();
      observer.disconnect();
      clearTimeout(timer);
    });
  });
  async function copyCode() {
    try {
      await copy(code);
      setCopied(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      props.notice("Couldn’t access the clipboard");
    }
  }
  return (
    <figure class={style.card} ref={box}>
      <figcaption>
        <span class={style.lang} data-lang={name}>
          {name}
        </span>
        <Show when={b.caption}>
          <span class={style.caption}>{b.caption}</span>
        </Show>
        <button
          title="Copy code"
          aria-label="Copy code"
          onClick={() => void copyCode()}
        >
          {copied() ? <Check size={14} /> : <Copy size={14} />}{" "}
          {copied() ? "Copied" : "Copy"}
        </button>
      </figcaption>
      <pre tabIndex={0}>
        <code>
          <For each={table}>
            {(row, i) => (
              <span class={style.row} data-kind={row.kind}>
                <span class={style.number} aria-hidden="true">
                  {row.n}
                </span>
                <span
                  data-syntax=""
                  // oxlint-disable-next-line solid/no-innerhtml -- The worker escapes token text and the fallback escapes source.
                  innerHTML={lines()?.[i()] || escape(row.line)}
                />
                {"\n"}
              </span>
            )}
          </For>
        </code>
      </pre>
    </figure>
  );
}
