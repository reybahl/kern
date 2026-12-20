import { invoke } from "@tauri-apps/api/core";
import { native } from "./workspace";
import { publish, type DocumentView } from "./markdown";
export type Format = "Rich Text" | "HTML" | "Markdown";
export function copy(text: string, html?: string) {
  if (native) return invoke<undefined>("clipboard", { text, html });
  if (!html) return navigator.clipboard.writeText(text);
  return navigator.clipboard.write([
    new ClipboardItem({
      "text/plain": new Blob([text], { type: "text/plain" }),
      "text/html": new Blob([html], { type: "text/html" }),
    }),
  ]);
}
export function exportDoc(doc: DocumentView, format: Format) {
  if (format === "Markdown") return copy(doc.source);
  if (format === "HTML") return copy(publish(doc));
  const html = publish(doc, true);
  const box = document.createElement("div");
  box.innerHTML = html;
  return copy(
    Array.from(box.children)
      .map((el) => el.textContent)
      .join("\n\n"),
    html,
  );
}
