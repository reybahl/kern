import { required } from "./lib/assert";
import { Marked } from "marked";
import DOMPurify from "dompurify";

export interface Block {
  raw: string;
  html: string;
  heading?: string | undefined;
  depth?: number | undefined;
  code?: string;
  lang?: string;
  caption?: string | undefined;
  tasks?: number[];
}
export const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const renderer = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ href, text }) =>
      /^(?:\.\/)?[^:/][^:]*\.(png|jpe?g|gif|webp|svg)$/i.test(href)
        ? '<img data-local="' + escape(href) + '" alt="' + escape(text) + '">'
        : escape(text),
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens);
      return /^(https?:|mailto:|#)/i.test(href)
        ? '<a href="' + escape(href) + '">' + label + "</a>"
        : label;
    },
  },
});
function parse(raw: string): Block {
  const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(raw);
  const fence = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s]*)[ \t]*(.*)(?:\n|$)/.exec(
    raw.replaceAll("\r\n", "\n"),
  );
  if (fence) {
    const end = new RegExp(
      "(?:^|\\n) {0,3}" +
        required(fence[1], "fence[1]")[0] +
        "{" +
        required(fence[1], "fence[1]").length +
        ",}\\s*$",
    );
    const code = raw
      .replaceAll("\r\n", "\n")
      .slice(fence[0].length)
      .replace(end, "");
    return {
      raw,
      html: "",
      lang: code.startsWith("diff --git ")
        ? "diff"
        : required(fence[2], "fence[2]").toLowerCase() || "text",
      caption: fence[3],
      code,
    };
  }
  if (raw.startsWith("diff --git "))
    return {
      raw,
      html: "",
      lang: "diff",
      code: raw,
      caption: required(raw.split("\n")[0], 'raw.split("\\n")[0]')
        .split(" b/")
        .at(-1),
    };
  const html = DOMPurify.sanitize(renderer.parse(raw, { async: false }), {
    ALLOWED_TAGS: [
      "p",
      "strong",
      "em",
      "s",
      "del",
      "hr",
      "a",
      "ol",
      "ul",
      "li",
      "input",
      "blockquote",
      "code",
      "pre",
      "table",
      "thead",
      "tbody",
      "tr",
      "td",
      "th",
      "br",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "img",
    ],
    ALLOWED_ATTR: [
      "type",
      "disabled",
      "checked",
      "start",
      "href",
      "alt",
      "data-local",
      "align",
    ],
  }).trim();
  const tasks = [
    ...raw.matchAll(/^(\s*(?:[-*+]|\d+[.)])\s+\[)[ xX]\](?=\s|$)/gm),
  ].map((m) => m.index + required(m[1], "m[1]").length);
  return {
    raw,
    html: tasks.length ? html.replaceAll(' disabled=""', "") : html,
    tasks,
    depth: heading?.[1]?.length,
    heading: heading?.[2]?.replace(/[*_`]/g, ""),
  };
}
const starts =
  /^ {0,3}(?:#{1,6}\s|(?:`{3,}|~{3,})|>|(?:[-*+]|\d+[.)])\s)|^diff --git /;
const list = /^ {0,3}(?:[-*+]|\d+[.)])\s/;
export interface DocumentView {
  blocks: Block[];
  offsets: Map<Block, number>;
  source: string;
}
export const blank = (): DocumentView => ({
  blocks: [],
  offsets: new Map(),
  source: "",
});

