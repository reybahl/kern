import { required } from "./lib/assert";
// Offsets use the same UTF-16 coordinates and LF line endings as textarea.
export interface Range {
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
}
export interface Replacement {
  from: number;
  to: number;
  value: string;
  selection: Range;
}
export function selectionOf(field: HTMLTextAreaElement): Range {
  return {
    start: field.selectionStart,
    end: field.selectionEnd,
    direction: field.selectionDirection,
  };
}
export function apply(field: HTMLTextAreaElement, change: Replacement) {
  const { from, to, value, selection } = change;
  field.setRangeText(value, from, to, "preserve");
  field.setSelectionRange(selection.start, selection.end, selection.direction);
}
export const editing: Record<string, [string, string]> = {
  undo: ["Undo", "⌘Z"],
  redo: ["Redo", "⇧⌘Z"],
  bold: ["Bold", "⌘B"],
  italic: ["Italic", "⌘I"],
  strike: ["Strikethrough", "⇧⌘X"],
  link: ["Insert link", "⇧⌘K"],
  inline: ["Inline code", "⇧⌘E"],
  fence: ["Code block", "⌥⌘C"],
  bullet: ["Bulleted list", "⇧⌘8"],
  ordered: ["Numbered list", "⇧⌘7"],
  tasks: ["Task list", "⇧⌘9"],
  toggleTask: ["Toggle task", "⇧⌘Enter"],
  quote: ["Block quote", "⇧⌘."],
  plain: ["Paragraph", "⌘0"],
  ...Object.fromEntries(
    Array.from({ length: 6 }, (_, n) => [
      "h" + (n + 1),
      ["Heading " + (n + 1), "⌘" + (n + 1)],
    ]),
  ),
  duplicate: ["Duplicate lines", "⌘D"],
};
const byKey = new Map(
  Object.entries(editing).map(([id, [, key]]) => [key, id]),
);
export function editingKey(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.isComposing) return;
  const key = e.code.startsWith("Key")
    ? e.code.slice(3)
    : e.code.startsWith("Digit")
      ? e.code.slice(5)
      : e.code === "Period"
        ? "."
        : e.key === "Enter"
          ? "Enter"
          : e.key.toUpperCase();
  if (e.ctrlKey && key === "Y" && !e.shiftKey && !e.altKey) return "redo";
  return byKey.get((e.altKey ? "⌥" : "") + (e.shiftKey ? "⇧" : "") + "⌘" + key);
}
export function format(
  id: string,
  text: string,
  range: Range,
): Replacement | undefined {
  const { start: a, end: b, direction } = range,
    picked = text.slice(a, b);
  const make = (
    from: number,
    to: number,
    value: string,
    start: number,
    end = start,
  ): Replacement => ({ from, to, value, selection: { start, end, direction } });
  const left = a ? text.lastIndexOf("\n", a - 1) + 1 : 0;
  const newline = text.indexOf("\n", b > a && text[b - 1] === "\n" ? b - 1 : b);
  const right = newline < 0 ? text.length : newline;
  const block = text.slice(left, right);
  const marks: Record<string, string> = {
    bold: "**",
    italic: "*",
    strike: "~~",
    inline: "`",
  };
  if (marks[id]) {
    let marker = marks[id];
    const leading = /^\s*/.exec(picked)?.[0].length ?? 0,
      trailing = /\s*$/.exec(picked)?.[0].length ?? 0;
    const start = picked.trim() ? a + leading : a,
      end = picked.trim() ? b - trailing : b,
      body = text.slice(start, end);
    const around = (m: string) =>
      text.slice(0, start).endsWith(m) && text.startsWith(m, end);
    if (id === "italic" && ((around("**") && !around("***")) || around("_")))
      marker = "_";
    if (id === "bold" && around("__")) marker = "__";
    if (around(marker))
      return make(start - marker.length, end + marker.length, body, start, end);
    if (
      body.length >= marker.length * 2 &&
      body.startsWith(marker) &&
      body.endsWith(marker) &&
      !(id === "italic" && body.startsWith("**"))
    ) {
      const unwrapped = body.slice(marker.length, -marker.length);
      return make(start, end, unwrapped, start, start + unwrapped.length);
    }
    if (
      start === end &&
      text.startsWith(marker, start) &&
      text.slice(left, start).includes(marker)
    ) {
      return make(start, start, "", start + marker.length);
    }
    if (id === "inline" && body.includes("`")) {
      marker = "`".repeat(
        Math.max(...(body.match(/`+/g) ?? []).map((s) => s.length)) + 1,
      );
    }
    return make(
      start,
      end,
      marker + body + marker,
      start + marker.length,
      end + marker.length,
    );
  }
  if (id === "link") {
    if (text[a - 1] === "[" && text.slice(b).startsWith("](")) {
      const close = text.indexOf(")", b + 2);
      if (close !== -1) return make(a - 1, close + 1, picked, a - 1, b - 1);
    }
    if (/^https?:\/\/\S+$/.test(picked))
      return make(a, b, "[text](" + picked + ")", a + 1, a + 5);
    if (!picked) return make(a, b, "[text](https://)", a + 1, a + 5);
    const start = a + picked.length + 3;
    return make(a, b, "[" + picked + "](https://)", start, start + 8);
  }
  if (id === "duplicate") {
    const delta = block.length + 1;
    return make(
      right,
      right,
      "\n" + block,
      a + delta,
      Math.min(text.length + delta, b + delta),
    );
  }
  if (id === "fence") {
    const body = a === b ? "" : block;
    const openLeft = a === b ? a : left,
      closeRight = a === b ? a : right;
    const fence = "`".repeat(
      Math.max(3, ...(body.match(/^`+/gm) ?? []).map((v) => v.length + 1)),
    );
    if (
      body &&
      text.slice(0, left).endsWith(fence + "\n") &&
      text.startsWith("\n" + fence, right)
    ) {
      const start = left - fence.length - 1;
      return make(
        start,
        right + 1 + fence.length,
        body,
        start,
        start + body.length,
      );
    }
    const before = a === b && a > left ? "\n" : "",
      after = a === b && a < right ? "\n" : "";
    const start = openLeft + before.length + fence.length + 1;
    return make(
      openLeft,
      closeRight,
      before + fence + "\n" + body + "\n" + fence + after,
      start,
      start + body.length,
    );
  }
  const lines = block.split("\n");
  const prefix =
    /^(\s*)(#{1,6}[ \t]+|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|>\s?)?/;
  const parts = lines.map((s) => {
    const [, indent = "", old = ""] = required(prefix.exec(s), "line prefix");
    return { indent, old, body: s.slice(indent.length + old.length) };
  });
  let number = 1;
  const rows = parts.map(({ old, body }) => {
    if (!body && !old && parts.length > 1) return "";
    if (/^h[1-6]$/.test(id)) return "#".repeat(Number(id[1])) + " ";
    switch (id) {
      case "plain":
        return "";
      case "bullet":
        return "- ";
      case "ordered":
        return number++ + ". ";
      case "tasks":
        return "- [ ] ";
      case "toggleTask":
        return old.includes("[ ]")
          ? old.replace("[ ]", "[x]")
          : /\[x\]/i.test(old)
            ? old.replace(/\[x\]/i, "[ ]")
            : "- [ ] ";
      case "quote":
        return "> ";
      default:
        return old;
    }
  });
  const all = parts.every(
    ({ old }, i) =>
      !rows[i] ||
      old === rows[i] ||
      (id === "ordered" && /^\d+[.)]/.test(old)) ||
      (id === "tasks" && /\[[ xX]\]/.test(old)) ||
      (id === "bullet" && /^[-+*] $/.test(old)),
  );
  const output = parts.map(
    ({ indent, body }, i) =>
      indent +
      (all && id !== "toggleTask" ? "" : required(rows[i], "formatted line")) +
      body,
  );
  const value = output.join("\n");
  if (value === block) return;
  const head = Math.max(
    left,
    a +
      required(output[0], "output[0]").length -
      required(lines[0], "lines[0]").length,
  );
  return make(
    left,
    right,
    value,
    head,
    a === b ? head : Math.max(head, b + value.length - block.length),
  );
}
