// This exact helper is pinned by CSP. The opaque frame cannot read its parent.
/** @typedef {import("./messages").ViewportPoint} ViewportPoint */
/** @typedef {{type: "wheel", x: number, y: number, dx: number, dy: number, mode: number}} WheelData */
/** @typedef {{type: "restore", positions?: ViewportPoint[], y?: number, version: number}} RestoreData */
/** @param {Element} el */
function address(el) {
  if (el === document.scrollingElement) return "page";
  const indexes = [];
  while (el && el !== document.documentElement) {
    if (el.id)
      return "id:" + encodeURIComponent(el.id) + "/" + indexes.join("/");
    const parentElement = el.parentElement;
    if (!parentElement) break;
    indexes.unshift([...parentElement.children].indexOf(el));
    el = parentElement;
  }
  return "path:" + indexes.join("/");
}
/** @param {string} key */
function locate(key) {
  if (key === "page") return document.scrollingElement;
  const path = key.slice(key.indexOf(":") + 1).split("/");
  /** @type {Element | null} */
  let el = key.startsWith("id:")
    ? document.getElementById(decodeURIComponent(path.shift() ?? ""))
    : document.documentElement;
  for (const i of path) if (i !== "") el = el?.children[Number(i)] ?? null;
  return el;
}
/** @param {Element} el */
function position(el) {
  return { key: address(el), x: el.scrollLeft, y: el.scrollTop };
}
/** @param {Element | null | undefined} target
 * @param {"X" | "Y"} axis
 * @param {number} delta
 */
function owner(target, axis, delta) {
  for (let el = target; el; el = el.parentElement) {
    const style = getComputedStyle(el),
      vertical = axis === "Y";
    const page = el === document.scrollingElement;
    const overflow = vertical ? style.overflowY : style.overflowX;
    if (
      !/^(auto|scroll|overlay)$/.test(overflow) &&
      !(page && overflow === "visible")
    )
      continue;
    const space = vertical
      ? el.scrollHeight - el.clientHeight
      : el.scrollWidth - el.clientWidth;
    if (space <= 0) continue;
    const pos = vertical ? el.scrollTop : el.scrollLeft;
    const min = !vertical && style.direction === "rtl" ? -space : 0;
    if (delta < 0 ? pos > min : pos < min + space) return el;
    if (
      (vertical ? style.overscrollBehaviorY : style.overscrollBehaviorX) !==
      "auto"
    )
      break;
  }
  return undefined;
}
// WKWebView can pass an unconsumed wheel up to the iframe element.
// Move only the matching scroll container at that point, on each axis.
/** @type {WeakMap<Element, {X: number, Y: number}>} */
const fractions = new WeakMap();
/** @param {WheelData} data */
function wheel(data) {
  const hit = document.elementFromPoint(data.x, data.y);
  if (!hit) return;
  for (const axis of /** @type {("X" | "Y")[]} */ (["X", "Y"])) {
    const delta = axis === "X" ? data.dx : data.dy;
    if (!Number.isFinite(delta) || !delta) continue;
    const el = owner(hit, axis, delta);
    if (!el) continue;
    lastPanel = el;
    const factor =
      data.mode === 1
        ? parseFloat(getComputedStyle(el).lineHeight) || 16
        : data.mode === 2
          ? axis === "X"
            ? el.clientWidth
            : el.clientHeight
          : 1;
    const carry = fractions.get(el) ?? { X: 0, Y: 0 };
    const movement = delta * factor + carry[axis];
    carry[axis] = movement - Math.trunc(movement);
    fractions.set(el, carry);
    if (Math.trunc(movement))
      el.scrollBy({
        [axis === "X" ? "left" : "top"]: Math.trunc(movement),
        behavior: "instant",
      });
  }
}
window.addEventListener(
  "message",
  /** @param {MessageEvent<WheelData | RestoreData>} event */ (event) => {
    if (event.source !== parent) return;
    const data = event.data;
    if (data?.type === "wheel") wheel(data);
    if (data?.type === "restore") {
      const positions = [];
      for (const point of data.positions ?? [
        { key: "page", x: 0, y: data.y ?? 0 },
      ]) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
        const el = locate(point.key);
        if (!el) continue;
        el.scrollTo({ left: point.x, top: point.y, behavior: "instant" });
        positions.push(position(el));
        if (el !== document.scrollingElement && (el.scrollTop || el.scrollLeft))
          lastPanel = el;
      }
      parent.postMessage(
        { type: "restored", positions, version: data.version },
        "*",
      );
    }
  },
);
window.addEventListener(
  "scroll",
  (e) => {
    const el = e.target === document ? document.scrollingElement : e.target;
    if (el instanceof Element) {
      // WebKit can scroll a nested element without moving keyboard focus
      // off the body. Remember that owner for otherwise unhandled page keys.
      lastPanel = el;
      parent.postMessage({ type: "position", ...position(el) }, "*");
    }
  },
  { passive: true, capture: true },
);
/** @type {Element | undefined} */
let lastPanel;
// Give the native keyboard handler a focus target inside fixed-height layouts.
window.addEventListener(
  "pointerdown",
  (e) => {
    if (!(e.target instanceof Element)) return;
    if (
      e.button ||
      e.target.closest(
        "input,button,select,textarea,[tabindex],[contenteditable]",
      )
    )
      return;
    const el =
      owner(e.target, "Y", 1) ??
      owner(e.target, "Y", -1) ??
      owner(e.target, "X", 1) ??
      owner(e.target, "X", -1);
    lastPanel = el;
    if (el instanceof HTMLElement && el !== document.scrollingElement) {
      if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
      el.focus({ preventScroll: true });
    }
  },
  true,
);
window.addEventListener(
  "click",
  (e) => {
    if (e.target instanceof Element && e.target.closest("a"))
      e.preventDefault();
  },
  true,
);
window.addEventListener("keydown", (e) => {
  if (!e.isTrusted || !(e.metaKey || e.ctrlKey)) return;
  if (
    ![
      "KeyE",
      "KeyW",
      "KeyP",
      "KeyK",
      "KeyO",
      "KeyN",
      "Tab",
      "BracketLeft",
      "BracketRight",
      "Backslash",
      "Slash",
      "Comma",
      "KeyD",
    ].includes(e.code)
  )
    return;
  if (e.code === "KeyD" && !e.shiftKey) return;
  e.preventDefault();
  parent.postMessage(
    { type: "navigation", code: e.code, shift: e.shiftKey, alt: e.altKey },
    "*",
  );
});

