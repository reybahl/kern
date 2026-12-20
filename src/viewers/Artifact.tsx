import {
  lazy,
  Switch,
  Match,
  createEffect,
  on,
  onCleanup,
  untrack,
} from "solid-js";
import { extension, type Draft } from "../workspace";
import css from "./Viewer.module.css";
const Frame = lazy(() => import("./Frame")),
  Diff = lazy(() => import("./Diff")),
  Json = lazy(() => import("./Json")),
  Csv = lazy(() => import("./Csv"));
export default function Artifact(p: {
  doc: Draft;
  text: string;
  notice: (s: string) => void;
}) {
  const d = untrack(() => p.doc),
    ext = extension(d.name);
  let host!: HTMLDivElement;
  const pos = { left: 0, top: d.readScroll };
  function remember(e: Event) {
    const el = e.target as HTMLElement;
    if (!el.classList.contains(css.scroll)) return;
    {
      d.readScroll = pos.top = el.scrollTop;
      pos.left = el.scrollLeft;
    }
  }
  function restore() {
    const el = host.querySelector<HTMLElement>("." + css.scroll);
    if (el) el.scrollTo(pos.left, pos.top);
  }
  createEffect(
    on(
      () => p.text,
      () => {
        queueMicrotask(restore);
      },
    ),
  );
  const observer = new MutationObserver(() => {
    if (host.querySelector("." + css.scroll)) {
      restore();
      if (
        document.activeElement === document.body ||
        document.activeElement?.matches(
          ".editor textarea,.bar button,.shell>aside button,[role=tab]",
        )
      )
        host
          .querySelector<HTMLElement>("." + css.scroll)
          ?.focus({ preventScroll: true });
      observer.disconnect();
    }
  });
  createEffect(() => {
    if (host.querySelector("." + css.scroll))
      host
        .querySelector<HTMLElement>("." + css.scroll)
        ?.focus({ preventScroll: true });
    host.addEventListener("scroll", remember, true);
    observer.observe(host, { childList: true, subtree: true });
  });
  onCleanup(() => {
    observer.disconnect();
    host.removeEventListener("scroll", remember, true);
  });
  return (
    <div ref={host} class="artifact" data-kind={ext}>
      <Switch>
        <Match when={ext === "html" || ext === "svg"}>
          <Frame text={p.text} svg={ext === "svg"} doc={d} />
        </Match>
        <Match when={ext === "diff" || ext === "patch"}>
          <Diff text={p.text} notice={p.notice} />
        </Match>
        <Match when={ext === "json"}>
          <Json text={p.text} notice={p.notice} />
        </Match>
        <Match when={ext === "csv"}>
          <Csv text={p.text} />
        </Match>
      </Switch>
    </div>
  );
}
