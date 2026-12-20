import { Show } from "solid-js";
import { required } from "./lib/assert";
import type { Draft, workspace } from "./workspace";

type DeleteTarget = Awaited<
  ReturnType<ReturnType<typeof workspace>["prepareDelete"]>
>;

export function DeleteDialog(p: {
  target: DeleteTarget | undefined;
  busy: boolean;
  error: string;
  bind: (dialog: HTMLDialogElement) => void;
  clear: () => void;
  focus: () => void;
  dirty: (draft: Draft) => boolean;
  confirm: () => void;
}) {
  let dialog!: HTMLDialogElement;
  return (
    <dialog
      class="rename deletion"
      aria-label="Delete file"
      ref={(el) => {
        dialog = el;
        p.bind(el);
      }}
      onCancel={(e) => {
        if (p.busy) e.preventDefault();
      }}
      onClose={() => {
        if (!dialog.open) {
          p.clear();
          p.focus();
        }
      }}
    >
      <Show when={p.target}>
        {(target) => (
          <>
            <h2>
              {target().tab?.fresh
                ? "Close blank draft?"
                : !target().dir
                  ? "Discard unsaved draft?"
                  : "Move to Trash?"}
            </h2>
            <strong>{target().dir ? target().path : target().name}</strong>
            <p>
              {target().tab?.fresh
                ? "This draft is empty and has never been saved."
                : !target().dir
                  ? "This draft has no file on disk. Discarding it cannot be undone."
                  : "Kern moves this file and its saved comments to .kern/trash in this folder. Restore it anytime from the command palette."}
            </p>
            <Show
              when={
                target().dir &&
                target().tab &&
                p.dirty(required(target().tab, "target().tab"))
              }
            >
              <p>Your edits will be saved before the move.</p>
            </Show>
            <Show when={p.error}>
              <p role="alert">{p.error}</p>
            </Show>
            <footer>
              <button
                disabled={p.busy}
                onClick={() => {
                  dialog.close();
                }}
              >
                Cancel
              </button>
              <button
                class="confirm"
                disabled={p.busy}
                onClick={() => {
                  p.confirm();
                }}
              >
                {target().tab?.fresh
                  ? "Close draft"
                  : !target().dir
                    ? "Discard draft"
                    : "Move to Trash"}
              </button>
            </footer>
          </>
        )}
      </Show>
    </dialog>
  );
}

export function RenameDialog(p: {
  busy: boolean;
  error: string;
  bindDialog: (dialog: HTMLDialogElement) => void;
  bindInput: (input: HTMLInputElement) => void;
  focus: () => void;
  clearError: () => void;
  submit: () => void;
}) {
  let dialog!: HTMLDialogElement;
  return (
    <dialog
      aria-label="Rename file"
      ref={(el) => {
        dialog = el;
        p.bindDialog(el);
      }}
      class="rename"
      onClose={() => {
        p.focus();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          p.submit();
        }}
      >
        <label>
          Rename file
          <input
            ref={(el) => {
              p.bindInput(el);
            }}
            required
            disabled={p.busy}
            onInput={() => {
              p.clearError();
            }}
            aria-label="File name"
          />
        </label>
        <Show when={p.error}>
          <p role="alert">{p.error}</p>
        </Show>
        <button
          disabled={p.busy}
          type="button"
          onClick={() => {
            dialog.close();
          }}
        >
          Cancel
        </button>
        <button disabled={p.busy} type="submit">
          Rename
        </button>
      </form>
    </dialog>
  );
}

export function CloseDraftDialog(p: {
  name: string | undefined;
  bind: (dialog: HTMLDialogElement) => void;
  clear: () => void;
  focus: () => void;
  choose: (choice: "save" | "discard") => void;
}) {
  let dialog!: HTMLDialogElement;
  return (
    <dialog
      class="rename close-draft"
      aria-labelledby="close-title"
      aria-describedby="close-detail"
      ref={(el) => {
        dialog = el;
        p.bind(el);
      }}
      onClose={() => {
        if (!dialog.open) {
          p.clear();
          p.focus();
        }
      }}
    >
      <h2 id="close-title">Save changes to “{p.name}”?</h2>
      <p id="close-detail">If you don’t save, your changes will be lost.</p>
      <footer>
        <button
          onClick={() => {
            p.choose("discard");
          }}
          aria-keyshortcuts="Meta+d"
        >
          Don’t Save <kbd>⌘D</kbd>
        </button>
        <button
          onClick={() => {
            dialog.close();
          }}
        >
          Cancel
        </button>
        <button
          type="submit"
          autofocus
          onClick={() => {
            p.choose("save");
          }}
        >
          Save
        </button>
      </footer>
    </dialog>
  );
}