// A cheap boundary scan keeps fence changes and offsets correct. Only cache misses
// enter the Markdown grammar. Consume duplicates in order to preserve node identity.
export function parseDocument(
  source: string,
  old: DocumentView = blank(),
  compile = parse,
): DocumentView {
  const available = new Map<string, Block[]>();
  for (const block of old.blocks) {
    const entries = available.get(block.raw);
    if (entries) entries.push(block);
    else available.set(block.raw, [block]);
  }
  const blocks: Block[] = [],
    offsets = new Map<Block, number>();
  const lines = source.split("\n");
  let i = 0,
    offset = 0;
  function advance() {
    offset += required(lines[i++], "lines[i++]").length + 1;
  }
  while (i < lines.length) {
    const line = required(lines[i], "Markdown line");
    if (!line.trim()) {
      advance();
      continue;
    }
    const from = offset;
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    advance();
    if (fence) {
      const end = new RegExp(
        "^ {0,3}" +
          required(fence[1], "fence[1]")[0] +
          "{" +
          required(fence[1], "fence[1]").length +
          ",}\\s*$",
      );
      while (i < lines.length) {
        const done = end.test(required(lines[i], "lines[i]"));
        advance();
        if (done) break;
      }
    } else if (line.startsWith("diff --git ")) {
      while (
        i < lines.length &&
        lines[i] &&
        !required(lines[i], "lines[i]").startsWith("diff --git ")
      )
        advance();
    } else if (!/^ {0,3}#{1,6}\s/.test(line)) {
      const group = list.test(line),
        quote = line.startsWith(">");
      while (i < lines.length && required(lines[i], "lines[i]").trim()) {
        const next = required(lines[i], "next Markdown line");
        if (
          starts.test(next) &&
          !(group && (list.test(next) || /^\s/.test(next))) &&
          !(quote && next.startsWith(">"))
        )
          break;
        advance();
      }
    }
    const raw = source.slice(from, offset - 1).replace(/\r$/, "");
    const block = available.get(raw)?.shift() ?? compile(raw);
    blocks.push(block);
    offsets.set(block, from);
  }
  return { blocks, offsets, source };
}

export function rows(code: string, diff: boolean) {
  let left = 1,
    right = 1;
  return code.split("\n").map((line, index) => {
    const hunk = diff && /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (hunk) {
      left = +required(hunk[1], "hunk[1]");
      right = +required(hunk[2], "hunk[2]");
      return { kind: "hunk", n: "", line };
    }
    if (!diff) return { kind: "", n: index + 1, line };
    if (/^(diff --git|index |--- |\+\+\+ |\\)/.test(line))
      return { kind: "meta", n: "", line };
    if (line.startsWith("+")) return { kind: "add", n: right++, line };
    if (line.startsWith("-")) return { kind: "remove", n: left++, line };
    left++;
    return { kind: "", n: right++, line };
  });
}
export function toggleTask(view: DocumentView, block: Block, index: number) {
  const pos = view.offsets.get(block),
    task = block.tasks?.[index];
  if (pos === undefined || task === undefined) return view.source;
  const offset = pos + task;
  return (
    view.source.slice(0, offset) +
    (view.source[offset] === " " ? "x" : " ") +
    view.source.slice(offset + 1)
  );
}
export function publish(doc: DocumentView, rich = false) {
  return doc.blocks
    .map((b) => {
      if (b.code !== undefined) {
        const body = rows(b.code, b.lang === "diff")
          .map(({ kind, line }) => {
            const color =
              kind === "add" ? "#e5f5e9" : kind === "remove" ? "#fdebea" : "";
            return rich && color
              ? '<span style="background-color:' +
                  color +
                  '">' +
                  escape(line) +
                  "</span>"
              : escape(line);
          })
          .join("\n");
        const caption = b.caption
          ? "<p><em>" + escape(b.caption) + "</em></p>"
          : "";
        return (
          "<pre" +
          (rich
            ? ' style="font:14px/1.55 Menlo,monospace;background:#f5f4f0;padding:16px;white-space:pre-wrap"'
            : "") +
          "><code>" +
          body +
          "</code></pre>" +
          caption
        );
      }
      const html = b.html
        .replace(/<input[^>]*>/g, (m) => (m.includes("checked") ? "☑ " : "☐ "))
        .replace(/<img [^>]*>/g, "");
      return rich
        ? html.replaceAll(
            "<blockquote>",
            '<blockquote style="margin-left:0;padding-left:16px;border-left:3px solid #bbb">',
          )
        : html;
    })
    .join("\n")
    .trim();
}
