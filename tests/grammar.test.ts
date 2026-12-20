import { expect, test } from "bun:test";
import { createHighlighterCore } from "@shikijs/core";
import { createJavaScriptRawEngine } from "@shikijs/engine-javascript";
import typescript from "@shikijs/langs-precompiled/typescript";
import light from "@shikijs/themes/vitesse-light";
import { packGrammars, unpackGrammars } from "../src/lib/grammar";

test("bundled grammar arrays round-trip regex options and produce highlighting", async () => {
  const langs = unpackGrammars(packGrammars(typescript));
  expect(langs.some((lang) => lang.name === "typescript")).toBe(true);
  const highlighter = await createHighlighterCore({
    engine: createJavaScriptRawEngine(),
    langs,
    themes: [light],
  });
  try {
    const html = highlighter.codeToHtml("const count: number = 1", {
      lang: "typescript",
      theme: "vitesse-light",
    });
    expect(html).toContain("<span style=");
    expect(html).toContain("count");
  } finally {
    highlighter.dispose();
  }
});

test("invalid bundled grammar data fails at the decoding boundary", () => {
  for (const value of [null, [], {}, [{ name: "typescript" }]]) {
    expect(() => unpackGrammars(JSON.stringify(value))).toThrow(
      "Invalid bundled grammars",
    );
  }
});
