import {
  createSelector,
  createEffect,
  For,
  Show,
  onCleanup,
  untrack,
} from "solid-js";
import { X } from "lucide-solid";
import type { Draft, workspace } from "./workspace";

import css from "./styles/Tabs.module.css";
export function Tabs(p: {
  ws: ReturnType<typeof workspace>;
  close: (d: Draft) => void;
  focus: () => void;
}) {
  const ws = untrack(() => p.ws),
    selected = createSelector(ws.current);
  let bar!: HTMLElement,
    frame = 0;
  onCleanup(() => {
    cancelAnimationFrame(frame);
  });
  createEffect(() => {
    const d = ws.current(),
      many = ws.tabs().length > 1;
    if (many && d && !frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        const selected = bar?.querySelector<HTMLElement>(
          "[aria-selected=true]",
        )?.parentElement;
        if (!selected) return;
        if (
          selected.offsetLeft < bar.scrollLeft ||
          selected.offsetLeft + selected.offsetWidth >
            bar.scrollLeft + bar.clientWidth
        )
          selected.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
  });
  return (
    <Show when={ws.tabs().length > 1}>
      <nav class={css.tabs} role="tablist" ref={bar} aria-label="Open tabs">
        <For each={ws.tabs()}>
          {(d) => {
            const label = () => {
              ws.version();
              return ws.label(d);
            };
            return (
              <div
                class={css.tab}
                classList={{ [css.active]: selected(d) }}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    p.close(d);
                  }
                }}
              >
                <button
                  role="tab"
                  aria-selected={selected(d)}
                  title={d.root + "/" + (ws.version(), d.name)}
                  onClick={() => {
                    if (selected(d)) p.focus();
                    else ws.select(d);
                  }}
                >
                  {label()}
                  <span>
                    {(() => {
                      ws.version();
                      return d.conflict ? "!" : ws.dirty(d) ? "•" : "";
                    })()}
                  </span>
                </button>
                <button
                  aria-label={"Close " + label()}
                  onClick={() => {
                    p.close(d);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            );
          }}
        </For>
      </nav>
    </Show>
  );
}
