import { frameMessage } from "./messages";
import type { Draft } from "../workspace";
import { createEffect, onCleanup, untrack } from "solid-js";
import clean from "dompurify";
import bridge from "./bridge.js?raw";
import css from "./Viewer.module.css";
const policy =
  "default-src 'none'; script-src 'sha256-jgtD996dywDhJeh1ghhmmjZa2bdFBerj2wetBI4/5/A='; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
function preview(text: string, svg: boolean) {
  const content = clean.sanitize(text, {
    WHOLE_DOCUMENT: true,
    FORBID_TAGS: [
      "base",
      "meta",
      "link",
      "iframe",
      "object",
      "embed",
      "form",
      "foreignObject",
      "script",
      "animate",
      "set",
    ],
    FORBID_ATTR: [
      "action",
      "formaction",
      "target",
      "srcset",
      "autofocus",
      "href",
      "xlink:href",
    ],
  });
  const style = svg
    ? "body{margin:0;min-height:100vh;display:grid;place-items:center}svg{max-width:100%}svg[viewBox]{height:auto}"
    : "";
  return (
    '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><style>html{background:white;color:#1c1b18;overflow-anchor:none}' +
    style +
    "</style><script>" +
    bridge +
    "</script>" +
    content
  );
}
export default function Frame(p: { text: string; svg: boolean; doc: Draft }) {
  let host!: HTMLDivElement,
    current: HTMLIFrameElement | undefined,
    pending: HTMLIFrameElement | undefined,
    timer: number;
  let version = 0;
  const doc = untrack(() => p.doc);
  const points = (doc.viewport ??= [{ key: "page", x: 0, y: doc.readScroll }]);
  function remember(pt: (typeof points)[number]) {
    if (
      typeof pt?.key !== "string" ||
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.y)
    )
      return;
    const old = points.find((v) => v.key === pt.key);
    if (old) {
      old.x = pt.x;
      old.y = pt.y;
    } else points.push(pt);
    if (pt.key === "page") doc.readScroll = pt.y;
  }
  function onWheel(e: WheelEvent) {
    if (
      !current ||
      e.target !== current ||
      !e.isTrusted ||
      e.ctrlKey ||
      e.metaKey ||
      (!e.deltaX && !e.deltaY)
    )
      return;
    const rect = current.getBoundingClientRect();
    const shift = e.shiftKey && !e.deltaX;
    e.preventDefault();
    current.contentWindow?.postMessage(
      {
        type: "wheel",
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        dx: shift ? e.deltaY : e.deltaX,
        dy: shift ? 0 : e.deltaY,
        mode: e.deltaMode,
      },
      "*",
    );
  }
  function reveal(frame: HTMLIFrameElement) {
    if (frame !== pending) return;
    clearTimeout(timer);
    frame.style.visibility = "visible";
    frame.style.opacity = "1";
    frame.style.pointerEvents = "auto";
    const refocus =
      document.activeElement === current ||
      document.activeElement === document.body;
    current?.remove();
    current = frame;
    if (refocus) frame.focus({ preventScroll: true });
    pending = undefined;
  }
  function position(e: MessageEvent<unknown>) {
    const data = frameMessage(e.data);
    if (!data) return;
    if (e.origin !== "null") return;
    if (
      data?.type === "navigation" &&
      e.source === current?.contentWindow &&
      document.activeElement === current
    ) {
      const code = data.code;
      if (
        ![
          "KeyE",
          "KeyW",
          "KeyP",
          "KeyK",
          "KeyN",
          "KeyO",
          "KeyD",
          "Slash",
          "Backslash",
          "Comma",
          "Tab",
          "BracketLeft",
          "BracketRight",
        ].includes(code)
      )
        return;
      if (code === "KeyD" && !data.shift) return;
      if (data.shift && ["KeyW", "KeyE", "KeyP", "KeyK"].includes(code)) return;
      if (data.alt && code !== "KeyO") return;
      const keys: Record<string, string> = {
        Tab: "Tab",
        Slash: "/",
        Comma: ",",
        Backslash: "\\",
        BracketLeft: "[",
        BracketRight: "]",
      };
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          code,
          key: keys[code] ?? code.slice(3),
          altKey: data.alt,
          ctrlKey: true,
          shiftKey: data.shift,
        }),
      );
      return;
    }
    if (data?.type === "restored" && e.source === pending?.contentWindow) {
      if (data.version !== version) {
        pending.contentWindow?.postMessage(
          { type: "restore", positions: points, version },
          "*",
        );
        return;
      }
      for (const pt of data.positions) remember(pt);
      reveal(pending);
    }
    if (data?.type === "position" && e.source === current?.contentWindow) {
      remember(data);
      version++;
    }
  }
  createEffect(() => {
    host.addEventListener("wheel", onWheel, { passive: false, capture: true });
    onCleanup(() => {
      host.removeEventListener("wheel", onWheel, true);
    });
  });
  window.addEventListener("message", position);
  onCleanup(() => {
    clearTimeout(timer);
    window.removeEventListener("message", position);
    pending?.remove();
    current?.remove();
  });
  createEffect(() => {
    clearTimeout(timer);
    pending?.remove();
    const frame = document.createElement("iframe");
    pending = frame;
    frame.title = "Isolated artifact preview";
    frame.sandbox.add("allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.style.opacity = "0";
    frame.style.pointerEvents = "none";
    frame.onload = () => {
      if (pending !== frame) return;
      frame.contentWindow?.postMessage(
        { type: "restore", positions: points, version },
        "*",
      );
      timer = window.setTimeout(() => {
        reveal(frame);
      }, 200);
    };
    frame.srcdoc = preview(p.text, p.svg);
    host.append(frame);
  });
  return <div class={css.frame} ref={host} />;
}
