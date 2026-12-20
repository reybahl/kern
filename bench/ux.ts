import { required } from "../src/lib/assert";
// Disposable Chrome profiles only. Native equivalents run against bench/run.ts's temporary tree.
import { chromium, type Page } from "playwright-core";
import { strict as assert } from "node:assert";
import { preview } from "vite";
const server = await preview({
  preview: { port: 4177, strictPort: true, host: "127.0.0.1" },
});
const browser = await chromium.launch({ channel: "chrome" });
const failures: string[] = [];
const long =
  "## Section one\n\n" +
  Array.from(
    { length: 110 },
    (_, i) =>
      "Paragraph " + i + ". " + "Some carefully spaced prose. ".repeat(4),
  ).join("\n\n");
const docs: Record<string, string> = {
  "One.md": "# One\n\nKeep me.\n",
  "Two.md": "# Two\n\nOriginal.\n",
  "Long.md": long,
  "Data.json": '{"value":"hello"}',
};
async function test(name: string, fn: (page: Page) => Promise<void>) {
  const p = await browser.newPage({
    viewport: { width: 1330, height: 850 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  p.setDefaultTimeout(2500);
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript((docs) => {
    if (top !== window || localStorage.getItem("fixture")) return;
    for (const [name, text] of Object.entries(docs))
      localStorage.setItem("md:" + name, text);
    localStorage.setItem("last:Notebook", "One.md");
    localStorage.setItem("mode", "Write");
    localStorage.setItem("fixture", "1");
  }, docs);
  try {
    await p.goto("http://127.0.0.1:4177/");
    await p.locator(".editor textarea").waitFor();
    await p.waitForFunction(() =>
      document.querySelector("textarea")?.value.startsWith("# One"),
    );
    await fn(p);
    assert.deepEqual(errors, []);
    console.log("PASS", name);
  } catch (e) {
    console.error("FAIL", name, errors, String(e));
    failures.push(name);
    await p.screenshot({ path: "/tmp/ux-" + name + ".png" });
  } finally {
    await p.close();
  }
}
function ui(p: Page) {
  const key = (s: string) => p.keyboard.press(s),
    cmd = (s: string) => key("Meta+" + s),
    type = (s: string) => p.keyboard.insertText(s);
  const tab = p.locator(".path button").last(),
    editor = p.locator(".editor textarea");
  const select = async (name: string) => {
    await cmd("p");
    await type(name);
    await key("Enter");
    await p.waitForFunction(
      (n) =>
        document.querySelector(".path button:last-child")?.textContent === n,
      name,
    );
  };
  const command = async (name: string) => {
    await cmd("k");
    await type(name);
    await key("Enter");
  };
  const input = async (text: string) => {
    await editor.fill(text);
    await cmd("s");
    await p.waitForFunction(
      (txt) =>
        Object.keys(localStorage).some(
          (k) => k.startsWith("md:") && localStorage[k] === txt,
        ),
      text,
    );
  };
  const stored = (name: string) =>
    p.evaluate((n) => localStorage.getItem("md:" + n), name);
  const focused = async () => {
    assert.ok(
      await editor.evaluate((el) => el === document.activeElement),
      "editor should regain focus",
    );
  };
  const more = async (action: string) => {
    await p.locator('[aria-label="More options"]').click();
    await p.locator(".popover").getByText(action, { exact: true }).click();
  };
  return {
    cmd,
    key,
    type,
    tab,
    editor,
    select,
    command,
    stored,
    input,
    focused,
    more,
  };
}
try {
  await test("close-unsaved", async (p) => {
    const { cmd, key, editor, tab, focused, command, stored } = ui(p);
    await command("Close Folder");
    await cmd("n");
    await editor.fill("Only in memory");
    await cmd("w");
    const prompt = p.locator(".close-draft[open]");
    await prompt.waitFor();
    assert.equal(await prompt.locator("button:focus").textContent(), "Save");
    await key("Escape");
    await prompt.waitFor({ state: "hidden" });
    await focused();
    assert.equal(await editor.inputValue(), "Only in memory");
    await cmd("w");
    p.once("dialog", (d) => void d.dismiss());
    await key("Enter");
    await focused();
    assert.equal(await editor.inputValue(), "Only in memory");
    await cmd("w");
    await cmd("d");
    assert.equal(await tab.textContent(), "One.md");
    assert.equal(await stored("Untitled.md"), null);
    await cmd("n");
    await editor.fill("Save me");
    await cmd("w");
    p.once("dialog", (d) => void d.accept("Kept.md"));
    await key("Enter");
    assert.equal(await stored("Kept.md"), "Save me");
    assert.equal(await tab.textContent(), "One.md");
    await cmd("n");
    await editor.fill("erase me");
    await editor.fill("");
    await cmd("w");
    assert.equal(await tab.textContent(), "One.md");
  });
  await test("split-focus", async (p) => {
    const { cmd, editor, type } = ui(p);
    await editor.fill("First\n\nEditing\n\nLast");
    await editor.evaluate((el: HTMLTextAreaElement) => {
      el.setSelectionRange(14, 14);
    });
    await cmd("e");
    await cmd("Shift+f");
    await p.locator("article .block:nth-child(2):not(.dim)").waitFor();
    await p.waitForTimeout(310);
    const samples = await p.evaluateHandle(() => {
      const samples: number[] = [];
      const sample = () => {
        const el =
          document.querySelector("article .block:nth-child(2)") ??
          (() => {
            throw new Error(
              "Missing " +
                'document.querySelector("article .block:nth-child(2)")',
            );
          })();
        samples.push(Number(getComputedStyle(el).opacity));
      };
      const observer = new MutationObserver(sample);
      observer.observe(
        document.querySelector("article") ??
          (() => {
            throw new Error("Missing " + 'document.querySelector("article")');
          })(),
        {
          childList: true,
          subtree: true,
          attributeFilter: ["class"],
        },
      );
      return { samples, observer };
    });
    for (const word of [" new words", " while", " typing"]) {
      await type(word);
      await p
        .locator("article .block")
        .filter({ hasText: word.trim() })
        .waitFor();
    }
    const values = await samples.evaluate(({ samples, observer }) => {
      observer.disconnect();
      return samples;
    });
    assert.ok(values.length >= 3);
    assert.equal(Math.min(...values), 1);
    assert.equal(await p.locator("article .block.dim").count(), 2);
  });
  await test("image-drop", async (p) => {
    const { cmd, editor } = ui(p);
    await cmd("e");
    await editor.fill("Start\n\nEnd");
    await editor.evaluate((el: HTMLTextAreaElement) => {
      // Put the caret on the first line and drop at the start of the third.
      el.setSelectionRange(0, 0);
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", "/tmp/Blue sky.svg");
      dataTransfer.items.add(
        new File(
          [
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="blue"/></svg>',
          ],
          "Blue sky.svg",
          { type: "image/svg+xml" },
        ),
      );
      const event = new DragEvent("drop", {
        dataTransfer,
        bubbles: true,
        cancelable: true,
        clientX: rect.left + parseFloat(style.paddingLeft) + 1,
        clientY:
          rect.top +
          parseFloat(style.paddingTop) +
          2.5 * parseFloat(style.lineHeight),
      });
      if (el.dispatchEvent(event))
        throw Error("Default path insertion allowed");
    });
    const loaded = () =>
      p.waitForFunction(
        () =>
          document.querySelector<HTMLImageElement>("article img")
            ?.naturalWidth === 10,
      );
    await loaded();
    const text = await editor.inputValue();
    assert.match(
      text,
      /^Start\n\n!\[Blue sky\]\(assets\/Blue-sky-[a-f0-9]+\.svg\)End$/,
    );
    await cmd("z");
    assert.equal(await editor.inputValue(), "Start\n\nEnd");
    await cmd("Shift+z");
    await cmd("s");
    await p.reload();
    await loaded();
    assert.equal(await editor.inputValue(), text);
  });
  await test("blank", async (p) => {
    const { cmd, tab, stored, focused, key } = ui(p);
    await cmd("n");
    await focused();
    assert.equal(await tab.textContent(), "Untitled.md");
    await p.waitForTimeout(700);
    assert.equal(await stored("Untitled.md"), null);
    await cmd("Shift+Backspace");
    await p.locator(".deletion[open]").waitFor();
    assert.equal(await p.locator("button:focus").textContent(), "Cancel");
    await key("Enter");
    assert.equal(await tab.textContent(), "Untitled.md");
    await cmd("w");
    assert.equal(await tab.textContent(), "One.md");
    await cmd("Shift+t");
    assert.equal(await tab.textContent(), "Untitled.md");
    await cmd("s");
    assert.equal(await stored("Untitled.md"), "");
  });
  await test("lifecycle", async (p) => {
    const {
      cmd,
      key,
      type,
      editor,
      tab,
      stored,
      input,
      more,
      focused,
      command,
    } = ui(p);
    await cmd("n");
    await cmd("Shift+r");
    await type("One");
    await key("Enter");
    await p.locator("dialog[open] [role=alert]").waitFor();
    assert.equal(await stored("One.md"), docs["One.md"]);
    await p.locator("dialog[open] input").fill("My note");
    await key("Enter");
    await focused();
    assert.equal(await tab.textContent(), "My note.md");
    assert.equal(await stored("Untitled.md"), null);
    await input("What is this?");
    await cmd("Shift+m");
    await type("One thought");
    await cmd("Enter");
    await p.locator(".comment-title").waitFor();
    await more("Delete file…");
    await p.locator(".deletion[open]").waitFor();
    await p.screenshot({ path: "/tmp/ux-confirm.png" });
    await key("Escape");
    assert.equal(await stored("My note.md"), "What is this?");
    await editor.fill("Latest unsaved change");
    await cmd("Shift+Backspace");
    await p.getByRole("button", { name: "Move to Trash", exact: true }).click();
    assert.equal(await stored("My note.md"), null);
    assert.equal(await tab.textContent(), "One.md");
    await p.getByRole("button", { name: "Undo", exact: true }).click();
    await p.locator(".comment-title").waitFor();
    assert.equal(await editor.inputValue(), "Latest unsaved change");
    await command("Delete file");
    await key("Tab");
    await key("Enter");
    await p.locator(".deletion").waitFor({ state: "hidden" });
    assert.equal(await stored("My note.md"), null);
    await p.reload();
    await p.locator(".path button:last-child:has-text('One.md')").waitFor();
    await command("Restore deleted file");
    await p.getByRole("option", { name: /My note.md/ }).click();
    await p.locator(".comment-title").waitFor();
    assert.equal(await stored("My note.md"), "Latest unsaved change");
  });
  await test("sidebar", async (p) => {
    const { tab, stored, key } = ui(p);
    const row = p.locator("aside button[title='Two.md']");
    await row.hover();
    await p.getByRole("button", { name: "Delete Two.md" }).click();
    await key("Escape");
    assert.equal(await stored("Two.md"), docs["Two.md"]);
    await row.hover();
    await p.getByRole("button", { name: "Delete Two.md" }).click();
    await p.getByRole("button", { name: "Move to Trash" }).click();
    assert.equal(await tab.textContent(), "One.md");
    assert.equal(await stored("Two.md"), null);
    await p.evaluate(() => {
      localStorage.setItem("md:Two.md", "different file");
    });
    await p.getByRole("button", { name: "Undo" }).click();
    assert.equal(await stored("Two.md"), "different file");
  });
  await test("tab-focus", async (p) => {
    const { editor, select, focused, cmd, key } = ui(p);
    await select("Two.md");
    await p.getByRole("tab", { name: "Two.md" }).click();
    await focused();
    await p.locator('aside button[title="One.md"]').click();
    await focused();
    await p.locator('aside button[title="One.md"]').click();
    await focused();
    await editor.evaluate((el: HTMLTextAreaElement) => {
      el.setSelectionRange(2, 5);
    });
    for (const dialog of [
      "k",
      "p",
      "Shift+r",
      "Shift+c",
      ",",
      "/",
      "Shift+n",
    ]) {
      await cmd(dialog);
      await key("Escape");
      await focused();
      assert.deepEqual(
        await editor.evaluate((el: HTMLTextAreaElement) => [
          el.selectionStart,
          el.selectionEnd,
        ]),
        [2, 5],
      );
    }
  });
  await test("corrupt-review-preserved", async (p) => {
    const corrupt = '[{"id":"broken","offset":"invalid"}]';
    await p.evaluate((raw) => {
      localStorage.setItem("review:One.md", raw);
    }, corrupt);
    await p.reload();
    await p.locator(".editor textarea").waitFor();
    const { cmd, type } = ui(p);
    await cmd("Shift+m");
    await type("Do not overwrite the sidecar");
    await cmd("Enter");
    await p
      .locator(".toast")
      .filter({ hasText: "Comments could not be read" })
      .waitFor();
    assert.equal(
      await p.evaluate(() => localStorage.getItem("review:One.md")),
      corrupt,
    );
    assert.equal(
      await p.locator(".review textarea").inputValue(),
      "Do not overwrite the sidecar",
    );
    assert.equal(await p.locator(".comment-title").count(), 0);
  });
  await test("review-focus", async (p) => {
    const { cmd, key, type, focused } = ui(p);
    await cmd("Shift+m");
    await type("Cancel me");
    await key("Escape");
    await focused();
    assert.equal(await p.locator(".review").count(), 0);
    await cmd("Shift+m");
    await type("Keep me");
    await cmd("Enter");
    await p.locator(".comment-title").waitFor();
    await focused();
  });
  await test("selection", async (p) => {
    const { editor, cmd, key, select } = ui(p);
    await select("Long.md");
    await p.waitForTimeout(80);
    const position = () =>
      editor.evaluate((el: HTMLTextAreaElement) => [
        el.selectionStart,
        el.selectionEnd,
        el.selectionDirection,
        el.scrollTop,
      ]);
    await editor.evaluate((el: HTMLTextAreaElement) => {
      el.setSelectionRange(5250, 5260, "backward");
      el.scrollTop = 3700;
    });
    await p.waitForTimeout(80);
    const before = await position();
    await key("Control+Tab");
    await key("Control+Tab");
    await p.waitForTimeout(80);
    assert.deepEqual(await position(), before);
    await cmd("w");
    await cmd("Shift+t");
    await p.waitForTimeout(100);
    assert.deepEqual(await position(), before);
  });
  await test("conflict", async (p) => {
    const { editor, stored, cmd, tab } = ui(p);
    await editor.fill("unsaved local");
    await p.evaluate(() => {
      localStorage.setItem("md:One.md", "Agent revision");
    });
    await cmd("s");
    await p.locator(".warning").waitFor();
    await cmd("w");
    assert.equal(await tab.textContent(), "One.md");
    await cmd("Shift+Backspace");
    assert.equal(await p.locator(".deletion[open]").count(), 0);
    await p.getByText("Save a copy").click();
    assert.equal(await stored("One.md"), "Agent revision");
    assert.equal(await stored("One (local).md"), "unsaved local");
  });
  await test("failure-retry", async (p) => {
    const { editor, cmd, stored } = ui(p);
    await p.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- Capture the prototype method; invoke below with explicit `this`.
      const raw = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === "md:One.md") {
          Storage.prototype.setItem = raw;
          throw new Error("Storage unavailable");
        }
        raw.call(this, k, v);
      };
    });
    await editor.fill("Not lost");
    await cmd("s");
    await p.locator(".warning").waitFor();
    assert.equal(await editor.inputValue(), "Not lost");
    assert.equal(await stored("One.md"), docs["One.md"]);
    await cmd("s");
    assert.equal(await stored("One.md"), "Not lost");
  });
  await test("viewers", async (p) => {
    const { cmd, key, select, focused, editor, stored, type } = ui(p);
    await select("Data.json");
    await p.locator(".artifact input").waitFor();
    await cmd("e");
    await focused();
    await editor.fill('{"key":42}');
    await cmd("e");
    await p.locator(".artifact button:has-text('42')").waitFor();
    await cmd("s");
    assert.equal(await stored("Data.json"), '{"key":42}');
    await cmd("e");
    await cmd("p");
    await key("Escape");
    await focused();
    await cmd("Shift+r");
    await type("Renamed");
    await key("Enter");
    assert.equal(await stored("Renamed.json"), '{"key":42}');
  });
  await test("stale-delete", async (p) => {
    const { cmd, key, stored, editor } = ui(p);
    await cmd("Shift+Backspace");
    await p.locator("dialog.deletion[open]").waitFor();
    await p.evaluate(() => {
      localStorage.setItem("md:One.md", "External");
    });
    await p.locator(".deletion .confirm").click();
    await p.locator("dialog[open] [role=alert]").waitFor();
    assert.equal(await stored("One.md"), "External");
    await key("Escape");
    await p.waitForFunction(
      () => document.querySelector("textarea")?.value === "External",
    );
    assert.equal(await editor.inputValue(), "External");
  });
  await test("unsent", async (p) => {
    const { cmd, key, type, select, tab } = ui(p);
    await select("Two.md");
    await cmd("Shift+m");
    await type("a thought");
    await key("Control+Tab");
    assert.equal(await tab.textContent(), "One.md");
    await p.getByRole("button", { name: "Close Two.md" }).click();
    await p.locator(".composing textarea").waitFor();
    assert.equal(
      await p.locator(".composing textarea").inputValue(),
      "a thought",
    );
    await key("Escape");
    await cmd("w");
    assert.equal(await tab.textContent(), "One.md");
  });
  await test("draft-modes", async (p) => {
    const { cmd, editor, focused } = ui(p);
    await cmd("e");
    await cmd("e");
    await p.locator("article h1").waitFor();
    await cmd("n");
    await focused();
    await editor.fill("Saved even on immediate close");
    await cmd("w");
    await p.locator("article h1").waitFor();
    await cmd("Shift+t");
    await focused();
    assert.equal(await editor.inputValue(), "Saved even on immediate close");
  });
  await test("editing", async (p) => {
    const { key, editor } = ui(p);
    await editor.fill("");
    await key("*");
    await key(" ");
    await p.keyboard.insertText("task");
    await key("Enter");
    assert.equal(await editor.inputValue(), "* task\n* ");
    await editor.fill("first\nsecond\nthird");
    await editor.evaluate((el: HTMLTextAreaElement) => {
      el.setSelectionRange(0, 6);
    });
    await key("Tab");
    assert.equal(await editor.inputValue(), "  first\nsecond\nthird");
    await key("Shift+Tab");
    assert.equal(await editor.inputValue(), "first\nsecond\nthird");
  });
  await test("grammar-cache", async (p) => {
    const { cmd, editor } = ui(p);
    const cases: Record<string, string> = {
      typescript: "const n: number = 4",
      javascript: "const n=1",
      tsx: "const el=<main />",
      jsx: "const el=<main />",
      python: "print(42)",
      rust: "fn main() {}",
      go: "package main",
      diff: "-old\n+new",
      sql: "SELECT count(*) FROM test",
      json: '{"a":1}',
      shellscript: 'echo "hi"',
      css: "body { color: red }",
      html: "<h1>One</h1>",
      yaml: "key: true",
      swift: "let x = 1",
      c: "int n = 42;",
      java: "class Test {}",
    };
    await editor.fill(
      Object.entries(cases)
        .map(
          ([name, body]) =>
            "\x60\x60\x60" + name + "\n" + body + "\n\x60\x60\x60",
        )
        .join("\n\n"),
    );
    await cmd("e");
    const cards = p.locator("figure");
    for (const [i, lang] of Object.keys(cases).entries()) {
      const card = cards.nth(i);
      await card.scrollIntoViewIfNeeded();
      await card
        .locator("code [data-syntax] span[style]")
        .first()
        .waitFor({ timeout: 4000 })
        .catch(() => {
          throw Error("Failed to highlight " + lang);
        });
    }
    const original = await cards.last().elementHandle();
    await editor.focus();
    await editor.evaluate((el: HTMLTextAreaElement) => {
      el.setSelectionRange(0, 0);
    });
    await p.keyboard.insertText("# New heading\n\n");
    await p.locator("article h1").waitFor();
    assert.ok(
      await original.evaluate((el) => el.isConnected),
      "unchanged card was remounted",
    );
  });
  await test("actual-drag", async (p) => {
    const { cmd, select } = ui(p);
    await select("Long.md");
    await cmd("e");
    await p.locator(".divider").waitFor();
    const handle = await p.locator(".divider").boundingBox();
    assert.ok(handle);
    const origin = handle.x + 0.5;
    await p.mouse.move(origin, 200);
    await p.mouse.down();
    await p.mouse.move(origin + 130, 200, { steps: 15 });
    await p.mouse.up();
    await p.waitForTimeout(70);
    assert.ok(
      Math.abs(
        required(
          await p.locator(".divider").boundingBox(),
          '(await p.locator(".divider").boundingBox())',
        ).x -
          origin -
          130,
      ) < 4,
    );
    await p.locator(".reader").evaluate((el) => (el.scrollTop = 4200));
    await cmd("e");
    await cmd("e");
    assert.ok(
      await p.locator(".editor textarea").evaluate((el) => el.scrollTop > 900),
    );
  });
  await test("narrow", async (p) => {
    const { cmd, key, select } = ui(p);
    await select("Long.md");
    await cmd("e");
    for (const width of [1400, 1024, 810, 760, 1040]) {
      await p.setViewportSize({ width, height: 570 });
      await p.waitForTimeout(50);
      const overflow = await p.evaluate(() =>
        [".bar", ".status", ".stage"].map((s) => {
          const el =
            document.querySelector(s) ??
            (() => {
              throw new Error("Missing " + "document.querySelector(s)");
            })();
          return el.scrollWidth - el.clientWidth;
        }),
      );
      assert.deepEqual(overflow, [0, 0, 0]);
    }
    await p.locator(".divider").focus();
    await key("ArrowLeft");
    await cmd("Shift+m");
    await p.screenshot({ path: "/tmp/ux-narrow.png" });
    await key("Escape");
  });
} finally {
  await browser.close();
  server.httpServer.close();
}
if (failures.length) throw Error("Failed UX checks: " + failures.join(", "));
