import { required } from "./lib/assert";
import { createMemo, createSignal, onCleanup, type Accessor } from "solid-js";

export function panelSize(
  key: string,
  initial: Accessor<number>,
  min: Accessor<number>,
  max: Accessor<number>,
  scale: Accessor<number> = () => 1,
) {
  const storage = "layout:" + key;
  const [preference, setPreference] = createSignal(
    Number(localStorage.getItem(storage)) || undefined,
  );
  const limit = (value: number) => Math.max(min(), Math.min(max(), value));
  const value = createMemo(() =>
    Math.round(
      limit(
        preference() !== undefined
          ? required(preference(), "preference()") * scale()
          : initial(),
      ),
    ),
  );
  function change(next: number) {
    setPreference(Math.round(limit(next)) / scale());
  }
  function commit() {
    if (preference() === undefined) localStorage.removeItem(storage);
    else localStorage.setItem(storage, String(preference()));
  }
  function reset() {
    setPreference(undefined);
    commit();
  }
  return { value, min, max, change, preference, setPreference, reset, commit };
}
export type Panel = ReturnType<typeof panelSize>;
type Side = "left" | "right" | "bottom";
export function Resize(p: {
  label: string;
  side: Side;
  panel: Panel;
  extra?: string;
}) {
  let drag:
    | {
        id: number;
        start: number;
        size: number;
        old: number | undefined;
        target: HTMLElement;
        panel: Panel;
        side: Side;
        delta: number;
      }
    | undefined;
  let frame = 0;
  const axis = () => (p.side === "bottom" ? "horizontal" : "vertical");
  function apply() {
    frame = 0;
    if (drag)
      drag.panel.change(
        drag.size + drag.delta * (drag.side === "left" ? 1 : -1),
      );
  }
  function cancel(e: KeyboardEvent) {
    if (e.key !== "Escape" || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    finish(true);
  }
  function finish(rollback = false) {
    if (!drag) return;
    cancelAnimationFrame(frame);
    frame = 0;
    if (rollback) drag.panel.setPreference(drag.old);
    else {
      apply();
      drag.panel.commit();
    }
    const { id, target } = drag;
    drag = undefined;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    window.removeEventListener("keydown", cancel, true);
    delete document.documentElement.dataset["resizing"];
  }
  onCleanup(() => {
    finish(true);
  });
  function move(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    drag.delta = (drag.side === "bottom" ? e.clientY : e.clientX) - drag.start;
    if (!frame) frame = requestAnimationFrame(apply);
  }
  function start(e: PointerEvent) {
    if (e.button !== 0 || drag || document.documentElement.dataset["resizing"])
      return;
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    window.addEventListener("keydown", cancel, true);
    drag = {
      target,
      id: e.pointerId,
      start: p.side === "bottom" ? e.clientY : e.clientX,
      size: p.panel.value(),
      panel: p.panel,
      old: p.panel.preference(),
      side: p.side,
      delta: 0,
    };
    document.documentElement.dataset["resizing"] = axis();
  }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape" && drag) {
      finish(true);
      e.preventDefault();
      return;
    }
    const down = p.side === "bottom" ? "ArrowDown" : "ArrowRight",
      up = p.side === "bottom" ? "ArrowUp" : "ArrowLeft";
    if (![up, down, "Home", "End", "Enter"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Enter") {
      p.panel.reset();
      return;
    }
    const delta =
      (e.key === down ? 1 : -1) *
      (p.side === "left" ? 1 : -1) *
      (e.altKey ? 1 : e.shiftKey ? 32 : 8);
    p.panel.change(
      e.key === "Home"
        ? p.panel.min()
        : e.key === "End"
          ? p.panel.max()
          : p.panel.value() + delta,
    );
    p.panel.commit();
  }
  return (
    <div
      class={"resize " + (p.extra ?? "")}
      data-side={p.side}
      role="separator"
      aria-label={p.label}
      aria-orientation={axis()}
      aria-valuemin={Math.round(p.panel.min())}
      aria-valuemax={Math.round(p.panel.max())}
      aria-valuenow={p.panel.value()}
      aria-valuetext={p.panel.value() + " pixels"}
      title={p.label + " · Drag or use arrow keys · Double-click to reset"}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={(e) => {
        move(e);
        finish();
      }}
      onPointerCancel={() => {
        finish(true);
      }}
      onLostPointerCapture={() => {
        finish();
      }}
      onDblClick={() => {
        p.panel.reset();
      }}
      onKeyDown={key}
    />
  );
}
