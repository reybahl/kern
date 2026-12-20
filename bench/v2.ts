import { required } from "../src/lib/assert";
import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { preview } from "vite";
import { themes } from "../src/lib/themes";
const server = await preview({
  preview: { port: 4176, strictPort: true, host: "127.0.0.1" },
});
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1430, height: 900 },
  permissions: ["clipboard-read", "clipboard-write"],
});
const errors: string[] = [];
const requests: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (e) => {
  if (e.type() === "error") console.log(e.text().slice(0, 180));
});
page.on("request", (req) => requests.push(req.url()));
const docs: Record<string, string> = {
  "Review.md":
    "# Review plan\n\n## Cache\n\nWrite a test before changing the cache.\n\n```ts\nconst count = 1\n```\n\n```mermaid\ngraph LR\nA[Read] --> B[Write]\n```\n\n```diff\n-old\n+new\n```",
  "Stats.csv": 'city,year\n"New York, NY",2026\nLondon,2025',
  "Tree.json": '{"one":{"two":"value"},"ok":true}',
  "Image.svg":
    '<svg width="30" height="30"><circle cx="15" cy="15" r="10"/></svg>',
  "Preview.html": "<style>h1{color:teal}</style><h1>Preview</h1>",
  "Sample.patch": "diff --git a/a b/a\n-old\n+new\ndiff --git a/b b/b\n-x\n+y",
};
const press = (s: string) => page.keyboard.press(s);
const cmd = (s: string) => press("Meta+" + s);
const type = (s: string) => page.keyboard.insertText(s);
const wait = (s: string) =>
  page.locator(s).first().waitFor({ state: "visible", timeout: 4000 });