// WebKit may leave an arrow or page key unhandled in a sandbox.
// Leave native keys, text selections and controls alone. Only supply a
// missing scroll step when the viewport has not moved after the key.
window.addEventListener("keydown", (e) => {
  if (!(e.target instanceof Element)) return;
  if (
    !e.isTrusted ||
    e.defaultPrevented ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.shiftKey ||
    ![
      "ArrowLeft",
      "ArrowRight",
      "PageDown",
      "PageUp",
      "ArrowDown",
      "ArrowUp",
    ].includes(e.key)
  )
    return;
  if (
    e.target.closest("input,button,textarea,select,[contenteditable]") ||
    !getSelection()?.isCollapsed
  )
    return;
  const horizontal = e.key === "ArrowLeft" || e.key === "ArrowRight";
  const direction = /Right|Down/.test(e.key) ? 1 : -1;
  const target =
    e.target === document.body && lastPanel?.isConnected ? lastPanel : e.target;
  const focused = document.activeElement;
  const axis = horizontal ? "X" : "Y";
  const el =
    owner(target, axis, direction) ?? owner(lastPanel, axis, direction);
  if (!el) return;
  const property = horizontal ? "scrollLeft" : "scrollTop";
  const offset = el[property],
    initialPage = scrollY;
  const step =
    direction *
    (e.key.startsWith("Page") ? Math.max(40, el.clientHeight - 40) : 40);
  setTimeout(() => {
    if (
      el[property] === offset &&
      initialPage === scrollY &&
      el.isConnected &&
      document.activeElement === focused
    )
      el.scrollBy({ [horizontal ? "left" : "top"]: step, behavior: "instant" });
  }, 110);
});
