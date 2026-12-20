import { lazy, onCleanup, onMount, Show, untrack } from "solid-js";
import { ChevronDown } from "lucide-solid";
import Card from "./Card";
import { loadImages } from "./images";
import { required } from "./lib/assert";
import type { Block } from "./markdown";

const Diagram = lazy(() => import("./viewers/Diagram"));

export default function DocumentBlock(p: {
  block: Block;
  nodes: Map<Block, HTMLElement>;
  root: string;
  name: string;
  reviewed: boolean;
  dim: boolean;
  closed: boolean;
  toggle: () => void;
  click: (event: MouseEvent, block: Block) => void;
  notice: (message: string) => void;
}) {
  // Blocks are immutable and keyed by identity in <For>; edits remount the block.
  const b = untrack(() => p.block);
  const nodes = untrack(() => p.nodes);
  onMount(() => {
    const node = required(nodes.get(b), "mounted document block");
    if (b.tasks?.length) {
      for (const input of node.querySelectorAll("input")) {
        input.setAttribute(
          "aria-label",
          input.closest("li")?.textContent?.trim() || "Toggle task",
        );
      }
    }
    if (b.html.includes("<img ")) onCleanup(loadImages(node, p.root, p.name));
  });
  onCleanup(() => {
    nodes.delete(b);
  });
  return (
    <div
      class="block"
      classList={{ reviewed: p.reviewed, dim: p.dim, heading: !!b.heading }}
      ref={(el) => {
        nodes.set(b, el);
      }}
      onClick={(e) => {
        p.click(e, b);
      }}
    >
      <Show when={b.depth === 2}>
        <button
          class="collapse"
          title={p.closed ? "Expand section" : "Collapse section"}
          aria-label={(p.closed ? "Expand " : "Collapse ") + b.heading}
          aria-expanded={!p.closed}
          onClick={() => {
            p.toggle();
          }}
        >
          <ChevronDown size={16} />
        </button>
      </Show>
      {b.code !== undefined ? (
        b.lang === "mermaid" ? (
          <Diagram code={b.code} />
        ) : (
          <Card block={b} notice={p.notice} />
        )
      ) : (
        // oxlint-disable-next-line solid/no-innerhtml -- Markdown parser escapes raw HTML and sanitizes rendered HTML with DOMPurify.
        <div class="markup" innerHTML={b.html} />
      )}
    </div>
  );
}
