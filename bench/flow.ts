import { required } from "../src/lib/assert";
import { invoke } from "@tauri-apps/api/core";
import { identity, type workspace } from "../src/workspace";
type Store = ReturnType<typeof workspace>;
const wait = (n: number) => new Promise((r) => setTimeout(r, n));
const report = (stage: string, more: object = {}) =>
  invoke("report", { data: { stage, ...more } });
function assert(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}
const inventory = () =>
  invoke<{
    scans: number;
    tree: string | null;
    documents: number;
    watches: { recursive: boolean; files: number; path: string }[];
  }>("inventory");
async function route(path: string) {
  await report("route", { path });
  await wait(700);
}
async function scroll(ws: Store, run: (s: string) => void) {
  const current = () =>
    required(
      document.querySelector<HTMLIFrameElement>(
        'iframe[title="Isolated artifact preview"][style*="visible"]',
      ),
      'document.querySelector<HTMLIFrameElement>(\n      \'iframe[title="Isolated artifact preview"][style*="visible"]\',\n    )',
    );
  async function input(kind = 0, dx = 0, dy = 196) {
    const frame = current();
    assert(frame, "No preview frame");
    const rect = frame.getBoundingClientRect();
    const x = Math.floor(rect.x + 250),
      y = Math.floor(rect.y + 210);
    assert(
      document.elementFromPoint(x, y) === frame &&
        rect.width > 300 &&
        rect.height > 200,
      "Preview hit test or dimensions failed",
    );
    const sent = await invoke<number>("native_input", { kind, x, y, dx, dy });
    assert(sent > 0, "AppKit dispatch failed " + sent);
    await wait(
      kind === 9
        ? 180
        : kind === 3
          ? 360
          : kind === 2
            ? 540
            : kind === 1
              ? 60
              : 100,
    );
  }
  const pos = () =>
    ws
      .current()
      ?.viewport?.map((p) => Math.abs(p.x) + Math.abs(p.y))
      .reduce((x, y) => x + y, 0) ?? 0;
  let sample = 0;
  for (const kind of ["long", "nested", "wide"]) {
    const file = kind + ".html";
    const wide = kind === "wide";
    if (kind !== "long") await route(file);
    assert(ws.current()?.name === file, "Wrong tab " + file);
    const before = pos();
    const preview = current();
    await input(9, ++sample);
    await input(0, wide ? 196 : 0, wide ? 0 : 196);
    await wait(160);
    const wheel = pos();
    await input(9, ++sample);
    await input(1);
    assert(document.activeElement === current(), "Missing preview focus");
    await input(2, wide ? 1 : 0, wide ? 0 : 1);
    // Page keys may trigger native smooth scrolling; observe its completion
    // before capturing final pixels or changing the visible preview.
    let previous = pos();
    for (let i = 0; i < 10; i++) {
      await wait(100);
      if (pos() > wheel && previous === pos()) break;
      previous = pos();
    }
    const key = pos();
    await input(9, ++sample);
    await report("wheel-key", {
      kind,
      before,
      wheel,
      key,
      positions: ws.current()?.viewport,
    });
    assert(
      wheel > before && key > wheel,
      "No visible wheel or keyboard movement " + kind,
    );
    await input(5, wide ? 10 : 0, wide ? 0 : 10);
    await input(6, wide ? 60 : 0, wide ? 0 : 60);
    await input(7, 0, 0);
    await wait(160);
    const saved = pos();
    await report("settled", { kind, saved });
    assert(saved > key, "No phased wheel scroll " + kind);
    await input(9, ++sample);
    run("mode");
    await wait(100);
    assert(!current(), "Source did not open");
    run("mode");
    await wait(460);
    assert(
      current() !== preview && pos() === saved,
      "Source restore " + kind + " saved " + saved + " got " + pos(),
    );
    await input(9, ++sample);
    await route("other.md");
    await route(file);
    assert(
      pos() === saved,
      "Tab restore " + kind + " expected " + saved + " got " + pos(),
    );
    await input(9, ++sample);
    const old = current();
    await report("replace", { kind, short: false });
    await wait(780);
    for (let n = 0; n < 24 && !current()?.srcdoc.includes("final"); n++)
      await wait(90);
    assert(
      current() !== old &&
        current().srcdoc.includes("final") &&
        pos() === saved,
      "Rapid replacement " +
        kind +
        " " +
        JSON.stringify({
          newFrame: current() !== old,
          updated: current()?.srcdoc.includes("final"),
          pos: pos(),
          saved,
        }),
    );
    await input(9, ++sample);
    await input(3, 1020, 680);
    await report("resized", {
      kind,
      saved,
      now: pos(),
      positions: ws.current()?.viewport,
    });
    assert(
      Math.abs(pos() - saved) < 2,
      "Resize drift " + kind + " saved " + saved + " got " + pos(),
    );
    await input(3, 1350, 884);
    await report("replace", { kind, short: true });
    await wait(650);
    assert(pos() === 0, "Position did not clamp after shrink " + kind);
    await report("scroll-pass", { kind });
  }
}
async function transitions(
  ws: Store,
  run: (s: string) => void,
  scenario: string,
) {
  const inventoryBefore = await inventory();
  await report("initial", {
    scenario,
    ...inventoryBefore,
    docs: ws.tabs().map(identity),
    quick: ws.quick(),
  });
  if (scenario === "keyboard") {
    run("mode:Write");
    await wait(140);
    const field = required(
      document.querySelector<HTMLTextAreaElement>(".editor textarea"),
      'document.querySelector<HTMLTextAreaElement>(".editor textarea")',
    );
    field.focus();
    field.setSelectionRange(2, 10);
    const key = async (kind: number) => {
      await invoke("native_input", { kind, x: 450, y: 230, dx: 0, dy: 0 });
      await wait(280);
      await report("key", { kind, sample: field.value.slice(0, 24) });
    };
    const original = field.value;
    await key(10);
    assert(
      field.value.startsWith("# **Planning**"),
      "Native bold " + field.value.slice(0, 24),
    );
    await key(11);
    assert(field.value === original, "Native undo");
    await key(12);
    assert(field.value.startsWith("# **Planning**"), "Native redo");
    await key(11);
    assert(field.value === original, "Native undo before exit");
    await ws.save(required(ws.current(), "ws.current()"));
    run("mode:Split");
    field.setSelectionRange(0, 0);
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(
      new File(
        [
          '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle r="8"/></svg>',
        ],
        "Test diagram.svg",
        { type: "image/svg+xml" },
      ),
    );
    field.dispatchEvent(
      new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }),
    );
    const image = () => document.querySelector<HTMLImageElement>("article img");
    for (let i = 0; i < 60 && !image()?.src; i++) await wait(50);
    const img = image();
    assert(img?.src, "Missing preview image " + img?.outerHTML);
    await img.decode();
    assert(
      field.value.startsWith("![Test diagram](assets/") && img.naturalWidth > 0,
      "Native image drop: " + field.value.slice(0, 80),
    );
    run("undo");
    assert(field.value === original, "Undo image drop");
    await ws.save(required(ws.current(), "ws.current()"));
    const note = ws.current();
    run("new");
    field.value = "Unsaved";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await key(14);
    assert(
      document.querySelector(".close-draft[open]"),
      "Missing close prompt",
    );
    await key(15);
    assert(ws.current() === note && ws.tabs().length === 1, "Native discard");
    return;
  }
  if (scenario === "loose-restored") {
    assert(
      !ws.root() && ws.tabs().length === 2 && inventoryBefore.scans === 0,
      "Loose restore",
    );
    return;
  }
  if (scenario === "tree-restored") {
    assert(
      !!ws.root() && ws.tabs().length === 2 && inventoryBefore.scans === 1,
      "Workspace restore",
    );
    return;
  }
  if (scenario === "empty") {
    assert(
      !ws.root() && !ws.tabs().length && !inventoryBefore.watches.length,
      "Empty restore",
    );
    run("theme:carbon");
    run("mode:Split");
    await wait(100);
    assert(
      !!document.querySelector(".welcome") &&
        !document.querySelector(".divider,.modes,.status"),
      "Split controls visible at startup",
    );
    assert(
      getComputedStyle(document.body).backgroundColor === "rgb(0, 0, 0)",
      "Carbon black canvas",
    );
    run("new");
    run("mode:Split");
    await wait(100);
    assert(
      !!document.querySelector(".divider"),
      "Split handle missing with document",
    );
    await ws.closeTab();
    assert(
      !document.querySelector(".divider"),
      "Divider remained after closing the last tab",
    );
    await report("empty-split", { pass: true });
    return;
  }
  if (scenario === "finish-empty") {
    for (const doc of ws.tabs()) await ws.closeTab(doc);
    await wait(150);
    assert(
      !ws.tabs().length && !(await inventory()).watches.length,
      "Last watcher closed",
    );
    return;
  }
  if (scenario === "folder") {
    await route("project");
    assert(ws.root().endsWith("/project"), "Explicit folder");
    return;
  }
  if (scenario === "os") {
    assert(
      !ws.root() && ws.tabs().length === 1 && inventoryBefore.scans === 0,
      "OS cold open",
    );
    await report("os-warm");
    for (let i = 0; i < 60 && ws.tabs().length < 2; i++) await wait(100);
    assert(
      !ws.root() && ws.tabs().length === 2 && (await inventory()).scans === 0,
      "OS warm open",
    );
    return;
  }
  assert(
    ws.tabs().length === 1 &&
      !ws.root() &&
      !ws.files().length &&
      ws.quick().length === 1,
    "Cold loose open",
  );
  assert(
    !inventoryBefore.scans &&
      inventoryBefore.watches.length === 1 &&
      !required(inventoryBefore.watches[0], "inventoryBefore.watches[0]")
        .recursive &&
      required(inventoryBefore.watches[0], "inventoryBefore.watches[0]")
        .files === 1,
    "Unrequested sibling access",
  );
  const first = required(ws.current(), "ws.current()"),
    path = identity(first),
    root = path.slice(0, path.indexOf("/project/"));
  assert(root.split("/").pop()?.startsWith("kern-flow-"), "Expected fixture");
  const pick = async (dir: string | null, action = "file") => {
    await invoke("choice", { path: dir === null ? null : root + "/" + dir });
    await ws.folder(action);
  };
  await pick(null);
  await pick(null, "pick");
  assert(
    ws.current() === first && ws.tabs().length === 1 && !ws.root(),
    "Cancellation",
  );
  await route("project/deep/../deep/Plan α.md");
  assert(ws.current() === first && ws.tabs().length === 1, "Same file reused");
  await route("project/deep/PLAN α.MD");
  if (ws.current() !== first) {
    assert(
      ws.current()?.fresh && ws.current()?.name === "PLAN α.MD",
      "Mixed-case alias duplicated",
    );
    await ws.closeTab();
  }
  await route("outside/Plan α.md");
  const other = required(ws.current(), "ws.current()");
  assert(
    ws.tabs().length === 2 &&
      other !== first &&
      ws.label(first) !== ws.label(other) &&
      !ws.root(),
    "Duplicate basename",
  );
  assert(
    ws.quick().length === 2 && (await inventory()).scans === 0,
    "Quick Open leaked siblings",
  );
  if (scenario === "loose") return;
  await pick("project/deep/Plan α.md");
  assert(ws.current() === first, "Dialog file reuse");
  run("mode:Write");
  const editor = required(
    document.querySelector<HTMLTextAreaElement>(".editor textarea"),
    'document.querySelector<HTMLTextAreaElement>(".editor textarea")',
  );
  editor.focus();
  editor.setSelectionRange(4, 9, "backward");
  editor.scrollTop = 400;
  await wait(100);
  const top = editor.scrollTop;
  assert(top > 0, "Fixture did not scroll");
  run("comment");
  await wait(80);
  const comment = required(
    document.querySelector<HTMLTextAreaElement>(".composing textarea"),
    'document.querySelector<HTMLTextAreaElement>(\n    ".composing textarea",\n  )',
  );
  comment.value = "still reviewing";
  comment.dispatchEvent(new Event("input", { bubbles: true }));
  await route("project");
  assert(
    ws.root().endsWith("/project") && ws.files().includes("sibling.md"),
    "Tree missing",
  );
  assert(
    ws.tabs().length === 2 &&
      ws.current() === first &&
      editor.selectionStart === 4 &&
      editor.selectionEnd === 9 &&
      editor.scrollTop === top &&
      comment.value === "still reviewing",
    "Folder change lost state",
  );
  await ws.open(first.name.includes("/") ? first.name : "deep/" + first.name);
  assert(
    ws.current() === first && ws.tabs().length === 2,
    "Contained file duplicated",
  );
  await route("outside/Plan α.md");
  assert(
    ws.current() === other && ws.root().endsWith("/project"),
    "External replaced tree",
  );
  await pick("replacement", "pick");
  assert(
    ws.root().endsWith("/replacement") &&
      ws.current() === other &&
      ws.files().includes("in.md"),
    "Replacement folder",
  );
  ws.select(first);
  await wait(100);
  assert(
    document.querySelector<HTMLTextAreaElement>(".composing textarea")
      ?.value === "still reviewing",
    "Lost unfinished review",
  );
  required(
    document.querySelector<HTMLButtonElement>(
      ".composing footer button:last-child",
    ),
    'document\n    .querySelector<HTMLButtonElement>(".composing footer button:last-child")',
  ).click();
  await wait(300);
  await ws.folder("close");
  assert(
    !ws.root() &&
      ws.current() === first &&
      !ws.files().length &&
      ws.quick().length === 2,
    "Close folder",
  );
  const after = await inventory();
  assert(
    after.watches.length === 2 && after.watches.every((w) => !w.recursive),
    "Wrong watches after close",
  );
  await report("metadata", { root: first.root, name: first.name });
  await route("missing-dir/fail.md");
  await route("linked.md");
  await route("invalid.md");
  assert(
    ws.tabs().length === 2 && ws.current() === first,
    "Invalid file changed tabs",
  );
  await route("read-only.md");
  assert(ws.current()?.readonly && editor.readOnly, "Read-only protection");
  await ws.closeTab();
  run("new");
  await wait(80);
  const blank = required(ws.current(), "ws.current()");
  assert(!blank.root && blank.fresh, "Blank inherited a parent");
  ws.edit(blank, "No default destination");
  await wait(650);
  await invoke("choice", { path: null });
  assert(
    !(await ws.save(blank, true)) &&
      blank.text === "No default destination" &&
      !blank.root,
    "Cancelled save",
  );
  await invoke("choice", { path: root + "/replacement/Explicit.md" });
  assert(
    (await ws.save(blank, true)) &&
      identity(blank).endsWith("/replacement/Explicit.md"),
    "Save destination",
  );
  await ws.closeTab();
  await route("outside/Brand new.md");
  assert(ws.current()?.fresh, "Fresh path");
  await ws.closeTab();
  ws.select(other);
  ws.edit(other, "outside only");
  assert(await ws.save(other), "Explicit save failed");
  const receipt = await ws.trash(await ws.prepareDelete(ws.token(other)));
  assert(receipt && ws.tabs().length === 1, "Delete exact tab");
  await route("project");
  const records = await ws.deleted();
  const existing = records.find((r) => r.id === receipt.id);
  assert(
    existing && records.some((r) => r.name === "old.md"),
    "Lost trash after root change",
  );
  await ws.restoreDeleted(existing);
  assert(
    ws.current()?.text === "outside only" && ws.root().endsWith("/project"),
    "Recovery changed tree",
  );
  await ws.folder("close");
  ws.select(first);
  const base = first.text;
  ws.edit(first, "local dirty");
  await report("race");
  await wait(650);
  assert(
    first.conflict && first.text === "local dirty" && first.base === base,
    "Dirty external edit lost",
  );
  await route("project");
  assert(
    ws.root().endsWith("/project") &&
      first.text === "local dirty" &&
      first.conflict,
    "Dirty workspace transition",
  );
  await ws.folder("close");
  await route("project/deep/Plan α.md");
  assert(
    ws.current() === first && first.text === "local dirty",
    "Repeated open discarded edits",
  );
  await ws.recover(false);
  await report("removed");
  await wait(700);
  assert(
    // The native watcher mutates the draft across awaits; widen the stale literal narrowing.
    first.missing && (first.text as string) === "agent revision",
    "External rename discarded buffer",
  );
  await ws.closeTab(first);
  await ws.closeTab();
  await wait(250);
  assert(
    !ws.tabs().length && !ws.root() && !(await inventory()).watches.length,
    "Cleanup left tabs or watchers",
  );
  await report("transitions-pass", {});
}
export async function flow(ws: Store, run: (s: string) => void) {
  const scenario = await invoke<string>("scenario");
  if (!scenario) return false;
  try {
    await wait(450);
    if (scenario === "scroll") await scroll(ws, run);
    else await transitions(ws, run, scenario);
    await report("success");
  } catch (e) {
    await report("failure", { reason: String(e) });
  }
  await wait(120);
  await invoke("finish");
  return true;
}
