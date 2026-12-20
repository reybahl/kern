import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 960 },
  colorScheme: "light",
});
page.on("pageerror", console.error);
page.on("console", (e) => {
  if (e.type() === "error") console.log(e.text());
});
await page.goto(process.env["KERN_URL"] || "http://localhost:1420/");
await page.waitForSelector("article h1");
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(650);
async function shot(name: string) {
  await page.screenshot({ path: "/tmp/kern-" + name + ".png" });
}
await page.waitForSelector("figure code span[style]");
await shot("light");
await page.setViewportSize({ width: 1200, height: 800 });
await shot("narrow");
await page.keyboard.press("Meta+Shift+d");
await page
  .getByText("Editor performance", { exact: false })
  .first()
  .click({ timeout: 2500 });
await shot("plan");
await page.keyboard.press("Meta+e");
await page.keyboard.press("Meta+e");
await shot("split");
await browser.close();
