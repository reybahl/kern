import type { Draft } from "./workspace";
import type { Range, Replacement } from "./format";
interface Step {
  at: number;
  removed: string;
  inserted: string;
  before: Range;
  after: Range;
  time: number;
  group: string;
}
interface Stack {
  past: Step[];
  future: Step[];
}
const stacks = new WeakMap<Draft, Stack>();
export function resetHistory(d: Draft) {
  stacks.delete(d);
}
// Capture compact, reversible changes on the deferred flush. Never retain full
// document snapshots per keystroke or share a WebKit undo manager across files.
export function record(
  d: Draft,
  next: string,
  before: Range | undefined,
  after: Range,
  group: string,
) {
  const prev = d.text.replaceAll("\r\n", "\n");
  if (prev === next) return;
  let at = 0;
  const end = Math.min(prev.length, next.length);
  while (at < end && prev.charCodeAt(at) === next.charCodeAt(at)) at++;
  let tail = 0;
  while (
    tail < end - at &&
    prev.charCodeAt(prev.length - 1 - tail) ===
      next.charCodeAt(next.length - 1 - tail)
  )
    tail++;
  const removed = prev.slice(at, prev.length - tail),
    inserted = next.slice(at, next.length - tail);
  const stack = stacks.get(d) ?? { past: [], future: [] };
  stacks.set(d, stack);
  stack.future.length = 0;
  const last = stack.past.at(-1),
    time = performance.now();
  const initial = before ?? {
    start: at,
    end: at + removed.length,
    direction: "none",
  };
  if (
    last &&
    time - last.time < 750 &&
    group === "insertText" &&
    last.group === group &&
    last.after.end === initial.start &&
    initial.start === initial.end &&
    !removed &&
    !last.removed &&
    last.at + last.inserted.length === at &&
    !inserted.includes("\n")
  ) {
    last.inserted += inserted;
    last.time = time;
    last.after = after;
  } else {
    stack.past.push({
      at,
      removed,
      inserted,
      before: initial,
      after,
      time,
      group,
    });
    let size = 0;
    for (let i = stack.past.length - 1; i >= 0; i--) {
      const s = required(stack.past[i], "history entry");
      size += s.removed.length + s.inserted.length;
      if (
        stack.past.length - i > 150 ||
        (size > 1_000_000 && i !== stack.past.length - 1)
      ) {
        stack.past.splice(0, i + 1);
        break;
      }
    }
  }
}
export function historyEdit(d: Draft, redo: boolean): Replacement | undefined {
  const stack = stacks.get(d);
  if (!stack) return;
  const [from, to] = redo
    ? [stack.future, stack.past]
    : [stack.past, stack.future];
  const s = from.pop();
  if (!s) return;
  to.push(s);
  s.group = "";
  return {
    from: s.at,
    to: s.at + (redo ? s.removed : s.inserted).length,
    value: redo ? s.inserted : s.removed,
    selection: redo ? s.after : s.before,
  };
}
import { required } from "./lib/assert";
