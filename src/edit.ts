import { nativeEdit } from "./lib/browser";
import { required } from "./lib/assert";
export function editKey(e: KeyboardEvent, el: HTMLTextAreaElement) {
  if (e.isComposing || e.metaKey || e.ctrlKey) return;
  if (
    ![
      " ",
      "Tab",
      "Enter",
      "Backspace",
      "ArrowUp",
      "ArrowDown",
      "(",
      ")",
      "[",
      "]",
      "{",
      "}",
      "*",
      "`",
      '"',
    ].includes(e.key)
  )
    return;
  if (!e.altKey && e.key.startsWith("Arrow")) return;
  const { value, selectionStart: a, selectionEnd: b } = el;
  const start = a ? value.lastIndexOf("\n", a - 1) + 1 : 0;
  if (e.key === " ") {
    if (a !== b || value[a] !== "*" || !/^\s*\*$/.test(value.slice(start, a)))
      return;
    e.preventDefault();
    el.setSelectionRange(a, a + 1);
    nativeEdit("insertText", " ");
    return;
  }
  const end = value.indexOf("\n", b > a && value[b - 1] === "\n" ? b - 1 : b);
  const stop = end === -1 ? value.length : end;
  const line = value.slice(start, stop);
  const replace = (
    from: number,
    to: number,
    text: string,
    head: number,
    tail = head,
  ) => {
    e.preventDefault();
    el.setSelectionRange(from, to);
    if (!nativeEdit(text ? "insertText" : "delete", text)) {
      el.setRangeText(text, from, to, "end");
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
    el.setSelectionRange(head, tail);
  };
  if (e.altKey) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const up = e.key === "ArrowUp";
    if (up && start > 0) {
      const prev = start > 1 ? value.lastIndexOf("\n", start - 2) + 1 : 0;
      const delta = start - prev;
      replace(
        prev,
        stop,
        line + "\n" + value.slice(prev, start - 1),
        a - delta,
        b - delta,
      );
    } else if (!up && stop < value.length) {
      const next = value.indexOf("\n", stop + 1);
      const bottom = next < 0 ? value.length : next;
      const delta = bottom - stop;
      replace(
        start,
        bottom,
        value.slice(stop + 1, bottom) + "\n" + line,
        a + delta,
        b + delta,
      );
    }
    return;
  }
  if (e.key === "Tab") {
    const lines = line.split("\n");
    const out = lines.map((s) =>
      e.shiftKey ? s.replace(/^( {1,2}|\t)/, "") : "  " + s,
    );
    const diff =
        required(out[0], "out[0]").length -
        required(lines[0], "lines[0]").length,
      block = out.join("\n");
    replace(
      start,
      stop,
      block,
      Math.max(start, a + diff),
      Math.max(start, b + block.length - line.length),
    );
    return;
  }
  if (e.key === "Enter" && !e.shiftKey) {
    const prefix = value.slice(start, a);
    const m = /^(\s*)([-+*]|(\d+)[.)]|>) (\[[ xX]\] )?/.exec(prefix);
    if (m) {
      if (prefix === m[0] && a === stop) {
        replace(start, a, "", start);
        return;
      }
      const leader = m[3]
        ? String(+m[3] + 1) + required(m[2], "m[2]").slice(-1)
        : m[2];
      const text = "\n" + m[1] + leader + " " + (m[4] ? "[ ] " : "");
      replace(a, b, text, a + text.length);
      return;
    }
  }
  const pairs: Record<string, string> = {
    "*": "*",
    "`": "`",
    '"': '"',
    "(": ")",
    "[": "]",
    "{": "}",
  };
  if (
    e.key === "Backspace" &&
    a === b &&
    a &&
    pairs[required(value[a - 1], "value[a - 1]")] &&
    pairs[required(value[a - 1], "value[a - 1]")] === value[a]
  ) {
    replace(a - 1, a + 1, "", a - 1);
    return;
  }
  if (e.key === "`" && a === b && value.slice(start, a) === "``") {
    replace(a, b, "`\n\n```", a + 1);
    return;
  }
  if (a === b && value[a] === e.key && Object.values(pairs).includes(e.key)) {
    e.preventDefault();
    el.setSelectionRange(a + 1, a + 1);
    return;
  }
  if (pairs[e.key] && (a !== b || !value[a] || /[\s)\]}]/.test(value[a]))) {
    if (e.key === "*" && a === b && value[a - 1] === "*") return;
    replace(a, b, e.key + value.slice(a, b) + pairs[e.key], a + 1, b + 1);
    return;
  }
}
