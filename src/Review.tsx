import { Resize, type Panel } from "./Resize";
import { For, Show, createSignal, untrack } from "solid-js";
import {
  ChevronDown,
  Check,
  RotateCcw,
  Trash2,
  X,
  MessageSquarePlus,
} from "lucide-solid";
import type { reviews, Anchor } from "./lib/review";
import "./styles/review.css";
export default function Review(p: {
  model: ReturnType<typeof reviews>;
  panel: Panel;
  dockedBelow: boolean;
  jump: (n: Anchor) => void;
  add: () => void;
}) {
  const r = untrack(() => p.model);
  return (
    <aside
      class="review"
      aria-label="Review comments"
      style={{ "flex-basis": p.panel.value() + "px" }}
    >
      <Resize
        label="Resize review panel"
        panel={p.panel}
        side={p.dockedBelow ? "bottom" : "right"}
      />
      <header>
        Review <span>{r.open().length} open</span>
        <button
          title="Add comment"
          onClick={() => {
            p.add();
          }}
        >
          <MessageSquarePlus size={15} />
        </button>
        <button title="Hide comments" onClick={() => r.setShown(false)}>
          <X size={15} />
        </button>
      </header>
      <div class="review-scroll">
        <Show when={r.composer()}>
          {(a) => (
            <section class="comment composing">
              <small>
                {a().section} · L{a().line}
              </small>
              <blockquote>{a().quote}</blockquote>
              <textarea
                placeholder="Leave a comment…"
                aria-label="Comment"
                value={r.body()}
                onInput={(e) => r.setBody(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    r.cancel();
                  }
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void r.save();
                  }
                }}
              />
              <footer>
                <button onClick={r.cancel}>Cancel</button>
                <button
                  disabled={!r.body().trim() || r.saving()}
                  onClick={() => void r.save()}
                >
                  Save ⌘↵
                </button>
              </footer>
            </section>
          )}
        </Show>
        <For each={r.notes()}>
          {(note) => {
            const [folded, setFolded] = createSignal(note.resolved);
            return (
              <section class="comment" data-resolved={note.resolved}>
                <button
                  class="comment-title"
                  aria-expanded={!folded()}
                  onClick={() => setFolded(!folded())}
                >
                  <ChevronDown size={13} />
                  <span>{note.section}</span>
                  <small>{note.resolved ? "Resolved" : "L" + note.line}</small>
                </button>
                <Show when={!folded()}>
                  <button
                    class="quote"
                    title="Jump to text"
                    onClick={() => {
                      p.jump(note);
                    }}
                  >
                    {note.quote || "Line " + note.line}
                  </button>
                  <p>{note.text}</p>
                  <footer>
                    <button
                      disabled={r.saving()}
                      title="Delete comment"
                      onClick={() =>
                        void r.change((notes) =>
                          notes.filter((n) => n !== note),
                        )
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      disabled={r.saving()}
                      onClick={() =>
                        void r.change((notes) =>
                          notes.map((n) =>
                            n === note ? { ...n, resolved: !n.resolved } : n,
                          ),
                        )
                      }
                    >
                      {note.resolved ? (
                        <RotateCcw size={13} />
                      ) : (
                        <Check size={13} />
                      )}
                      {note.resolved ? "Reopen" : "Resolve"}
                    </button>
                  </footer>
                </Show>
              </section>
            );
          }}
        </For>
      </div>
    </aside>
  );
}
