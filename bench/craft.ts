import { required } from "../src/lib/assert";
import { chromium, type Locator } from "playwright-core";
import { strict as assert } from "node:assert";
import { preview } from "vite";
import { themes } from "../src/lib/themes";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4185, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1400, height: 900 },
  colorScheme: "dark",
});
const prose =
  "A queue should recover after a crash. The interesting details are backpressure and the lifetime of a request. ";
const body =
  "# Decisions\n\n" +
  Array.from(
    { length: 50 },
    (_, i) =>
      "## Section " +
      (i + 1) +
      "\n\n" +
      prose.repeat(5) +
      "\n\n" +
      prose.repeat(2),
  ).join("\n\n");
const patch = Array.from(
  { length: 8 },
  (_, i) =>
    "diff --git a/app/packages/theme/file" +
    i +
    ".ts b/app/packages/theme/file" +
    i +
    ".ts\n@@ -12 +12 @@\n-old\n+new\n" +
    " context\n".repeat(12),
).join("");
const docs = {
  "Long.md": body.replaceAll("\n", "\r\n"),
  "Changes.diff": patch,
  "Review.md":
    "# Test\n\n## Decision\n\nRead **this important statement** now.\n\nOne phrase, same phrase.\n\n- [ ] Check this\n\n```sh\n# a code comment\necho done\n```",
};
const wait = (n = 90) => page.waitForTimeout(n);
const key = (k: string) => page.keyboard.press(k);
const cmd = (k: string) => key("Meta+" + k);
const input = (s: string) => page.keyboard.insertText(s);
const editor = page.locator(".editor textarea");
const panel = (label: string) =>
  page.getByRole("separator", { name: label, exact: true });
const size = async (handle: Locator) =>
  Number(await handle.getAttribute("aria-valuenow"));
