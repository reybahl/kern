import { required } from "./lib/assert";
import { readableOn } from "./lib/contrast";
import { createHighlighterCore } from "@shikijs/core";
import { createJavaScriptRawEngine } from "@shikijs/engine-javascript";
import { themes } from "./lib/themes";
import { unpackGrammars } from "./lib/grammar";
import type { HighlightRequest } from "./highlight";
import t0 from "@shikijs/themes/vitesse-light";
import t1 from "@shikijs/themes/vesper";
import t2 from "@shikijs/themes/solarized-light";
import t3 from "@shikijs/themes/nord";
import t4 from "@shikijs/themes/tokyo-night";
import t5 from "@shikijs/themes/catppuccin-latte";
import t6 from "@shikijs/themes/poimandres";
import t7 from "@shikijs/themes/everforest-dark";
import t8 from "@shikijs/themes/github-light-default";
import t9 from "@shikijs/themes/rose-pine";
const shades = themes.map((t) => readableOn(t.panel, t.dark));
const palettes = Object.fromEntries(themes.map((t, i) => ["t" + i, t.shiki]));
const core = createHighlighterCore({
  engine: createJavaScriptRawEngine(),
  themes: [t0, t1, t2, t3, t4, t5, t6, t7, t8, t9],
  langs: [],
});
self.onmessage = async ({
  data: { id, code, lang, grammar },
}: MessageEvent<HighlightRequest>) => {
  try {
    const highlighter = await core;
    if (!highlighter.getLoadedLanguages().includes(lang))
      highlighter.loadLanguageSync(
        unpackGrammars(required(grammar, "bundled grammar")),
      );
    const tokens = highlighter.codeToTokensWithThemes(code, {
      lang,
      themes: palettes,
    });
    const lines = tokens.map((row) =>
      row
        .map((t) => {
          const text = t.content
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;");
          const colors = themes
            .map(
              (_, i) =>
                "--t" +
                i +
                ":" +
                required(
                  shades[i],
                  "shades[i]",
                )(t.variants["t" + i]?.color || ""),
            )
            .join(";");
          return '<span style="' + colors + '">' + text + "</span>";
        })
        .join(""),
    );
    postMessage({ id, lines });
  } catch {
    postMessage({ id });
  }
};
