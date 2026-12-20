import HighlightWorker from "./highlight.worker?worker&inline";
const loaders = {
  typescript: () => import("virtual:kern-grammar/typescript"),
  javascript: () => import("virtual:kern-grammar/javascript"),
  jsx: () => import("virtual:kern-grammar/jsx"),
  tsx: () => import("virtual:kern-grammar/tsx"),
  python: () => import("virtual:kern-grammar/python"),
  rust: () => import("virtual:kern-grammar/rust"),
  go: () => import("virtual:kern-grammar/go"),
  diff: () => import("virtual:kern-grammar/diff"),
  sql: () => import("virtual:kern-grammar/sql"),
  json: () => import("virtual:kern-grammar/json"),
  shellscript: () => import("virtual:kern-grammar/shellscript"),
  css: () => import("virtual:kern-grammar/css"),
  html: () => import("virtual:kern-grammar/html"),
  yaml: () => import("virtual:kern-grammar/yaml"),
  swift: () => import("virtual:kern-grammar/swift"),
  c: () => import("virtual:kern-grammar/c"),
  java: () => import("virtual:kern-grammar/java"),
};
const aliases: Record<string, string> = {
  ts: "typescript",
  js: "javascript",
  py: "python",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  rs: "rust",
  patch: "diff",
  yml: "yaml",
};

import type { Block } from "./markdown";
export interface HighlightRequest {
  id: number;
  code: string;
  lang: string;
  grammar?: string | undefined;
}
export interface HighlightResult {
  id: number;
  lines?: string[];
}
let worker: Worker | undefined,
  seq = 0;
const cache = new WeakMap<Block, Promise<string[] | undefined>>();
const pending = new Map<number, (lines?: string[]) => void>();
const loaded = new Set<string>();
// Release the grammar VM after leaving the preview. A short grace period avoids
// rebuilding it when switching straight from one article to another.
let users = 0,
  releaseTimer: number;
function stopWorker() {
  worker?.terminate();
  worker = undefined;
  loaded.clear();
  for (const done of pending.values()) done();
  pending.clear();
}
export function retainWorker() {
  users++;
  window.clearTimeout(releaseTimer);
  return () => {
    if (--users === 0) releaseTimer = window.setTimeout(stopWorker, 500);
  };
}
export async function highlight(b: Block) {
  let task = cache.get(b);
  if (task) return task;
  const language = b.lang || "text";
  const lang = (aliases[language] || language) as keyof typeof loaders;
  if (!Object.hasOwn(loaders, lang)) return;
  if (!worker) {
    worker = new HighlightWorker();
    worker.onmessage = ({ data }: MessageEvent<HighlightResult>) => {
      pending.get(data.id)?.(data.lines);
      pending.delete(data.id);
    };
    worker.onerror = stopWorker;
  }
  const id = ++seq;
  task = new Promise((resolve) => pending.set(id, resolve));
  cache.set(b, task);
  try {
    const grammar = loaded.has(lang)
      ? undefined
      : (await loaders[lang]()).default;
    if (!worker || !pending.has(id)) return await task;
    worker.postMessage({
      id,
      code: b.code ?? "",
      lang,
      grammar: loaded.has(lang) ? undefined : grammar,
    } satisfies HighlightRequest);
    loaded.add(lang);
  } catch {
    pending.get(id)?.();
    pending.delete(id);
    cache.delete(b);
  }
  return task;
}
