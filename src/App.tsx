import { DeleteDialog, RenameDialog, CloseDraftDialog } from "./FileDialogs";
import { nativeEdit, caretRangeAt } from "./lib/browser";
import { required } from "./lib/assert";
import { Mark } from "./Mark";
import { panelSize, Resize } from "./Resize";
import "./styles/resize.css";
import {
  editing,
  editingKey,
  format,
  apply,
  selectionOf,
  type Range as EditorRange,
} from "./format";
import { record, historyEdit, resetHistory } from "./history";
import type { Deleted } from "./trash";
import {
  reviews,
  anchor as makeAnchor,
  locate,
  needle,
  sourceSlice,
  type Anchor,
} from "./lib/review";
import Review from "./Review";
import {
  MessageSquare,
  MessageSquarePlus,
  PanelLeft,
  ChevronRight,
  ChevronDown,
  Copy,
  Columns2,
  BookOpen,
  PenLine,
  List,
  Sun,
  Moon,
  Scan,
  Check,
  FolderOpen,
  Ellipsis,
  Radio,
  Type,
  X,
  FileText,
  SquarePen,
  Search,
  LayoutTemplate,
  Palette as PaletteIcon,
} from "lucide-solid";
import {
  batch,
  lazy,
  createEffect,
  on,
  createSignal,
  createMemo,
  For,
  Show,
  onMount,
  onCleanup,
} from "solid-js";
import { Tabs } from "./Tabs";
import { isMarkdown, workspace, native, type Draft } from "./workspace";
import { paintTheme, savedTheme, toggleTheme } from "./lib/themes";
const Artifact = lazy(() => import("./viewers/Artifact"));
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { importImage, supportedImage } from "./images";
import { parseDocument, toggleTask, blank, type Block } from "./markdown";
import { copy, exportDoc, type Format } from "./clipboard";
import { shortcut, modes, templates, type Mode } from "./actions";
import { Sidebar, base } from "./sidebar";
import { Palette } from "./Palette";
import DocumentBlock from "./DocumentBlock";
import { editKey } from "./edit";
import "./styles/app.css";
import "./styles/article.css";

