import { required } from "../src/lib/assert";
import { test, expect } from "bun:test";
import {
  rows,
  blank,
  parseDocument,
  publish,
  toggleTask,
  type Block,
} from "../src/markdown";
import { fixture } from "../bench/fixture";
import { score } from "../src/actions";
const compile = (raw: string): Block => ({ raw, html: raw });
test("one changed paragraph compiles once, even with duplicate blocks", () => {
  const old = parseDocument("copy\n\ncopy\n\nold\n\n# tail", blank(), compile);
  let calls = 0;
  const fresh = parseDocument("copy\n\ncopy\n\nnew\n\n# tail", old, (s) => {
    calls++;
    return compile(s);
  });
  expect(calls).toBe(1);
  for (const i of [0, 1, 3]) expect(fresh.blocks[i]).toBe(old.blocks[i]);
});
test("fence edits update boundaries", () => {
  const old = parseDocument(
    "a\n\n```ts\n\n# code\n\n```\n\n# tail",
    blank(),
    compile,
  );
  expect(old.blocks).toHaveLength(3);
  const changed = parseDocument(
    old.source.replace("\n```\n", "\n"),
    old,
    compile,
  );
  expect(changed.blocks).toHaveLength(2);
});
test("toggle by source offset preserves Unicode and line endings", () => {
  const text = "🌱\r\n\r\n- [ ] one\r\n- [x] two\r\n";
  const doc = parseDocument(text, blank(), (s) => ({
    ...compile(s),
    tasks: [3, 14],
  }));
  expect(toggleTask(doc, required(doc.blocks[1], "doc.blocks[1]"), 0)).toBe(
    text.replace("[ ]", "[x]"),
  );
});
test("diff hunks track old and new lines independently", () => {
  expect(
    rows("@@ -12,2 +19,3 @@\n before\n-old\n+new\n+newer", true).map(
      (r) => r.n,
    ),
  ).toEqual(["", 19, 13, 20, 21]);
});
test("raw patch stays intact and HTML is escaped", () => {
  const doc = parseDocument(
    "diff --git a/x b/x\n--- a/x\n+++ b/x\n-<p>\n+<hr>",
  );
  expect(required(doc.blocks[0], "doc.blocks[0]").lang).toBe("diff");
  expect(publish(doc)).toContain("&lt;hr&gt;");
});
test("exact stress fixture size and cards", () => {
  const text = fixture(3);
  expect(text.trim().split(/\s+/)).toHaveLength(10000);
  const blocks = parseDocument(text, blank(), compile).blocks;
  expect(blocks.filter((b) => b.raw.startsWith("```typescript"))).toHaveLength(
    25,
  );
  expect(blocks.filter((b) => b.raw.startsWith("```diff"))).toHaveLength(10);
});
test("fuzzy file matching favors consecutive letters", () => {
  expect(score("Retry strategies.md", "retry")).toBeGreaterThan(
    score("really entirely", "retry"),
  );
  expect(score("RFC", "xyz")).toBe(-1);
});
