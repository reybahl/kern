import { required } from "../lib/assert";
import { createMemo, createSignal, For, onCleanup, onMount } from "solid-js";
import { parseCsv } from "./data";
import css from "./Viewer.module.css";
export default function Csv(p: { text: string }) {
  const rows = createMemo(() => parseCsv(p.text));
  const cols = createMemo(() =>
    Array.from(
      { length: rows().reduce((n, r) => Math.max(n, r.length), 0) },
      (_, i) => i,
    ),
  );
  const [y, setY] = createSignal(0),
    [height, setHeight] = createSignal(800);
  const start = createMemo(() =>
    Math.max(
      1,
      Math.min(
        rows().length - Math.ceil(height() / 34),
        Math.floor(y() / 34) - 10,
      ),
    ),
  );
  const end = createMemo(() =>
    Math.min(rows().length, start() + Math.ceil(height() / 34) + 24),
  );
  const visible = createMemo(() => rows().slice(start(), end()));
  let scroller!: HTMLDivElement;
  onMount(() => {
    const ro = new ResizeObserver(() => setHeight(scroller.clientHeight));
    ro.observe(scroller);
    onCleanup(() => {
      ro.disconnect();
    });
  });
  return (
    <div
      ref={scroller}
      class={css.scroll}
      tabIndex={0}
      onScroll={() => setY(scroller.scrollTop)}
    >
      <table
        class={css.table}
        aria-rowcount={rows().length}
        style={{ "min-width": cols().length * 156 + 52 + "px" }}
      >
        <thead>
          <tr aria-rowindex={1}>
            <th>#</th>
            <For each={cols()}>
              {(i) => <th>{rows()[0]?.[i] || "Column " + (i + 1)}</th>}
            </For>
          </tr>
        </thead>
        <tbody>
          <tr
            aria-hidden="true"
            style={{ height: (start() - 1) * 34 + "px" }}
          />
          <For each={visible()}>
            {(row, index) => (
              <tr
                aria-rowindex={index() + start() + 1}
                classList={{ [css.stripe]: (index() + start()) % 2 === 0 }}
              >
                <th>{index() + start()}</th>
                <For each={cols()}>
                  {(i) => (
                    <td
                      classList={{
                        [css.number]:
                          /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(
                            required(row[i], "row[i]")?.trim(),
                          ),
                      }}
                      title={row[i]}
                    >
                      {row[i]}
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
          <tr
            aria-hidden="true"
            style={{ height: (rows().length - end()) * 34 + "px" }}
          />
        </tbody>
      </table>
    </div>
  );
}
