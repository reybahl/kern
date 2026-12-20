import { chromium } from "playwright-core";
import { preview } from "vite";
import { strict as assert } from "node:assert";
const server = await preview({
  preview: { port: 4178, strictPort: true, host: "127.0.0.1" },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(2400);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    if (top !== window) return;
    localStorage.setItem("last:Notebook", "Commands.md");
    localStorage.setItem("mode", "Write");
    localStorage.setItem("md:Commands.md", "Alpha beta");
    localStorage.setItem("md:Other.md", "Other");
  });
  await page.goto("http://127.0.0.1:4178");
  const field = page.locator(".editor textarea");
  await field.waitFor();
  const press = (key: string) => page.keyboard.press("Meta+" + key);
  const text = () => field.inputValue();
  const select = async (a: number, b: number) =>
    field.evaluate(
      (el: HTMLTextAreaElement, [a, b]: [number, number]) => {
        el.focus();
        el.setSelectionRange(a, b, "backward");
      },
      [a, b] as [number, number],
    );
  const selected = () =>
    field.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    );
  for (const [key, value] of [
    ["b", "**Alpha** beta"],
    ["i", "*Alpha* beta"],
    ["Shift+x", "~~Alpha~~ beta"],
    ["Shift+e", "`Alpha` beta"],
    ["Shift+k", "[Alpha](https://) beta"],
    ["2", "## Alpha beta"],
    ["Shift+8", "- Alpha beta"],
    ["Shift+7", "1. Alpha beta"],
    ["Shift+9", "- [ ] Alpha beta"],
    ["Shift+Period", "> Alpha beta"],
    ["Alt+c", "```\nAlpha beta\n```"],
    ["d", "Alpha beta\nAlpha beta"],
  ] as const) {
    await select(0, 5);
    await press(key);
    assert.equal(await text(), value, key);
    if (key === "Shift+k") assert.equal(await selected(), "https://");
    await press("z");
    assert.equal(await text(), "Alpha beta");
    assert.equal(await selected(), "Alpha");
    await press("Shift+z");
    assert.equal(await text(), value);
    await press("z");
  }
  await select(10, 10);
  await press("b");
  await page.keyboard.insertText("Bold");
  await press("b");
  await page.keyboard.insertText("!");
  assert.equal(await text(), "Alpha beta**Bold**!");
  await press("p");
  await page.keyboard.insertText("Other.md");
  await page.keyboard.press("Enter");
  assert.equal(await text(), "Other");
  await select(0, 5);
  await press("i");
  await page.keyboard.press("Control+Tab");
  assert.equal(await text(), "Alpha beta**Bold**!");
  await press("z");
  assert.equal(await text(), "Alpha beta**Bold**");
  await page.keyboard.press("Control+Tab");
  assert.equal(await text(), "*Other*");
  await press("z");
  assert.equal(await text(), "Other");
  await select(0, 5);
  await press("k");
  await page.keyboard.insertText("Bold");
  await page.keyboard.press("Enter");
  assert.equal(await text(), "**Other**");
  await press("s");
  await page.waitForFunction(
    () => localStorage.getItem("md:Other.md") === "**Other**",
  );
  await press("/");
  assert.ok(
    await page
      .locator("dialog[open]")
      .getByText("Bold", { exact: true })
      .isVisible(),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS inline, block, link, empty selection, command palette and document-specific undo/redo",
  );
} finally {
  await browser.close();
  server.httpServer.close();
}