export default function App() {
  const benchmarking = import.meta.env.VITE_BENCH === "1";
  const mountStart = benchmarking ? performance.now() : 0;
  const [mode, setMode] = createSignal<Mode>(
    benchmarking ? "Write" : (localStorage.getItem("mode") as Mode) || "Read",
  );
  const [view, setView] = createSignal(blank());
  const [sidebar, setSidebar] = createSignal(
    localStorage.getItem("sidebar") !== "false",
  );
  const [outlineSetting, setOutline] = createSignal(
    !benchmarking && localStorage.getItem("outline") !== "false",
  );
  const [width, setWidth] = createSignal(window.innerWidth);
  const filesPanel = panelSize(
    "files",
    () => 244,
    () => 176,
    () => Math.max(176, Math.min(480, width() - 512)),
  );
  const mainWidth = () => width() - (sidebar() ? filesPanel.value() : 0);
  const wide = () => mainWidth() >= 900;
  const [paneWidth, setPaneWidth] = createSignal(Math.max(1, mainWidth()));
  const [stageHeight, setStageHeight] = createSignal(window.innerHeight - 100);
  const bottomReview = () => mainWidth() <= 810;
  const reviewPanel = panelSize(
    "review",
    () => 298,
    () => 232,
    () => Math.max(232, Math.min(480, mainWidth() - 510)),
  );
  const bottomPanel = panelSize(
    "comments-height",
    () => Math.max(230, stageHeight() * 0.46),
    () => Math.min(210, stageHeight() - 120),
    () => Math.max(210, stageHeight() - 134),
  );
  const outlinePanel = panelSize(
    "outline",
    () => 214,
    () => 164,
    () =>
      Math.max(
        164,
        Math.min(380, mainWidth() - (!wide() || mode() === "Split" ? 76 : 510)),
      ),
  );
  const splitMin = () =>
    Math.max(1, Math.min(248, Math.floor(paneWidth() / 2) - 1));
  const splitPanel = panelSize(
    "splitRatio",
    () => paneWidth() / 2,
    splitMin,
    () => Math.max(splitMin(), paneWidth() - splitMin() - 1),
    paneWidth,
  );
  const [floating, setFloating] = createSignal(false);
  const outline = () =>
    !review.shown() &&
    (floating() || (wide() && outlineSetting() && mode() !== "Split"));
  const [focus, setFocus] = createSignal(false);
  const [face, setFace] = createSignal(localStorage.getItem("face") || "serif");
  const [modal, setModal] = createSignal("");
  const [menu, setMenu] = createSignal("");
  const [toast, setToast] = createSignal("");
  const [words, setWords] = createSignal(0);
  const [chars, setChars] = createSignal(0);
  const [folded, setFolded] = createSignal(new Set<Block>());
  const [activeHeading, setActiveHeading] = createSignal<Block>();
  const [paragraph, setParagraph] = createSignal<Block>();
  const [dark, setDark] = createSignal(false);
  const [themeName, setThemeName] = createSignal("");
  const [empty, setEmpty] = createSignal(false);
  let renameDialog!: HTMLDialogElement,
    filename!: HTMLInputElement,
    closeDialog!: HTMLDialogElement,
    deleteDialog!: HTMLDialogElement;
  const [closing, setClosing] = createSignal<Draft>();
  const [formError, setFormError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [deleting, setDeleting] =
    createSignal<
      Awaited<ReturnType<ReturnType<typeof workspace>["prepareDelete"]>>
    >();
  const [trashList, setTrashList] = createSignal<Deleted[]>([]);
  const [undo, setUndo] = createSignal<{ entry: Deleted; dir: string }>();
  let editor!: HTMLTextAreaElement,
    reader!: HTMLDivElement,
    article!: HTMLElement,
    mirror!: HTMLDivElement,
    stage!: HTMLDivElement;
  let toastTimer: number,
    defer: number,
    selectionFrame = 0,
    scrollFrame = 0,
    inputPending = false;
  const notice = (s: string) => {
    setUndo(undefined);
    setToast(s);
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => setToast(""), 2700);
  };
  const ws = workspace(notice, display, leaving);
  const current = ws.current;
  const review = reviews(current, notice, focusPane);
  function holdComment(d: Draft) {
    if (!review.hasDraft(d)) return false;
    ws.select(d);
    review.setShown(true);
    queueMicrotask(() =>
      document.querySelector<HTMLTextAreaElement>(".review textarea")?.focus(),
    );
    notice("Save or cancel this comment first");
    return true;
  }
  function closeTab(d = current()) {
    if (!d || ws.picking() || closeDialog.open) return;
    if (review.saving()) {
      notice("Finishing your comment");
      return;
    }
    if (holdComment(d)) return;
    flushInput();
    if (!d.root && ws.dirty(d)) {
      setClosing(d);
      closeDialog.showModal();
      return;
    }
    void ws.closeTab(d).then(focusPane);
  }
  function confirmClose(choice: "save" | "discard") {
    const d = closing();
    if (!d || !closeDialog.open) return;
    closeDialog.close();
    void ws.closeTab(d, choice).then(focusPane);
  }
  const [selection, setSelection] = createSignal<{
    x: number;
    y: number;
    at: Anchor;
  }>();
  let marks: HTMLDivElement | undefined;
  const name = () => current()?.name ?? "";
  const activeRef = () =>
    current() ? ws.token(required(current(), "current()")) : "";
  const artifact = () => !!name() && !isMarkdown(name());
  const [content, setContent] = createSignal("");
  const [source, setSource] = createSignal(false);
  function preview(raw: boolean) {
    flushInput();
    const d = current();
    if (!d) return;
    d.source = raw;
    setSource(raw);
    if (raw) {
      editor.value = d.text;
      editor.setSelectionRange(d.caret, d.caret);
      editor.scrollTop = d.scroll;
      editor.focus({ preventScroll: true });
    } else {
      d.caret = editor.selectionStart;
      editor.value = "";
    }
  }
  createEffect(
    on(current, (d) => {
      if (!d) {
        setView(blank());
        editor.value = "";
        setWords(0);
        setChars(0);
        setContent("");
      }
    }),
  );
  const headings = createMemo(() => view().blocks.filter((b) => b.heading));
  const visible = createMemo(() => {
    const hidden = folded();
    let hide = false;
    return view().blocks.filter((b) => {
      if (b.depth && b.depth <= 2) {
        hide = b.depth === 2 && hidden.has(b);
        return true;
      }
      return !hide;
    });
  });
  const nodes = new Map<Block, HTMLElement>();
  const saveState = createMemo(() => {
    ws.version();
    const d = current();
    return !d
      ? ""
      : d.conflict
        ? "Disk changed"
        : d.readonly
          ? "Read only"
          : d.error
            ? "Save failed"
            : d.saving
              ? "Saving…"
              : d.fresh
                ? "New draft"
                : ws.dirty(d)
                  ? "Unsaved"
                  : native
                    ? "Saved"
                    : "In browser";
  });
  function leaving(d: Draft) {
    flushInput();
    if ((isMarkdown(d.name) && mode() !== "Read") || d.source) {
      d.caret = editor.selectionStart;
      d.end = editor.selectionEnd;
      d.direction = editor.selectionDirection;
    }
  }
  function display(d: Draft, live: boolean) {
    position = undefined;
    if (live) resetHistory(d);
    if (!live) {
      setSelection(undefined);
      setFloating(false);
      setMenu("");
    }
    const editing = live && (isMarkdown(d.name) ? mode() !== "Read" : d.source);
    const end = editing ? editor.selectionEnd : (d.end ?? d.caret);
    const direction = editing ? editor.selectionDirection : d.direction;
    const pos = editing ? editor.selectionStart : d.caret;
    const y = editing ? editor.scrollTop : d.scroll;
    if (!live) {
      mirror.textContent = "";
      nodes.clear();
      setView(blank());
      setFolded(new Set<Block>());
      setActiveHeading(undefined);
      setParagraph(undefined);
    }
    if (!isMarkdown(d.name)) {
      if (!live) {
        if (d.fresh) d.source = true;
        setSource(!!d.source);
        editor.value = "";
        setView(blank());
      }
      if (d.source) {
        editor.value = d.text;
        editor.setSelectionRange(pos, end, direction);
        editor.scrollTop = y;
        if (!live) editor.focus({ preventScroll: true });
      }
      setContent(d.text);
      setChars(d.text.length);
      return;
    }
    setContent("");
    if (!live && d.mode) setMode(d.mode);
    if (d.fresh) setMode("Write");
    // Scroll writes can force a full text layout. Only restore visible panes,
    // after changing their contents and updating the document status.
    if (mode() !== "Read") {
      editor.value = d.text;
      editor.setSelectionRange(pos, end, direction);
    } else if (!live) editor.value = "";
    update(d, live);
    if (mode() !== "Read" && (y || live)) editor.scrollTop = y;
    if (!live) {
      if (mode() !== "Write") reader.scrollTop = d.readScroll;
      focusPane();
    }
  }
  function anchor() {
    const top = reader.getBoundingClientRect().top;
    const els = article.children;
    let lo = 0,
      hi = els.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (required(els[mid], "els[mid]").getBoundingClientRect().bottom <= top)
        lo = mid + 1;
      else hi = mid;
    }
    const el = els[lo];
    if (!el) return;
    return {
      el,
      prev: els[lo - 1],
      top: el.getBoundingClientRect().top,

      y: reader.scrollTop,
    };
  }
  const counts = new WeakMap<Draft, { source: string; count: number }>();
  function update(d: Draft, live = false) {
    if (!isMarkdown(d.name)) {
      setContent(d.text);
      setChars(d.text.length);
      return;
    }
    const text = d.text;
    if (mode() === "Write" && outline()) {
      if (view().source !== text) {
        // In the editor, only the outline consumes parsed data. Don't build
        // HTML, checklist metadata or code bodies for an invisible preview.
        setView(
          parseDocument(text, view(), (raw) => {
            const h = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(raw);
            return {
              raw,
              html: "",
              depth: h?.[1]?.length,
              heading: h?.[2]?.replace(/[*_`]/g, ""),
            };
          }),
        );
      }
    } else if (mode() === "Write" && !outline()) {
      if (view().blocks.length) setView(blank());
    } else if (view().source !== text) {
      const previous = view();
      const point = live && reader.scrollTop ? anchor() : undefined;
      const next = parseDocument(text, previous);
      if (folded().size)
        setFolded(new Set([...folded()].filter((b) => next.offsets.has(b))));
      // A changed block has a new identity. Mount it with the correct opacity
      // before the next frame can start a dim-to-bright transition.
      batch(() => {
        setView(next);
        if (mode() === "Split" && focus()) syncSelection();
      });
      if (point) {
        if (point.el.isConnected)
          reader.scrollTop += point.el.getBoundingClientRect().top - point.top;
        else if (point.prev?.isConnected && point.prev.nextElementSibling)
          reader.scrollTop +=
            point.prev.nextElementSibling.getBoundingClientRect().top -
            point.top;
        else reader.scrollTop = point.y;
      }
      if (live && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        for (const b of next.blocks)
          if (!previous.offsets.has(b))
            nodes.get(b)?.animate(
              [
                {
                  background: "var(--highlight-pulse)",
                },
                { background: "transparent" },
              ],
              { duration: 950 },
            );
      }
    }
    let stats = counts.get(d);
    if (stats?.source !== text) {
      stats = {
        source: text,
        count: text.trim() ? text.trim().split(/\s+/).length : 0,
      };
      counts.set(d, stats);
    }
    setChars(text.length);
    setWords(stats.count);
    setEmpty(!text.trim());
    trackSelection();
    trackHeading();
  }
  let before: EditorRange | undefined,
    group = "",
    pendingUpdate = false;
  function beforeInput(e: InputEvent) {
    if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
      e.preventDefault();
      editCommand(e.inputType === "historyRedo" ? "redo" : "undo");
      return;
    }
    if (!inputPending) {
      before = selectionOf(editor);
      group = e.inputType;
    }
  }
  function commitEditor(d: Draft, saveHistory: boolean) {
    const value = editor.value;
    if (saveHistory) record(d, value, before, selectionOf(editor), group);
    before = undefined;
    group = "";
    d.pending = false;
    inputPending = false;
    ws.edit(
      d,
      d.base?.includes("\r\n") ? value.replaceAll("\n", "\r\n") : value,
    );
    pendingUpdate = true;
  }
  function flushInput() {
    clearTimeout(defer);
    const d = current();
    if (!d) return;
    if (inputPending) commitEditor(d, true);
    if (pendingUpdate) {
      pendingUpdate = false;
      update(d);
    }
  }
  function editCommand(id: string) {
    const d = current();
    if (
      !d ||
      editor.readOnly ||
      (artifact() && !source()) ||
      (!artifact() && mode() === "Read")
    )
      return;
    if (inputPending) commitEditor(d, true);
    const undo = id === "undo" || id === "redo";
    if (artifact() && !undo) return;
    const initial = selectionOf(editor);
    const change = undo
      ? historyEdit(d, id === "redo")
      : format(id, editor.value, initial);
    if (!change) return;
    apply(editor, change);
    before = initial;
    group = "command";
    commitEditor(d, !undo);
    clearTimeout(defer);
    defer = window.setTimeout(flushInput, 0);
    if (!undo && id === "link") editor.focus({ preventScroll: true });
  }
  function input() {
    const d = current();
    if (d) {
      d.revision++;
      d.pending = true;
    }
    inputPending = true;
    clearTimeout(defer);
    defer = window.setTimeout(flushInput, 36);
  }
  function dropOffset(e: DragEvent) {
    // The textarea's internal text nodes aren't exposed to hit testing.
    const probe = mirror.cloneNode(false) as HTMLDivElement;
    probe.textContent = editor.value;
    probe.style.cssText = "visibility:visible;opacity:0;pointer-events:auto";
    mirror.after(probe);
    probe.scrollTop = editor.scrollTop;
    const range = caretRangeAt(e.clientX, e.clientY);
    const offset =
      range?.startContainer === probe.firstChild
        ? range.startOffset
        : editor.selectionStart;
    probe.remove();
    return offset;
  }
  async function dropImages(e: DragEvent) {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length || artifact()) return;
    e.preventDefault();
    const d = current();
    if (!d || editor.readOnly || mode() === "Read") return;
    if (!files.every(supportedImage)) {
      notice("Drop PNG, JPEG, GIF, WebP or SVG images");
      return;
    }
    flushInput();
    const at = dropOffset(e);
    const text = d.text;
    try {
      if (!d.root && !(await ws.save(d, true))) return;
      if (d.registration) await d.registration;
      const { root, name } = d;
      const links = [];
      for (const file of files) links.push(await importImage(root, name, file));
      if (
        current() !== d ||
        d.pending ||
        d.text !== text ||
        d.name !== name ||
        d.root !== root ||
        editor.readOnly ||
        mode() === "Read" ||
        closeDialog.open
      ) {
        notice("Document changed. Drop the image again.");
        return;
      }
      before = selectionOf(editor);
      group = "insertFromDrop";
      editor.setRangeText(links.join("\n\n"), at, at, "end");
      commitEditor(d, true);
      flushInput();
      focusPane();
    } catch (e) {
      notice("Couldn’t add image. " + String(e));
    }
  }
  function focusPane() {
    if (
      modal() ||
      menu() ||
      renameDialog?.open ||
      deleteDialog?.open ||
      closeDialog?.open
    )
      return;
    if (review.shown() && review.composer()) {
      const input =
        document.querySelector<HTMLTextAreaElement>(".review textarea");
      if (input) {
        input.focus({ preventScroll: true });
        return;
      }
    }
    if (artifact()) {
      if (source()) editor.focus({ preventScroll: true });
      else
        document
          .querySelector<HTMLElement>(
            ".artifact [tabindex]:not([role=separator]),.artifact iframe",
          )
          ?.focus({ preventScroll: true });
      return;
    }
    if (mode() !== "Read") {
      if (document.activeElement !== editor)
        editor.focus({ preventScroll: true });
    } else reader.focus({ preventScroll: true });
  }
  function visibleBlock(fraction: number) {
    const box = reader.getBoundingClientRect(),
      at = box.top + fraction * box.height;
    let best: Block | undefined,
      distance = Infinity;
    for (const b of visible()) {
      const rect = nodes.get(b)?.getBoundingClientRect();
      if (!rect || rect.bottom < box.top) continue;
      if (rect.top >= box.bottom) break;
      const gap = Math.max(0, rect.top - at, at - rect.bottom);
      if (gap < distance) {
        best = b;
        distance = gap;
        if (!gap) break;
      }
    }
    return best;
  }
  let position:
    | { el: Element; top: number; y: number; width: number; height: number }
    | undefined;
  function rememberPosition() {
    if (reader.scrollTop < 2) {
      position = undefined;
      return;
    }
    const hit = anchor();
    if (!hit) {
      position = undefined;
      return;
    }
    const top = reader.getBoundingClientRect().top;
    const next = hit.el.nextElementSibling;
    const el =
      next && hit.top < top - 1 && next.getBoundingClientRect().top - top < 90
        ? next
        : hit.el;
    position = {
      el,
      top: el.getBoundingClientRect().top - top,
      y: reader.scrollTop,
      width: reader.clientWidth,
      height: reader.scrollHeight,
    };
  }
  function restorePosition() {
    if (mode() === "Write" || artifact() || !current()) return;
    if (
      position?.el.isConnected &&
      (position.width !== reader.clientWidth ||
        position.height !== reader.scrollHeight ||
        Math.abs(reader.scrollTop - position.y) < 2)
    ) {
      const drift =
        position.el.getBoundingClientRect().top -
        reader.getBoundingClientRect().top -
        position.top;
      if (Math.abs(drift) > 0.75) reader.scrollTop += drift;
    }
    const pinned = position;
    rememberPosition();
    if (
      pinned &&
      position?.el === pinned.el &&
      document.documentElement.dataset["resizing"]
    )
      position.top = pinned.top;
    trackHeading();
  }
  function trackHeading() {
    if (scrollFrame || mode() === "Write" || artifact()) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (mode() === "Write" || artifact()) return;
      if (
        !position ||
        (!document.documentElement.dataset["resizing"] &&
          position.width === reader.clientWidth &&
          position.height === reader.scrollHeight)
      )
        rememberPosition();
      const edge = reader.getBoundingClientRect().top + 110;
      if (focus() && mode() === "Read") setParagraph(visibleBlock(0.36));
      if (!outline()) return;
      let active: Block | undefined =
        headings().find((b) => b.depth === 2) ?? headings()[0];
      for (const b of headings()) {
        if (b.depth === 1) continue;
        const el = nodes.get(b);
        if (el && el.getBoundingClientRect().top <= edge) active = b;
      }
      if (
        reader.scrollTop > 0 &&
        reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 2
      )
        active = headings()
          .filter((b) => nodes.has(b))
          .at(-1);
      setActiveHeading(active);
    });
  }
  function syncSelection() {
    const start = sourceOffset(editor.selectionStart);
    const doc = view();
    let active: Block | undefined, heading: Block | undefined;
    for (const b of doc.blocks) {
      if (required(doc.offsets.get(b), "doc.offsets.get(b)") > start) break;
      active = b;
      if (b.heading) heading = b;
    }
    if (heading) setActiveHeading(heading);
    if (focus()) setParagraph(active);
  }
  function trackSelection() {
    if (selectionFrame || mode() === "Read" || (!focus() && !outline())) return;
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = 0;
      if (mode() === "Read" || artifact()) return;
      // While input is deferred the preview still has the previous offsets.
      if (!inputPending && !pendingUpdate) syncSelection();
      if (!focus()) return;
      const text = editor.value;
      const a =
        text.lastIndexOf("\n\n", Math.max(0, editor.selectionStart - 2)) + 2;
      const end = text.indexOf("\n\n", editor.selectionStart);
      mirror.textContent = text.slice(0, a === 1 ? 0 : a);
      const span = document.createElement("span");
      span.textContent =
        text.slice(a === 1 ? 0 : a, end === -1 ? text.length : end) || "\u200b";
      mirror.append(span);
      const y = span.offsetTop - editor.scrollTop;
      editor.style.setProperty("--start", y + "px");
      editor.style.setProperty("--end", y + span.offsetHeight + "px");
    });
  }
  function editorOffset(at: number) {
    const text = current()?.text;
    return text?.includes("\r\n")
      ? text.slice(0, at).replaceAll("\r\n", "\n").length
      : at;
  }
  function sourceOffset(at: number) {
    const text = current()?.text;
    return text?.includes("\r\n")
      ? at + (editor.value.slice(0, at).match(/\n/g)?.length ?? 0)
      : at;
  }
  function seekEditor(from: number, to = from) {
    const at = editorOffset(from);
    editor.setSelectionRange(at, editorOffset(to));
    mirror.textContent = editor.value.slice(0, at);
    const marker = document.createElement("span");
    marker.textContent = "\u200b";
    mirror.append(marker);
    editor.scrollTop = marker.offsetTop - 48;
  }
  function jump(b: Block, at = view().offsets.get(b) ?? 0, length = 0) {
    setFloating(false);
    position = undefined;
    if (mode() !== "Write") {
      if (!nodes.has(b)) setFolded(new Set<Block>());
      nodes.get(b)?.scrollIntoView({ block: "start", behavior: "instant" });
    }
    if (mode() !== "Read") seekEditor(at, at + length);
    setActiveHeading(b);
    setParagraph(b);
    focusPane();
  }
  function changeMode(m: Mode) {
    flushInput();
    const old = mode();
    position = undefined;
    const d = current();
    const ratio =
      old === "Write" && m !== "Write"
        ? editor.scrollTop /
          Math.max(1, editor.scrollHeight - editor.clientHeight)
        : 0;
    setFloating(false);
    const readingPosition =
      old === "Read" && m !== "Read" && reader.scrollTop > 0
        ? anchor()
        : undefined;
    const readOffset = readingPosition
      ? view().offsets.get(
          required(
            visible()[
              Array.prototype.indexOf.call(article.children, readingPosition.el)
            ],
            "visible()[\n            Array.prototype.indexOf.call(article.children, readingPosition.el)\n          ]",
          ),
        )
      : undefined;
    if (old !== m && (m === "Write" || old === "Write")) {
      setView(blank());
      setFolded(new Set<Block>());
      setParagraph(undefined);
      setActiveHeading(undefined);
    }
    setMode(m);
    if (d && isMarkdown(d.name)) {
      d.mode = m;
      if (m === "Read" && old !== "Read") {
        d.caret = editor.selectionStart;
        d.end = editor.selectionEnd;
        d.direction = editor.selectionDirection;
        editor.value = "";
      } else if (old === "Read" && m !== "Read") {
        editor.value = d.text;
        editor.setSelectionRange(d.caret, d.end ?? d.caret, d.direction);
        if (d.scroll && !readingPosition) editor.scrollTop = d.scroll;
      }
    }
    if (
      readOffset !== undefined &&
      editor.selectionStart === editor.selectionEnd
    ) {
      const normalized =
        d?.text.slice(0, readOffset).replaceAll("\r\n", "\n").length ??
        readOffset;
      editor.setSelectionRange(normalized, normalized);
      mirror.textContent = editor.value.slice(0, normalized);
      const top = document.createElement("span");
      top.textContent = "\u200b";
      mirror.append(top);
      editor.scrollTop = top.offsetTop - 48;
    }
    if (!benchmarking) localStorage.setItem("mode", m);
    if (d) update(d);
    if (old === "Write" && m !== "Write")
      reader.scrollTop = ratio * (reader.scrollHeight - reader.clientHeight);
    if (m === "Read" && focus()) setParagraph(visibleBlock(0.36));
    focusPane();
  }
  function applyTheme(theme: string) {
    localStorage.setItem("theme", theme);
    const active = paintTheme(theme);
    setDark(active.dark);
    setThemeName(theme === "system" ? "System" : active.label);
    if (theme !== "system")
      localStorage.setItem(active.dark ? "lastDark" : "lastLight", theme);
    if (native)
      void getCurrentWindow().setTheme(
        theme === "system" ? null : dark() ? "dark" : "light",
      );
  }
  let returnFocus: HTMLElement | undefined, commandAnchor: Anchor | undefined;
  function dismiss() {
    const target = returnFocus;
    returnFocus = undefined;
    commandAnchor = undefined;
    close();
    if (target?.isConnected && target !== document.body)
      target.focus({ preventScroll: true });
  }
  function close() {
    if (modal() === "themes") {
      delete document.documentElement.dataset["preview"];
      paintTheme(savedTheme());
    }
    setModal("");
    setMenu("");
    focusPane();
  }
  const anchors = createMemo(() => {
    const notes = review.open();
    const found = new Set<Block>();
    if (notes.length) {
      const doc = view();
      for (const note of notes) {
        if (!needle(note, doc.source)) continue;
        const pos = locate(note, doc.source);
        const last = pos + needle(note, doc.source).length;
        for (const block of doc.blocks) {
          const start = required(
            doc.offsets.get(block),
            "doc.offsets.get(block)",
          );
          if (start >= last) break;
          if (start + block.raw.length > pos) found.add(block);
        }
      }
    }
    return found;
  });
  function selectedAnchor() {
    const d = current();
    if (!d || artifact()) return;
    const sel = window.getSelection();
    if (
      mode() !== "Write" &&
      sel?.anchorNode &&
      !sel.isCollapsed &&
      sel.rangeCount > 0 &&
      article.contains(sel.anchorNode)
    ) {
      const block = [...nodes.entries()].find(([, el]) =>
        el.contains(sel.getRangeAt(0).startContainer),
      )?.[0];
      if (block) {
        const range = sel.getRangeAt(0),
          quote = sel.toString().trim();
        const el = required(nodes.get(block), "nodes.get(block)");
        const content = el.querySelector(".markup,pre code") ?? el;
        const start = range.cloneRange();
        start.selectNodeContents(content);
        start.setEnd(range.startContainer, range.startOffset);
        const read = (range: globalThis.Range) => {
          const clone = range.cloneContents();
          clone.querySelectorAll("[aria-hidden=true]").forEach((n) => {
            n.remove();
          });
          return clone.textContent ?? "";
        };
        const fragment = document.createRange();
        fragment.selectNodeContents(content);
        const offset =
          read(start).length +
          (sel.toString().length - sel.toString().trimStart().length);
        const last = visible().find((b) =>
          nodes.get(b)?.contains(range.endContainer),
        );
        let raw = block.raw,
          rendered = read(fragment);
        if (last && last !== block) {
          const blocks = visible().slice(
            visible().indexOf(block),
            visible().indexOf(last) + 1,
          );
          rendered = blocks
            .map((b) => {
              const node = required(nodes.get(b), "nodes.get(b)");
              const r = document.createRange();
              r.selectNodeContents(
                node.querySelector(".markup,pre code") ?? node,
              );
              return read(r);
            })
            .join("\n\n");
          raw = d.text.slice(
            view().offsets.get(block),
            required(view().offsets.get(last), "view().offsets.get(last)") +
              last.raw.length,
          );
        }
        const span = sourceSlice(raw, rendered, offset, quote);
        const result = makeAnchor(
          d.text,
          (view().offsets.get(block) ?? 0) + (span?.pos ?? 0),
          quote || block.raw,
        );
        if (span && span.value !== result.quote) result.sourceText = span.value;
        return result;
      }
    }
    if (mode() === "Read") {
      const clicked = paragraph(),
        rect = clicked && nodes.get(clicked)?.getBoundingClientRect(),
        box = reader.getBoundingClientRect();
      const b =
        rect && rect.bottom > box.top && rect.top < box.bottom
          ? clicked
          : visibleBlock(0.24);
      if (b) return makeAnchor(d.text, view().offsets.get(b) ?? 0, b.raw);
    }
    const at = editor.selectionStart;
    return makeAnchor(
      d.text,
      sourceOffset(at),
      d.text.slice(sourceOffset(at), sourceOffset(editor.selectionEnd)),
    );
  }
  function startReview(at = selectedAnchor()) {
    if (current() && !current()?.root) {
      notice("Choose a save location before adding comments");
      return;
    }
    if (current()?.fresh && !current()?.text) {
      notice("Write something before adding a comment");
      return;
    }
    setSelection(undefined);
    if (!at) {
      notice("Open a Markdown file to add comments");
      return;
    }
    if (modal()) close();
    review.begin(at);
  }
  function reviewJump(note: Anchor) {
    const text = current()?.text ?? "",
      pos = locate(note, text),
      length = needle(note, text).length;
    if (!length)
      notice("The quoted text has changed. Showing its previous location.");
    if (mode() === "Write") {
      seekEditor(pos, pos + length);
      focusPane();
      return;
    }
    const doc = view(),
      b = doc.blocks.findLast(
        (b) => required(doc.offsets.get(b), "doc.offsets.get(b)") <= pos,
      );
    if (b) jump(b, pos, length);
  }
  function showSelection(e: PointerEvent) {
    const target = e.target as Element;
    if (target.closest(".selection-note")) return;
    setSelection(undefined);
    const selected =
      target === editor
        ? editor.selectionStart !== editor.selectionEnd
        : article.contains(target) && !window.getSelection()?.isCollapsed;
    if (selected) {
      const at = selectedAnchor();
      if (at)
        setSelection({
          x: Math.max(6, Math.min(e.clientX, window.innerWidth - 130)),
          y: Math.max(6, e.clientY - 48),
          at,
        });
    }
  }
  createEffect(() => {
    const d = current();
    const notes = review.open();
    if (!d || !notes.length || mode() === "Read") {
      marks = undefined;
      return;
    }
    ws.version();
    const text = d.text.replaceAll("\r\n", "\n");
    const ranges = notes
      .map((n) => ({
        at: editorOffset(locate(n, d.text)),
        size: needle(n, d.text).replaceAll("\r\n", "\n").length,
      }))
      .filter((n) => n.size > 0)
      .sort((a, b) => a.at - b.at);
    queueMicrotask(() => {
      if (!marks || current() !== d) return;
      const fragment = document.createDocumentFragment();
      let prev = 0;
      for (const { at, size } of ranges) {
        if (at < prev) continue;
        const mark = document.createElement("mark");
        mark.textContent = text.slice(at, at + size);
        fragment.append(text.slice(prev, at), mark);
        prev = at + size;
      }
      marks.replaceChildren(fragment);
      marks.scrollTop = editor.scrollTop;
    });
  });
  async function askDelete(target = activeRef()) {
    flushInput();
    close();
    setSelection(undefined);
    if (!target) {
      notice("Choose a file first");
      return;
    }
    if (review.saving()) {
      notice("Wait for your comment to finish saving");
      return;
    }
    const open = ws.lookup(target);
    if (open && holdComment(open)) return;
    try {
      const request = await ws.prepareDelete(target);
      if (request.tab?.conflict) {
        ws.select(request.tab);
        notice("Resolve the disk changes before deleting");
        return;
      }
      setToast("");
      setUndo(undefined);
      setDeleting(request);
      setFormError("");
      deleteDialog.showModal();
      deleteDialog.querySelector("button")?.focus();
    } catch (e) {
      notice(String(e));
    }
  }
  async function confirmDelete() {
    const target = deleting();
    if (!target || busy()) return;
    setBusy(true);
    setFormError("");
    try {
      const entry = await ws.trash(target);
      deleteDialog.close();
      if (entry) {
        notice("Moved " + base(entry.name) + " to Trash");
        setUndo({ entry, dir: target.dir });
        clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => setToast(""), 8500);
      } else notice("Closed blank draft");
    } catch (e) {
      setFormError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function submitRename() {
    if (busy()) return;
    setBusy(true);
    try {
      const problem = await ws.rename(filename.value);
      if (problem) {
        setFormError(problem);
        filename.focus();
      } else renameDialog.close();
    } finally {
      setBusy(false);
    }
  }
  function run(action: string) {
    if (closeDialog.open) {
      if (action === "close") closeDialog.close();
      if (action === "save") confirmClose("save");
      return;
    }
    if (Object.hasOwn(editing, action)) {
      if (
        (action === "undo" || action === "redo") &&
        document.activeElement !== editor &&
        document.activeElement?.matches("input,textarea") &&
        !modal()
      ) {
        nativeEdit(action);
        return;
      }
      if (modal()) close();
      editCommand(action);
      return;
    }
    if (deleteDialog?.open || renameDialog?.open) {
      if (action === "close" && !busy())
        (deleteDialog.open ? deleteDialog : renameDialog).close();
      return;
    }
    flushInput();
    if (
      !modal() &&
      [
        "files",
        "commands",
        "templates",
        "themes",
        "settings",
        "copy",
        "keys",
        "trash",
      ].includes(action)
    ) {
      returnFocus = document.activeElement as HTMLElement;
      commandAnchor = action === "commands" ? selectedAnchor() : undefined;
    }
    if (action === "comment") {
      setMenu("");
      startReview(modal() === "commands" ? commandAnchor : undefined);
      return;
    }
    close();
    if (
      !current() &&
      [
        "rename",
        "save",
        "delete",
        "mode",
        "copy",
        "focus",
        "outline",
        "comment",
        "feedback",
      ].includes(action)
    )
      return;
    if (action === "close-folder") return void ws.folder("close");
    if (action === "delete") return void askDelete();
    if (action === "reopen") return void ws.reopen();
    if (action === "trash")
      return void ws
        .deleted()
        .then((entries) => {
          setTrashList(entries);
          setModal("trash");
        })
        .catch((e: unknown) => {
          notice(String(e));
        });
    if (action.startsWith("restore:")) {
      const entry = trashList()[Number(action.slice(8))];
      if (entry) void ws.restoreDeleted(entry);
      return;
    }
    if (action === "feedback") return void review.send();
    const d = current();
    if (action.startsWith("theme:")) {
      applyTheme(action.slice(6));
      return;
    }
    if (action === "close") {
      closeTab();
      return;
    }
    if (action === "prev" || action === "next") {
      ws.cycle(action === "next" ? 1 : -1);
      return;
    }
    if (action === "install") {
      if (!native) {
        notice("Install the CLI from the desktop app");
        return;
      }
      void invoke<string>("install_cli")
        .then((path) => {
          notice("Installed " + path);
        })
        .catch((e: unknown) => {
          notice(String(e));
        });
      return;
    }
    if (artifact() && action.startsWith("mode:")) {
      preview(action === "mode:Write");
      return;
    }
    if (artifact() && action === "mode") {
      preview(!source());
      return;
    }
    if (artifact() && (action === "copy" || action.startsWith("export:"))) {
      void copy(content())
        .then(() => {
          notice("Source copied");
        })
        .catch(() => {
          notice("Couldn’t access clipboard");
        });
      return;
    }
    if (action.startsWith("open:")) return void ws.open(action.slice(5));
    if (action.startsWith("mode:")) {
      changeMode(action.slice(5) as Mode);
      return;
    }
    if (action.startsWith("export:")) {
      if (!d) return;
      const format = action.slice(7) as Format;
      const doc =
        mode() !== "Write" && view().source === d.text
          ? view()
          : parseDocument(d.text);
      void exportDoc(doc, format)
        .then(() => {
          notice(format + " copied");
        })
        .catch(() => {
          notice("Couldn’t access the clipboard");
        });
      return;
    }
    if (action === "new" || action.startsWith("template:")) {
      if (d && isMarkdown(d.name)) d.mode = mode();
      const title = action.slice(9);
      ws.create(
        templates[title] || "",
        title.replace(" / ", " ") || "Untitled",
      );
      focusPane();
      return;
    }
    switch (action) {
      case "pick":
      case "file":
        void ws.folder(action);
        break;
      case "rename":
        if (d) {
          setFormError("");
          filename.value = base(d.name).slice(0, base(d.name).lastIndexOf("."));
          renameDialog.showModal();
          filename.select();
        }
        break;
      case "save":
        if (d)
          void ws.save(d, true).then((ok) => {
            if (ok) notice(native ? "Saved to disk" : "Saved in browser");
          });
        break;
      case "mode":
        changeMode(
          required(
            modes[(modes.indexOf(mode()) + 1) % 3],
            "modes[(modes.indexOf(mode()) + 1) % 3]",
          ),
        );
        break;
      case "sidebar":
        localStorage.setItem("sidebar", String(setSidebar(!sidebar())));
        break;
      case "outline": {
        const opening = !outline();
        if (review.shown()) review.setShown(false);
        if (!wide() || mode() === "Split") setFloating(opening);
        else {
          setFloating(false);
          localStorage.setItem("outline", String(setOutline(opening)));
        }
        if (d) update(d);
        if (opening) {
          if (!headings().length) {
            setFloating(false);
            notice("Add a heading to use the outline");
          } else
            (
              document.querySelector<HTMLButtonElement>(
                ".outline>button[aria-current]",
              ) ?? document.querySelector<HTMLButtonElement>(".outline>button")
            )?.focus();
        }
        break;
      }
      case "theme":
        applyTheme(toggleTheme());
        break;
      case "system":
        applyTheme("system");
        break;
      case "serif":
      case "sans":
        setFace(action);
        localStorage.setItem("face", action);
        break;
      case "focus":
        setFocus(!focus());
        if (mode() === "Read") setParagraph(visibleBlock(0.36));
        trackSelection();
        break;
      case "themes":
      case "settings":
      case "templates":
      case "commands":
      case "files":
      case "copy":
      case "keys":
        setModal(action);
        break;
    }
  }
  function keydown(e: KeyboardEvent) {
    if (closeDialog.open) {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        !e.isComposing
      ) {
        if (e.code === "KeyD" || e.code === "KeyS" || e.code === "KeyW") {
          e.preventDefault();
          if (e.code === "KeyW") closeDialog.close();
          else if (!e.repeat)
            confirmClose(e.code === "KeyD" ? "discard" : "save");
        }
      }
      return;
    }
    if (
      !modal() &&
      !renameDialog.open &&
      current()?.conflict &&
      e.key === "Tab" &&
      e.target === editor
    ) {
      e.preventDefault();
      document.querySelector<HTMLButtonElement>(".warning button")?.focus();
      return;
    }
    if (e.isComposing) return;
    if (e.key === "Escape" && modal()) {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
      return;
    }
    if (e.key === "Escape" && document.documentElement.dataset["resizing"])
      return;
    if (e.key === "Escape") {
      setSelection(undefined);
      if (
        floating() &&
        !modal() &&
        !menu() &&
        !(e.target as Element)?.closest?.(".review")
      ) {
        setFloating(false);
        focusPane();
        e.preventDefault();
        return;
      }
    }
    if (floating() && e.target === editor && !e.metaKey && !e.ctrlKey)
      setFloating(false);
    if (e.target === editor && !editor.readOnly) {
      const style = editingKey(e);
      if (style && (!artifact() || style === "undo" || style === "redo")) {
        e.preventDefault();
        e.stopPropagation();
        setSelection(undefined);
        editCommand(style);
        return;
      }
    }
    if (e.target === editor) {
      if (selection()) setSelection(undefined);
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        e.key !== "Escape" &&
        !(current()?.conflict && e.key === "Tab")
      ) {
        if (!editor.readOnly) editKey(e, editor);
        return;
      }
    }
    if (
      (e.target as Element)?.closest?.(".review textarea") &&
      ["Escape", "Enter"].includes(e.key)
    )
      return;
    const action = shortcut(e);
    if (renameDialog.open || deleteDialog.open) {
      if (action === "close") {
        e.preventDefault();
        run("close");
      }
      if (e.key === "Escape" && busy()) e.preventDefault();
      return;
    }
    if (action) {
      e.preventDefault();
      e.stopPropagation();
      run(action);
      return;
    }
    if (e.key === "Escape" && menu()) {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (modal()) return;
    const inOutline =
      e.target instanceof Element && e.target.closest(".outline");
    if (inOutline && e.key === "Escape") {
      setFloating(false);
      focusPane();
      return;
    }
    if ((menu() || inOutline) && ["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      const buttons = [
        ...document.querySelectorAll<HTMLButtonElement>(
          inOutline ? ".outline>button" : ".popover button",
        ),
      ];
      buttons[
        (buttons.indexOf(document.activeElement as HTMLButtonElement) +
          (e.key === "ArrowDown" ? 1 : -1) +
          buttons.length) %
          buttons.length
      ]?.focus();
      return;
    }
    if (e.target === editor && !editor.readOnly) editKey(e, editor);
  }
  async function quit() {
    if (closeDialog.open || ws.picking()) return;
    flushInput();
    if (busy() || review.saving()) {
      notice("A file operation is in progress");
      return;
    }
    if (ws.tabs().some(holdComment)) return;
    if (await ws.flush()) await invoke("finish");
  }
  onMount(() => {
    const geometry = new ResizeObserver(restorePosition);
    geometry.observe(reader);
    geometry.observe(article);
    onCleanup(() => {
      geometry.disconnect();
    });
    const sizes = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === stage) {
          if (entry.contentRect.width > 0)
            setPaneWidth(entry.contentRect.width);
        } else setStageHeight(entry.contentRect.height);
      }
    });
    sizes.observe(stage);
    sizes.observe(required(stage.parentElement, "stage.parentElement"));
    onCleanup(() => {
      sizes.disconnect();
    });
    const ctrl = new AbortController(),
      signal = ctrl.signal;
    const handlers: (() => void)[] = [];
    onCleanup(() => {
      ctrl.abort();
      handlers.forEach((f) => {
        f();
      });
      clearTimeout(toastTimer);
      clearTimeout(defer);
      cancelAnimationFrame(selectionFrame);
      cancelAnimationFrame(scrollFrame);
    });
    applyTheme(savedTheme());
    matchMedia("(prefers-color-scheme:dark)").addEventListener(
      "change",
      () => {
        if (savedTheme() === "system" && modal() !== "themes")
          applyTheme("system");
      },
      { signal },
    );
    document.addEventListener("pointerup", showSelection, { signal });
    document.addEventListener(
      "scroll",
      () => {
        setSelection(undefined);
      },
      {
        capture: true,
        signal,
      },
    );
    window.addEventListener("keydown", keydown, { capture: true, signal });
    window.addEventListener(
      "resize",
      () => {
        setWidth(window.innerWidth);
        trackSelection();
      },
      { signal },
    );
    document.addEventListener("selectionchange", trackSelection, { signal });
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!(e.target as Element).closest(".pop-anchor")) setMenu("");
        if (
          floating() &&
          !modal() &&
          !(e.target as Element).closest(".outline-panel,.outline-toggle")
        )
          setFloating(false);
      },
      { signal },
    );
    window.addEventListener(
      "blur",
      () => {
        flushInput();
        if (current()) void ws.save(required(current(), "current()"));
      },
      { signal },
    );
    const keep = (f: () => void) => {
      if (signal.aborted) f();
      else handlers.push(f);
    };
    void Promise.all([
      ws.folder(),
      ...(native
        ? [
            ws.watch(),
            listen<string>("menu-action", ({ payload }) => {
              if (
                (payload === "undo" || payload === "redo") &&
                document.activeElement !== editor &&
                document.activeElement?.matches("input,textarea")
              ) {
                nativeEdit(payload);
                return;
              }
              run(payload);
            }).then(keep),
            listen("request-quit", () => {
              void quit().catch((error: unknown) => {
                notice(String(error));
              });
            }).then(keep),
          ]
        : []),
    ])
      .then(async () => {
        if (native) {
          await getCurrentWindow().show();
          await getCurrentWindow().setFocus();
          focusPane();
        }
        if (benchmarking) {
          const verifyOnly = await invoke<boolean>("report", {
            data: {
              stage: "ready",
              focus: document.activeElement === editor,
              visibility: document.visibilityState,
              appMs: performance.now() - mountStart,
              pageMs: performance.now(),
            },
          });
          if (await invoke<string>("scenario")) {
            await (await import("../bench/flow")).flow(ws, run);
            return;
          }
          void import("../bench/client")
            .then((m) => m.start(ws, run, changeMode, verifyOnly))
            .catch((err: unknown) =>
              invoke("report", { data: { error: String(err) } }),
            );
        }
      })
      .catch((error: unknown) => {
        notice(String(error));
      });
  });
  function blockClick(e: MouseEvent, b: Block) {
    setParagraph(b);
    const target = e.target as Element;
    const link = target.closest("a");
    if (link) {
      e.preventDefault();
      const href = link.getAttribute("href") || "";
      if (href.startsWith("#")) {
        const b = headings().find(
          (h) =>
            "#" +
              h.heading
                ?.toLowerCase()
                .replace(/[^\p{L}\p{N}\s-]/gu, "")
                .replace(/\s+/g, "-") ===
            href,
        );
        if (b) jump(b);
      } else if (href)
        void copy(href)
          .then(() => {
            notice("Link copied");
          })
          .catch(() => {
            notice("Couldn’t copy link");
          });
    }
    if (target instanceof HTMLInputElement) {
      const d = current();
      if (!d || d.readonly || view().source !== d.text) {
        e.preventDefault();
        return;
      }
      const i = [
        ...required(nodes.get(b), "nodes.get(b)").querySelectorAll("input"),
      ].indexOf(target);
      const text = toggleTask(view(), b, i),
        at = view().offsets.get(b);
      const y = reader.scrollTop;
      const range =
        mode() === "Read"
          ? {
              start: d.caret,
              end: d.end ?? d.caret,
              direction: d.direction ?? "none",
            }
          : selectionOf(editor);
      record(d, text.replaceAll("\r\n", "\n"), range, range, "checkbox");
      ws.edit(d, text, true);
      if (mode() !== "Read") {
        const { selectionStart, selectionEnd, selectionDirection, scrollTop } =
          editor;
        editor.value = text;
        editor.setSelectionRange(
          selectionStart,
          selectionEnd,
          selectionDirection,
        );
        editor.scrollTop = scrollTop;
      }
      update(d, true);
      reader.scrollTop = y;
      const next = view().blocks.find((n) => view().offsets.get(n) === at);
      if (next)
        nodes
          .get(next)
          ?.querySelectorAll("input")
          [i]?.focus({ preventScroll: true });
    }
  }
  createEffect(
    on(wide, (enough) => {
      if (enough && floating() && mode() !== "Split") {
        setOutline(true);
        setFloating(false);
      }
    }),
  );
  createEffect(
    on(outline, (enabled) => {
      const d = current();
      if (d && isMarkdown(d.name) && mode() === "Write" && !inputPending)
        update(d);
      if (enabled) trackHeading();
    }),
  );
  createEffect(
    on(
      () => [activeHeading(), outline(), outlinePanel.value()],
      () => {
        if (!outline()) return;
        const item = document.querySelector<HTMLElement>(
          ".outline>[aria-current]",
        );
        if (!item) return;
        const nav = required(item.parentElement, "item.parentElement");
        if (nav.contains(document.activeElement)) return;
        const top =
          item.getBoundingClientRect().top - nav.getBoundingClientRect().top;
        if (top < 42 || top + item.offsetHeight > nav.clientHeight - 12)
          nav.scrollTop += top - nav.clientHeight * 0.4;
      },
    ),
  );
  const outlineItems = createMemo(() =>
    headings().filter(
      (b) => b.depth !== 1 || !headings().some((h) => h.depth === 2),
    ),
  );
  function pop(type: string) {
    setMenu(menu() === type ? "" : type);
    if (menu())
      document.querySelector<HTMLButtonElement>(".popover button")?.focus();
  }
  return (
    <div class="shell" data-face={face()} data-mode={mode()}>
      <Show when={sidebar()}>
        <Sidebar
          panel={filesPanel}
          theme={themeName()}
          root={ws.root()}
          files={ws.files()}
          active={activeRef()}
          external={ws.external()}
          title={ws.title}
          remove={(n) => void askDelete(n)}
          open={(n) => {
            flushInput();
            if (n === activeRef()) focusPane();
            else void ws.open(n);
          }}
          run={run}
          status={(n) => {
            ws.version();
            const d = ws.lookup(n);
            return d?.conflict ? "!" : d && ws.dirty(d) ? "•" : "";
          }}
        />
      </Show>
      <main>
        <header class="bar">
          <Show when={!sidebar()}>
            <button
              title="Show sidebar  ⌘\\"
              onClick={() => {
                run("sidebar");
              }}
            >
              <PanelLeft size={17} />
            </button>
          </Show>
          <Show
            when={current()}
            fallback={
              <div class="empty-tools">
                <button
                  title="Switch theme"
                  onClick={() => {
                    run("themes");
                  }}
                >
                  <PaletteIcon size={16} />
                  {themeName()}
                </button>
              </div>
            }
          >
            <div class="path">
              <button
                title="Open folder"
                onClick={() => {
                  run("pick");
                }}
              >
                <FolderOpen size={16} />
                <span>{base(ws.root()) || "Open Editors"}</span>
              </button>
              <ChevronRight size={13} />
              <button
                title="Quick open  ⌘P"
                onClick={() => {
                  run("files");
                }}
              >
                {current()
                  ? ws.label(required(current(), "current()"))
                  : "Kern"}
              </button>
            </div>
            <div class="modes">
              <Show
                when={!artifact()}
                fallback={
                  <>
                    <button
                      aria-pressed={!source()}
                      onClick={() => {
                        preview(false);
                      }}
                    >
                      Preview
                    </button>
                    <button
                      aria-pressed={source()}
                      onClick={() => {
                        preview(true);
                      }}
                    >
                      Source
                    </button>
                  </>
                }
              >
                <For each={modes}>
                  {(m) => (
                    <button
                      title={m + "  ⌘E"}
                      aria-label={m}
                      aria-pressed={mode() === m}
                      onClick={() => {
                        changeMode(m);
                      }}
                    >
                      {m === "Write" ? (
                        <PenLine />
                      ) : m === "Split" ? (
                        <Columns2 />
                      ) : (
                        <BookOpen />
                      )}
                      <span>{m}</span>
                    </button>
                  )}
                </For>
              </Show>
            </div>
            <Show when={review.open().length > 0}>
              <button
                class="feedback"
                title="Copy Comments as Agent Feedback"
                onClick={() => void review.send()}
              >
                <MessageSquare size={14} />
                {review.open().length} · Copy feedback
              </button>
            </Show>
            <div class="pop-anchor copy">
              <button
                title={artifact() ? "Copy source" : "Copy as Rich Text"}
                onClick={() => {
                  run("export:Rich Text");
                }}
              >
                <Copy size={15} /> Copy
              </button>
              <Show when={!artifact()}>
                <button
                  aria-label="Copy options"
                  title="Copy as…  ⇧⌘C"
                  onClick={() => {
                    pop("copy");
                  }}
                >
                  <ChevronDown size={13} />
                </button>
              </Show>
              <Show when={menu() === "copy"}>
                <div class="popover">
                  <For each={["Rich Text", "HTML", "Markdown"]}>
                    {(format) => (
                      <button
                        onClick={() => {
                          run("export:" + format);
                        }}
                      >
                        Copy as {format}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Show>
          <div class="pop-anchor">
            <button
              aria-label="More options"
              onClick={() => {
                pop("more");
              }}
            >
              <Ellipsis size={19} />
            </button>
            <Show when={menu() === "more"}>
              <div class="popover">
                <Show when={current() && !artifact()}>
                  <button
                    onClick={() => {
                      run("comment");
                    }}
                  >
                    Add comment
                  </button>

                  <button
                    onClick={() => {
                      run("outline");
                    }}
                  >
                    <List />
                    Outline
                  </button>
                  <button
                    onClick={() => {
                      run("focus");
                    }}
                  >
                    <Scan />
                    Focus mode
                  </button>
                </Show>
                <Show when={current()}>
                  <button
                    onClick={() => {
                      run("rename");
                    }}
                  >
                    Rename file…
                  </button>
                  <button
                    class="danger"
                    onClick={() => {
                      run("delete");
                    }}
                  >
                    Delete file…
                  </button>
                </Show>
                <Show when={ws.root()}>
                  <button
                    onClick={() => {
                      run("close-folder");
                    }}
                  >
                    Close Folder
                  </button>
                </Show>
                <button
                  onClick={() => {
                    run("trash");
                  }}
                >
                  Restore deleted file…
                </button>
                <button
                  onClick={() => {
                    run("themes");
                  }}
                >
                  {dark() ? <Sun /> : <Moon />}Switch theme
                </button>
                <button
                  onClick={() => {
                    run("keys");
                  }}
                >
                  Keyboard shortcuts
                </button>
                <button
                  onClick={() => {
                    run("settings");
                  }}
                >
                  Preferences
                </button>
              </div>
            </Show>
          </div>
        </header>
        <Tabs ws={ws} close={closeTab} focus={focusPane} />
        <Show
          when={saveState() === "Disk changed" || saveState() === "Save failed"}
        >
          <div class="warning">
            <span>
              {current()?.error ||
                (current()?.missing
                  ? "File removed from disk. This tab has the last copy."
                  : "File changed on disk. Your draft is intact.")}
            </span>
            <Show when={current()?.error}>
              <button
                onClick={() => {
                  run("save");
                }}
              >
                Retry save
              </button>
            </Show>
            <button onClick={() => void ws.recover(true)}>Save a copy</button>
            <Show when={current()?.conflict && !current()?.missing}>
              <button onClick={() => void ws.recover(false)}>
                Use disk version
              </button>
            </Show>
          </div>
        </Show>
        <section
          class="stage"
          classList={{
            artifacts: artifact(),
            source: source(),
            outlined: outline() && !!outlineItems().length,
          }}
        >
          <div ref={stage} class="panes" hidden={!current()}>
            <Show when={artifact() && !source() ? current() : undefined} keyed>
              {(d) => <Artifact doc={d} text={content()} notice={notice} />}
            </Show>
            <div
              class="editor"
              style={{
                width:
                  mode() === "Split" && !artifact()
                    ? (splitPanel.value() / paneWidth()) * 100 + "%"
                    : undefined,
              }}
            >
              <textarea
                ref={editor}
                aria-label={artifact() ? "Artifact source" : "Markdown editor"}
                classList={{ focused: focus() }}
                placeholder="Start writing…"
                spellcheck={false}
                autocapitalize="off"
                autocomplete="off"
                autocorrect="off"
                readOnly={!current() || ws.picking() || current()?.readonly}
                onBeforeInput={beforeInput}
                onInput={input}
                onDragOver={(e) => {
                  if (!artifact() && e.dataTransfer?.types.includes("Files")) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = editor.readOnly
                      ? "none"
                      : "copy";
                  }
                }}
                onDrop={(e) => void dropImages(e)}
                onBlur={flushInput}
                onScroll={() => {
                  if (current() && (mode() !== "Read" || artifact()))
                    required(current(), "current()").scroll = editor.scrollTop;
                  if (marks) marks.scrollTop = editor.scrollTop;
                  trackSelection();
                }}
              />
              <Show when={review.open().length && mode() !== "Read"}>
                <div class="mirror marks" aria-hidden="true" ref={marks} />
              </Show>
              <div aria-hidden="true" ref={mirror} class="mirror" />
            </div>
            <Show when={current() && !artifact() && mode() === "Split"}>
              <Resize
                panel={splitPanel}
                side="left"
                extra="divider"
                label="Resize split"
              />
            </Show>
            <div
              ref={reader}
              class="reader"
              tabIndex={0}
              onScroll={() => {
                if (current() && mode() !== "Write")
                  required(current(), "current()").readScroll =
                    reader.scrollTop;
                trackHeading();
              }}
            >
              <article ref={article}>
                <Show when={mode() !== "Write"}>
                  <For each={visible()}>
                    {(b) => (
                      <DocumentBlock
                        block={b}
                        nodes={nodes}
                        root={current()?.root ?? ""}
                        name={name()}
                        reviewed={anchors().has(b)}
                        dim={focus() && paragraph() !== b}
                        closed={folded().has(b)}
                        click={blockClick}
                        notice={notice}
                        toggle={() => {
                          const next = new Set(folded());
                          if (next.has(b)) next.delete(b);
                          else next.add(b);
                          setFolded(next);
                        }}
                      />
                    )}
                  </For>
                </Show>
                <Show when={empty() && current()}>
                  <button
                    class="blank"
                    onClick={() => {
                      changeMode("Write");
                    }}
                  >
                    Start writing…
                  </button>
                </Show>
              </article>
            </div>
          </div>
          <Show when={!current() && !ws.picking()}>
            <div class="welcome">
              <div class="start">
                <div class="signature">
                  <Mark size={43} />
                  <h1>Kern</h1>
                </div>
                <Show when={ws.files().length}>
                  <button
                    onClick={() => {
                      run("files");
                    }}
                  >
                    <Search />
                    Quick open<kbd>⌘ P</kbd>
                  </button>
                </Show>
                <button
                  onClick={() => {
                    run("new");
                  }}
                >
                  <SquarePen />
                  New draft<kbd>⌘ N</kbd>
                </button>
                <button
                  onClick={() => {
                    run("templates");
                  }}
                >
                  <LayoutTemplate />
                  New from template<kbd>⇧ ⌘ N</kbd>
                </button>
                <hr />
                <button
                  onClick={() => {
                    run("file");
                  }}
                >
                  <FileText />
                  Open file…<kbd>⌘ O</kbd>
                </button>
                <button
                  onClick={() => {
                    run("pick");
                  }}
                >
                  <FolderOpen />
                  Open folder…<kbd>⌥ ⌘ O</kbd>
                </button>
              </div>
            </div>
          </Show>
          <Show when={review.shown() && !artifact()}>
            <Review
              dockedBelow={bottomReview()}
              panel={bottomReview() ? bottomPanel : reviewPanel}
              model={review}
              jump={reviewJump}
              add={() => {
                startReview();
              }}
            />
          </Show>
          <Show when={outline() && outlineItems().length > 0}>
            <div
              class="outline-panel"
              classList={{ floating: !wide() || mode() === "Split" }}
              style={{ width: outlinePanel.value() + "px" }}
            >
              <Resize
                side="right"
                panel={outlinePanel}
                label="Resize outline"
              />
              <nav class="outline" aria-label="Outline">
                <div>
                  On this page
                  <button
                    title="Hide outline"
                    onClick={() => {
                      run("outline");
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
                <For each={outlineItems()}>
                  {(b) => (
                    <button
                      style={{
                        "padding-left":
                          13 +
                          Math.max(0, required(b.depth, "b.depth") - 2) * 11 +
                          "px",
                      }}
                      aria-current={
                        activeHeading() === b ? "location" : undefined
                      }
                      onClick={() => {
                        jump(b);
                      }}
                    >
                      {b.heading}
                    </button>
                  )}
                </For>
              </nav>
            </div>
          </Show>
        </section>
        <Show when={current()}>
          <footer class="status">
            <span
              class="saved"
              title={native ? activeRef() : "Browser preview"}
            >
              {saveState() === "Saved" && <Check size={14} />}
              {saveState()}
            </span>
            <Show
              when={!artifact()}
              fallback={<span>{chars().toLocaleString()} chars</span>}
            >
              <span>{words().toLocaleString()} words</span>
              <span class="chars">{chars().toLocaleString()} chars</span>
              <span>{Math.ceil(words() / 225)} min read</span>
            </Show>
            <div class="space" />
            <Show when={mode() !== "Write" || artifact()}>
              <span
                class="watch"
                title={native ? "Watching for file changes" : "Browser preview"}
              >
                <Radio size={14} />
                {native ? "Live · " : ""}
                {artifact() ? (source() ? "Source" : "Preview") : mode()}
              </span>
            </Show>
            <Show when={!artifact()}>
              <button
                aria-pressed={review.shown()}
                title="Review comments"
                onClick={() => {
                  if (review.notes().length || review.composer()) {
                    review.setShown(!review.shown());
                    queueMicrotask(focusPane);
                  } else startReview();
                }}
              >
                <MessageSquare size={14} />
                Comments
              </button>
              <button
                title="Toggle typography"
                onClick={() => {
                  run(face() === "serif" ? "sans" : "serif");
                }}
              >
                <Type size={15} />
                {face() === "serif" ? "Serif" : "Sans"}
              </button>
              <button
                title="Focus mode  ⇧⌘F"
                aria-pressed={focus()}
                onClick={() => {
                  run("focus");
                }}
              >
                <Scan size={14} />
                Focus
              </button>
              <button
                class="outline-toggle"
                title="Outline  ⇧⌘O"
                aria-pressed={outline() && !!outlineItems().length}
                onClick={() => {
                  run("outline");
                }}
              >
                <List size={16} />
                Outline
              </button>
            </Show>
          </footer>
        </Show>
      </main>
      <Show when={modal()} keyed>
        {(type) => (
          <Palette
            type={type}
            hasFile={!!current()}
            folder={!!ws.root()}
            feedback={review.open().length > 0}
            theme={themeName()}
            files={ws.quick()}
            writing={
              !artifact() &&
              mode() !== "Read" &&
              !!current() &&
              !current()?.readonly
            }
            artifact={artifact()}
            deleted={trashList()}
            selected={[
              "theme:" + savedTheme(),
              face(),
              focus() ? "focus" : "",
              outline() ? "outline" : "",
              sidebar() ? "sidebar" : "",
            ]}
            run={run}
            close={dismiss}
          />
        )}
      </Show>
      <Show when={selection()}>
        {(sel) => (
          <button
            class="selection-note"
            style={{ top: sel().y + "px", left: sel().x + "px" }}
            onPointerDown={(e) => {
              e.preventDefault();
            }}
            onClick={() => {
              startReview(sel().at);
            }}
          >
            <MessageSquarePlus size={14} />
            Comment
          </button>
        )}
      </Show>
      <DeleteDialog
        target={deleting()}
        busy={busy()}
        error={formError()}
        dirty={ws.dirty}
        bind={(el) => {
          deleteDialog = el;
        }}
        clear={() => {
          setDeleting();
        }}
        focus={focusPane}
        confirm={() => void confirmDelete()}
      />
      <RenameDialog
        busy={busy()}
        error={formError()}
        bindDialog={(el) => {
          renameDialog = el;
        }}
        bindInput={(el) => {
          filename = el;
        }}
        focus={focusPane}
        clearError={() => setFormError("")}
        submit={() => void submitRename()}
      />
      <CloseDraftDialog
        name={closing()?.name}
        bind={(el) => {
          closeDialog = el;
        }}
        clear={() => {
          setClosing();
        }}
        focus={focusPane}
        choose={confirmClose}
      />
      <Show when={toast()}>
        <div class="toast" role="status">
          {toast()}
          <Show when={undo()}>
            {(u) => (
              <button
                onClick={() => void ws.restoreDeleted(u().entry, u().dir)}
              >
                Undo
              </button>
            )}
          </Show>
        </div>
      </Show>
    </div>
  );
}
