import { createHash } from "node:crypto";

const digest =
  "sha256-" +
  createHash("sha256")
    .update(await Bun.file("src/viewers/bridge.js").text())
    .digest("base64");
const write = process.argv.includes("--write");

for (const path of ["src/viewers/Frame.tsx", "src-tauri/tauri.conf.json"]) {
  const file = Bun.file(path);
  const text = await file.text();
  const hashes = text.match(/sha256-[A-Za-z0-9+/]+=*/g);
  if (hashes?.length !== 1)
    throw new Error(`Expected exactly one preview hash in ${path}`);
  const updated = text.replace(/sha256-[A-Za-z0-9+/]+=*/, digest);
  if (text === updated) continue;
  if (write) await Bun.write(path, updated);
  else {
    console.error(`Stale preview CSP in ${path}; run bun run format.`);
    process.exitCode = 1;
  }
}
