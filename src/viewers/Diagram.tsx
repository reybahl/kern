import { renderMermaid } from "beautiful-mermaid";
import DOMPurify from "dompurify";
import { createSignal, Show, onMount } from "solid-js";
import { Code, Workflow } from "lucide-solid";
import css from "./Viewer.module.css";
export default function Diagram(p: { code: string }) {
  let host!: HTMLDivElement;
  const [source, setSource] = createSignal(false),
    [error, setError] = createSignal("");
  onMount(() => {
    void draw();
  });
  async function draw() {
    try {
      const svg = (
        await renderMermaid(p.code, {
          bg: "var(--bg-panel)",
          fg: "var(--ink)",
          accent: "var(--diagram-accent)",
          muted: "var(--ink-muted)",
          font: "Inter Variable",
          padding: 26,
        })
      ).replace(/@import[^)]*\);/g, "");
      const fragment = DOMPurify.sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ["foreignObject", "image", "use", "a", "animate", "set"],
        RETURN_DOM_FRAGMENT: true,
      });
      const node = fragment?.querySelector("svg");
      if (!node) throw Error("No diagram");
      node.style.maxWidth = "100%";
      node.style.height = "auto";
      const shadow = host.attachShadow({ mode: "open" });
      shadow.append(node);
    } catch {
      setError("Diagram unavailable");
      setSource(true);
    }
  }
  return (
    <figure class={css.diagram}>
      <figcaption>
        <Workflow size={15} /> Mermaid <span>{error()}</span>
        <button disabled={!!error()} onClick={() => setSource(!source())}>
          <Code size={15} />
          {source() ? "Diagram" : "Source"}
        </button>
      </figcaption>
      <div ref={host} hidden={source()} />
      <Show when={source()}>
        <pre>{p.code}</pre>
      </Show>
    </figure>
  );
}