const open = async (s: string) => {
  await cmd("p");
  await type(s);
  await press("Enter");
  await wait('.path button:has-text("' + s + '")');
};
const pick = async () => {
  await cmd("k");
  await type("Switch Theme");
  await press("Enter");
  await wait('dialog[aria-label="Switch Theme"]');
};
const theme = () => page.locator("html").getAttribute("data-theme");
try {
  await page.addInitScript((entries) => {
    if (window !== window.top) return;
    for (const [k, v] of Object.entries(entries))
      localStorage.setItem("md:" + k, v);
  }, docs);
  await page.goto("http://127.0.0.1:4176/");
  await wait("article h1");
  assert.ok(
    !requests.some((r) => /Diagram-|Frame-|Csv-|Diff-|Json-|Artifact-/.test(r)),
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await wait('html[data-theme="carbon"]');
  await page.emulateMedia({ colorScheme: "light" });
  await wait('html[data-theme="warm-paper"]');
  await open("Review.md");
  await wait("figure code span[style]");
  await wait("figure svg[viewBox]:not(.lucide)");
  await page.locator(".markup p").first().click({ clickCount: 3 });
  await cmd("Shift+m");
  await wait(".composing textarea");
  await type("What should happen on an empty cache?");
  await cmd("Enter");
  await wait(".comment-title");
  await page.locator(".feedback").click();
  await wait(".toast");
  const feedback = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(
    feedback,
    /Review comments on Review.md:\n1. \[Section: Cache\] "Write a test before changing the cache."\n {3}-> What should happen/,
  );
  await pick();
  const colors = new Set<string>();
  const surfaces = [
    "body",
    ".bar",
    ".comment",
    "[data-kind=add]",
    "[data-kind=remove]",
    "figure svg[viewBox]:not(.lucide)",
  ];
  const swatches = surfaces.map(() => new Set<string>());
  for (const t of themes) {
    await press("ArrowDown");
    assert.equal(await theme(), t.id);
    for (const [i, selector] of surfaces.entries()) {
      required(swatches[i], "swatches[i]").add(
        await page
          .locator(selector)
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor),
      );
    }
    colors.add(
      await page
        .locator("[data-syntax] span")
        .first()
        .evaluate((e) => getComputedStyle(e).color),
    );
  }
  assert.equal(colors.size, themes.length);
  for (const [i, set] of swatches.entries())
    assert.equal(set.size, themes.length, surfaces[i]);
  await press("Escape");
  assert.equal(await theme(), "warm-paper");
  await pick();
  for (let n = 0; n < 3; n++) await press("ArrowDown");
  await press("Enter");
  assert.equal(await theme(), "solar-cream");
  await page.screenshot({ path: "/tmp/kern-review.png" });
  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await wait('[data-resolved="true"]');
  await page.locator(".comment-title").click();
  await page.getByText("Reopen", { exact: true }).click();
  await page.locator('[title="Delete comment"]').click();
  assert.equal(await page.locator(".comment").count(), 0);
  await cmd("e");
  await wait("textarea[aria-label='Markdown editor']");
  await page.locator(".editor textarea").evaluate((e: HTMLTextAreaElement) => {
    e.focus();
    e.setSelectionRange(25, 30);
  });
  await cmd("Shift+m");
  await type("Editor note");
  await cmd("Enter");
  await wait(".comment-title");
  await wait(".marks mark");
  assert.equal(
    await page.evaluate(() => localStorage.getItem("md:Review.md")),
    docs["Review.md"],
  );
  await cmd("Shift+BracketLeft");
  await wait(".path button:has-text('Retry strategies')");
  await press("Control+Tab");
  await wait(".path button:has-text('Review.md')");
  await cmd("e");
  await cmd("e");
  await open("Stats.csv");
  await wait("tbody td");
  assert.equal(await page.locator("td").first().textContent(), "New York, NY");
  await pick();
  const tableColors = new Set<string>();
  for (let i = 0; i < themes.length + 1; i++) {
    await press("ArrowDown");
    tableColors.add(
      await page
        .locator("thead th")
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    );
  }
  assert.equal(tableColors.size, themes.length);
  await press("Escape");
  await open("Tree.json");
  await wait(".artifact input");
  await page.locator(".artifact input").fill("value");
  await wait(".artifact button:has-text('$.one.two')");
  await page.locator(".artifact button[title='Copy path']").click();
  await page.waitForTimeout(70);
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "$.one.two",
  );
  await open("Sample.patch");
  await wait("[aria-label='Changed files']");
  await page.locator("[aria-label='Changed files'] button").first().focus();
  await press("j");
  assert.equal(
    await page
      .locator("[aria-label='Changed files'] [aria-current]")
      .textContent(),
    "b",
  );
  await open("Preview.html");
  await wait(".artifact iframe");
  assert.equal(
    await page.locator("iframe").getAttribute("sandbox"),
    "allow-scripts",
  );
  await page.frameLocator("iframe").locator("h1").waitFor({ timeout: 3000 });
  await page.frameLocator("iframe").locator("h1").click();
  await cmd("e");
  await wait(".artifacts.source textarea");
  await cmd("e");
  await wait("iframe");
  await open("Image.svg");
  await wait("iframe");
  await page
    .frameLocator("iframe")
    .locator("circle")
    .waitFor({ timeout: 3000 });
  const count = await page.getByRole("tab").count();
  await page.getByRole("tab").first().click({ button: "middle" });
  await page.waitForTimeout(80);
  assert.equal(await page.getByRole("tab").count(), count - 1);
  await cmd("w");
  await page.waitForTimeout(80);
  assert.equal(await page.getByRole("tab").count(), count - 2);
  assert.deepEqual(errors, []);
  assert.equal(
    requests.filter(
      (r) => /^https?:/.test(r) && !r.startsWith("http://127.0.0.1:4176"),
    ).length,
    0,
  );
  console.log(
    "Themes, syntax, comments, tabs, artifacts and offline checks passed",
  );
} catch (e) {
  console.error(errors);
  await page.screenshot({ path: "/tmp/kern-failure.png" });
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
