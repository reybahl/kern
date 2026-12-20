import { required } from "../src/lib/assert";
import { expect, test } from "bun:test";
import { format } from "../src/format";
import { record, historyEdit } from "../src/history";
import type { Draft } from "../src/workspace";
const sel = (start: number, end = start) => ({
  start,
  end,
  direction: "backward" as const,
});
function transform(action: string, body: string, start = 0, end = body.length) {
  const edit = required(
    format(action, body, sel(start, end)),
    "format(action, body, sel(start, end))",
  );
  return {
    text: body.slice(0, edit.from) + edit.value + body.slice(edit.to),
    ...edit.selection,
  };
}
test("toggle inline styles and keep backwards selection", () => {
  for (const [key, mark] of Object.entries({
    bold: "**",
    italic: "*",
    strike: "~~",
    inline: "`",
  })) {
    const r = transform(key, "A λ code", 2, 3);
    expect(r.text).toBe("A " + mark + "λ" + mark + " code");
    expect(r.direction).toBe("backward");
    expect(transform(key, r.text, r.start, r.end).text).toBe("A λ code");
    const empty = transform(key, "word ", 5, 5);
    expect(empty.start).toBe(5 + mark.length);
    expect(transform(key, empty.text, empty.start, empty.end).text).toBe(
      "word ",
    );
  }
});
test("format selected lines without spilling into the next line", () => {
  const input = "one\ntwo\nthree";
  expect(transform("ordered", input, 0, 8).text).toBe("1. one\n2. two\nthree");
  expect(transform("tasks", "  - alpha\n  - beta").text).toBe(
    "  - [ ] alpha\n  - [ ] beta",
  );
  expect(transform("toggleTask", "- [ ] A\n- [X] B").text).toBe(
    "- [x] A\n- [ ] B",
  );
  expect(transform("h2", "# Intro").text).toBe("## Intro");
  expect(transform("quote", "First\nNext").text).toBe("> First\n> Next");
  const link = transform("link", "local");
  expect(link.text.slice(link.start, link.end)).toBe("https://");
  const fence = transform("fence", "a\nb");
  expect(transform("fence", fence.text, fence.start, fence.end).text).toBe(
    "a\nb",
  );
});
test("history isolates tabs and clears redo after a new edit", () => {
  const a = { text: "a" } as Draft,
    b = { text: "x" } as Draft;
  record(a, "aa", sel(1), sel(2), "insertText");
  record(b, "xy", sel(1), sel(2), "insertText");
  expect(historyEdit(a, false)?.value).toBe("");
  expect(historyEdit(b, true)).toBeUndefined();
  expect(historyEdit(b, false)?.from).toBe(1);
  record(a, "ab", sel(1), sel(2), "insertText");
  expect(historyEdit(a, true)).toBeUndefined();
});
