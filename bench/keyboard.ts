import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { preview } from "vite";
const server = await preview({
  preview: { port: 4175, strictPort: true, host: "127.0.0.1" },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1350, height: 850 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const press = (key: string) => page.keyboard.press(key);
  const cmd = (key: string) => press("Meta+" + key);
  const type = (s: string) => page.keyboard.insertText(s);
  const visible = async (s: string) =>
    page.locator(s).first().waitFor({ state: "visible", timeout: 2500 });
  const view = async (m: string) => visible('[data-mode="' + m + '"]');
  const value = () => page.locator("textarea").inputValue();
  const heading = () => page.locator("article h1").innerText({ timeout: 1800 });
  await page.goto("http://127.0.0.1:4175/");
  await view("Read");
  await visible("article h1");
  await visible("figure code span[style]");
  assert.equal(await heading(), "The art of the retry");
  await cmd("k");
  await type("sans");
  await press("Enter");
  await visible("[data-face=sans]");
  await cmd("p");
  await type("editperf");
  await press("Enter");
  assert.equal(await heading(), "Editor performance");
  await press("Tab");
  await press("Enter");
  await visible(".collapse[aria-expanded=false]");
  await press("Enter");
  await press("Tab");
  await press("Space");
  assert.equal(await page.locator("article input").first().isChecked(), false);
  await cmd("p");
  await type("retry");
  await press("Enter");
  await visible("figure");
  await cmd("p");
  await type("editperf");
  await press("Enter");
  await visible("article input");
  assert.equal(await page.locator("article input").first().isChecked(), false);
  await cmd("Shift+o");
  assert.equal(await page.locator(".outline").count(), 0);
  await cmd("Shift+o");
  await visible(".outline");
  await press("ArrowDown");
  assert.match(
    await page.locator(".outline button:focus").innerText(),
    /Move work/,
  );
  await press("Enter");
  assert.ok(await page.locator(".reader").evaluate((el) => el.scrollTop > 0));
  await cmd("Shift+d");
  await visible("html[data-theme=carbon]");
  await cmd("Shift+f");
  await visible(".dim");
  await cmd("Shift+f");
  await cmd("Backslash");
  assert.equal(await page.locator("aside").count(), 0);
  await cmd("Backslash");
  await visible("aside");
  await cmd("e");
  await view("Write");
  await cmd("e");
  await view("Split");
  await cmd("e");
  await view("Read");
  await cmd("n");
  await view("Write");
  await cmd("Shift+r");
  await type("Editing");
  await press("Enter");
  await visible('.path button:last-child:has-text("Editing.md")');
  await press("(");
  assert.equal(await value(), "()");
  await press("Backspace");
  await type("- [ ] Test");
  await press("Enter");
  assert.equal(await value(), "- [ ] Test\n- [ ] ");
  await press("Tab");
  assert.ok((await value()).endsWith("  - [ ] "));
  await press("Shift+Tab");
  await type("Two");
  await press("Alt+ArrowUp");
  assert.ok((await value()).startsWith("- [ ] Two"));
  await press("Alt+ArrowDown");
  await cmd("s");
  await cmd("Shift+n");
  await press("ArrowDown");
  await press("Enter");
  assert.ok((await value()).startsWith("# Proposal"));
  await cmd("Shift+c");
  await press("Enter");
  await page.getByText("Rich Text copied").waitFor({ timeout: 2000 });
  const rich = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    if (!item) throw new Error("Missing clipboard item");
    return item.types;
  });
  assert.ok(rich.includes("text/html"));
  await cmd("Shift+c");
  await press("ArrowDown");
  await press("Enter");
  await page.waitForTimeout(80);
  assert.match(
    await page.evaluate(() => navigator.clipboard.readText()),
    /<h1>Proposal/,
  );
  await cmd("Shift+c");
  await press("ArrowUp");
  await press("Enter");
  await page.waitForTimeout(80);
  assert.match(
    await page.evaluate(() => navigator.clipboard.readText()),
    /^# Proposal/,
  );
  await cmd("/");
  await visible("dialog[open]");
  await press("Escape");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Keyboard flows passed in the production web build.");
} finally {
  await browser.close();
  server.httpServer.close();
}