const open = async (s: string) => {
  await cmd("p");
  await input(s);
  await key("Enter");
  await page.locator('.path button:last-child:has-text("' + s + '")').waitFor();
  await wait();
};
async function shot(name: string) {
  await page.screenshot({ path: "/tmp/craft-" + name + ".png" });
}
async function drag(handle: Locator, delta: number, horizontal = false) {
  const box = await handle.boundingBox();
  assert.ok(box);
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(
    x + (horizontal ? 0 : delta),
    y + (horizontal ? delta : 0),
    { steps: 9 },
  );
  await page.mouse.up();
  await wait();
}
const issues: string[] = [];
page.on("pageerror", (e) => issues.push(e.message));
page.setDefaultTimeout(2400);
try {
  await page.addInitScript((docs) => {
    if (window !== window.top) return;
    if (!localStorage.getItem("craft")) {
      for (const [name, text] of Object.entries(docs))
        localStorage.setItem("md:" + name, text);
      localStorage.setItem("craft", "yes");
    }
  }, docs);
  await page.goto("http://127.0.0.1:4185");
  await page.locator("figure code [data-syntax] span").first().waitFor();
  await wait(220);
  assert.equal(await page.locator("html").getAttribute("data-theme"), "carbon");
  for (const selector of ["body", ".bar", "aside[aria-label='File sidebar']"])
    assert.equal(
      await page
        .locator(selector)
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(0, 0, 0)",
    );
  await shot("black");
  const files = panel("Resize file sidebar"),
    outline = panel("Resize outline"),
    review = panel("Resize review panel");
  const original = await size(files);
  await drag(files, 93);
  assert.equal(await size(files), original + 93);
  await files.focus();
  await key("ArrowLeft");
  assert.equal(await size(files), original + 85);
  const right = await size(outline);
  await drag(outline, -40);
  assert.equal(await size(outline), right + 40);
  await page.reload();
  await outline.waitFor();
  assert.equal(await size(files), original + 85);
  assert.equal(await size(outline), right + 40);
  await files.dblclick();
  await wait();
  assert.equal(await size(files), original);
  await outline.focus();
  await key("Enter");
  assert.equal(await size(outline), right);
  await page.locator("aside [title='Switch theme']").click();
  await wait(120);
  await shot("themes");
  await key("Escape");
  await cmd("Shift+d");
  await wait();
  await shot("light");
  await cmd("Shift+d");
  console.log(
    "PASS black canvas, system default, file and outline drag, arrows, persistence and reset",
  );
  await open("Long.md");
  const heading = page.locator("article h2").nth(30);
  const top = async () =>
    heading.evaluate((el) => el.getBoundingClientRect().top);
  await heading.evaluate((el) => {
    el.scrollIntoView();
  });
  await wait(250);
  const start = await top();
  await drag(files, 136);
  assert.ok(
    Math.abs((await top()) - start) < 3,
    "drift after files resize: " + (await top()) + " vs " + start,
  );
  await page.setViewportSize({ width: 970, height: 820 });
  await wait(200);
  assert.ok(Math.abs((await top()) - start) < 3, "drift after window resize");
  await page.locator("[title='Toggle typography']").click();
  await wait(190);
  assert.ok(Math.abs((await top()) - start) < 3, "drift after type change");
  await cmd("e");
  await editor.waitFor();
  await page.setViewportSize({ width: 1460, height: 900 });
  await wait(180);
  await outline.waitFor();
  await page.locator('.outline button:text-is("Section 23")').click();
  assert.equal(
    await editor.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionStart + 13),
    ),
    "## Section 23",
  );
  await cmd("e");
  await wait();
  await cmd("Shift+o");
  await page.locator('.outline button:text-is("Section 15")').click();
  await wait();
  assert.equal(
    await editor.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionStart + 13),
    ),
    "## Section 15",
  );
  const h15 = page.locator("article h2").nth(14);
  const y = await h15.evaluate((el) => el.getBoundingClientRect().top);
  await drag(panel("Resize split"), 130);
  for (const k of ["End", "Home", "Enter"]) {
    await panel("Resize split").focus();
    await key(k);
    await wait(180);
    assert.ok(
      Math.abs(
        (await h15.evaluate((el) => el.getBoundingClientRect().top)) - y,
      ) < 3,
      "jumped after " + k,
    );
  }
  assert.ok(
    Math.abs((await h15.evaluate((el) => el.getBoundingClientRect().top)) - y) <
      3,
    "Split drift",
  );
  await cmd("Shift+o");
  await page.locator(".editor textarea").click();
  assert.equal(await page.locator(".outline").count(), 0);
  console.log(
    "PASS reader anchor for window, font and split changes, CRLF and two-pane navigation",
  );
  await cmd("e");
  await open("Review.md");
  await page.locator(".markup p").first().click({ clickCount: 3 });
  await cmd("k");
  await input("Add review comment");
  await key("Enter");
  const note = page.locator(".composing textarea");
  await note.waitFor();
  await input("Bring evidence");
  await cmd("k");
  await key("Escape");
  await input(" here");
  assert.equal(await note.inputValue(), "Bring evidence here");
  await cmd("Enter");
  await wait();
  await page.locator(".block.reviewed").waitFor();
  const initial = await size(review);
  await drag(review, -40);
  assert.equal(await size(review), initial + 40);
  await shot("review");
  await page.setViewportSize({ width: 760, height: 520 });
  await wait(160);
  await cmd("Shift+m");
  await note.waitFor();
  assert.equal(await review.getAttribute("aria-orientation"), "horizontal");
  const compact = await size(review);
  await drag(review, -20, true);
  assert.ok((await size(review)) > compact);
  const button = page.getByRole("button", { name: "Cancel", exact: true });
  const rect = await button.boundingBox();
  assert.ok(rect && rect.y + rect.height < 490, "Hidden comment action");
  await shot("compact");
  await key("Escape");
  await page.setViewportSize({ width: 1400, height: 900 });
  await wait();
  await page.locator(".review [title='Hide comments']").click();
  await open("Changes.diff");
  const changed = panel("Resize changed files");
  await changed.waitFor();
  const base = await size(changed);
  await drag(changed, 66);
  assert.equal(await size(changed), base + 66);
  await page
    .locator(".artifact div[tabindex]:not([role=separator])")
    .first()
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await wait();
  assert.match(
    required(
      await page
        .locator("[aria-label='Changed files'] [aria-current]")
        .getAttribute("title"),
      '(await page\n      .locator("[aria-label=\'Changed files\'] [aria-current]")\n      .getAttribute("title"))',
    ),
    /file7/,
  );
  await shot("diff");
  console.log(
    "PASS review focus, formatted quotes, compact drawer, diff scrolling and drag",
  );
  await open("Review.md");
  await cmd("e");
  await cmd("e");
  await wait();
  for (let i = 0; i < 4; i++) await cmd("w");
  await wait(180);
  await page.locator(".welcome").waitFor();
  await shot("welcome");
  assert.equal(await page.locator(".divider,.status,.modes").count(), 0);
  assert.equal(await page.locator(".panes:visible").count(), 0);
  assert.deepEqual(issues, []);
  console.log("PASS empty state after last tab and Split");
  for (const theme of themes) {
    await page.evaluate((t) => {
      localStorage.setItem("theme", t);
    }, theme.id);
    await page.evaluate(() => {
      localStorage.setItem("mode", "Read");
      localStorage.setItem("last:Notebook", "Articles/Retry strategies.md");
    });
    await page.reload();
    await page.locator("figure code span[style]").first().waitFor();
    await wait(50);
    const min = await page.evaluate(() => {
      const rgb = (s: string) =>
        s.startsWith("color(srgb")
          ? s.split(" ").slice(1).map(parseFloat)
          : (
              s.split("(")[1] ??
              (() => {
                throw new Error("Missing " + 's\n              .split("(")[1]');
              })()
            )
              .split(",")
              .map((n) => parseFloat(n) / 255);
      const lum = (s: string) =>
        rgb(s)
          .slice(0, 3)
          .map((v) => (v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce(
            (a, v, i) =>
              a +
              v *
                ([0.2126, 0.7152, 0.0722][i] ??
                  (() => {
                    throw new Error("Missing " + "[0.2126, 0.7152, 0.0722][i]");
                  })()),
            0.05,
          );
      const card =
          document.querySelector("figure") ??
          (() => {
            throw new Error("Missing " + 'document.querySelector("figure")');
          })(),
        bg = lum(getComputedStyle(card).backgroundColor);
      return Math.min(
        ...[...card.querySelectorAll("code [data-syntax] span")]
          .filter((el) => el.textContent.trim())
          .map((el) => {
            const fg = lum(getComputedStyle(el).color);
            return Math.max(fg, bg) / Math.min(fg, bg);
          }),
      );
    });
    assert.ok(min >= 4.5, theme.label + " " + min);
  }
  console.log("PASS 4.5:1 minimum contrast for sample code across every theme");
} catch (e) {
  console.log(issues);
  await shot("failure");
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
