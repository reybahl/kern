import { required } from "../lib/assert";
import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import Card from "../Card";
import { Resize, panelSize } from "../Resize";
import { patches } from "./data";
import css from "./Viewer.module.css";

export default function Diff(p: { text: string; notice: (s: string) => void }) {
  const sections = createMemo(() => patches(p.text));
  const [index, setIndex] = createSignal(0);
  const [width, setWidth] = createSignal(900);
  const panel = panelSize(
    "changed",
    () => Math.round(Math.max(176, Math.min(245, width() * 0.22))),
    () => 128,
    () => Math.max(128, Math.min(400, width() - 324)),
  );
  let host!: HTMLDivElement, list!: HTMLElement, content!: HTMLDivElement;
  let frame = 0,
    lastJump = -1;
  function buttons() {
    return list.querySelectorAll("button");
  }
  function jump(i: number) {
    const count = sections().length;
    if (!count) return;
    const n = setIndex((count + i) % count);
    const row = buttons()[n];
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
    content.children[n]?.scrollIntoView({ block: "start" });
    lastJump = content.scrollTop;
  }
  function track() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (content.scrollTop === lastJump) return;
      lastJump = -1;
      const top = content.getBoundingClientRect().top + 48;
      let n = 0;
      if (
        content.scrollTop > 0 &&
        content.scrollHeight - content.clientHeight - content.scrollTop < 2
      )
        n = Math.max(0, content.children.length - 1);
      else
        for (let i = 0; i < content.children.length; i++) {
          if (
            required(
              content.children[i],
              "content.children[i]",
            ).getBoundingClientRect().top > top
          )
            break;
          n = i;
        }
      if (n !== index()) {
        setIndex(n);
        const el = buttons()[n];
        if (!el) return;
        const rect = el.getBoundingClientRect(),
          bounds = list.getBoundingClientRect();
        if (rect.bottom > bounds.bottom || rect.top < bounds.top)
          el.scrollIntoView({ block: "nearest" });
      }
    });
  }
  onMount(() => {
    const observer = new ResizeObserver(() => {
      setWidth(host.clientWidth);
      track();
    });
    observer.observe(host);
    onCleanup(() => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    });
  });
  return (
    <div
      ref={host}
      class={css.diff}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
        if (
          e.key === "j" ||
          e.key === "k" ||
          (list.contains(e.target) && ["ArrowUp", "ArrowDown"].includes(e.key))
        ) {
          e.preventDefault();
          jump(index() + (["j", "ArrowDown"].includes(e.key) ? 1 : -1));
        }
      }}
    >
      <div class={css.diffRail} style={{ width: panel.value() + "px" }}>
        <nav aria-label="Changed files" ref={list}>
          <h2>Changed files · {sections().length}</h2>
          <For each={sections()}>
            {(s, i) => {
              const split = s.file.lastIndexOf("/");
              return (
                <button
                  aria-current={i() === index() ? "location" : undefined}
                  title={s.file}
                  onClick={() => {
                    jump(i());
                  }}
                >
                  <span>
                    <bdi dir="ltr">{s.file.slice(split + 1)}</bdi>
                  </span>
                  <Show when={split > 0}>
                    <small>
                      <bdi dir="ltr">{s.file.slice(0, split)}</bdi>
                    </small>
                  </Show>
                </button>
              );
            }}
          </For>
        </nav>
        <Resize side="left" label="Resize changed files" panel={panel} />
      </div>
      <div ref={content} class={css.scroll} tabIndex={0} onScroll={track}>
        <For each={sections()}>
          {(s) => (
            <Card
              block={{
                raw: s.code,
                code: s.code,
                lang: "diff",
                html: "",
                caption: s.file,
              }}
              notice={p.notice}
            />
          )}
        </For>
      </div>
    </div>
  );
}
