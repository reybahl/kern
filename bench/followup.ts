import { spawn } from "node:child_process";
import { required } from "../src/lib/assert";
import { parseReport } from "./protocol";
import { parseNotes } from "../src/lib/notes";
import { createInterface } from "node:readline";
import {
  mkdtemp,
  rm,
  mkdir,
  copyFile,
  rename,
  symlink,
  chmod,
  realpath,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { strict as check } from "node:assert";
const binary = resolve("bench/results/flow");
async function build(cmd: string[]) {
  const proc = Bun.spawn(cmd, {
    stdout: "inherit",
    stderr: "inherit",
    env: { ...process.env, VITE_BENCH: "1" },
  });
  if (await proc.exited) throw Error("Build failed");
}
if (!process.argv.includes("--reuse")) {
  await build(["bun", "run", "build"]);
  await build(["cargo", "build", "--release", "--features", "bench"]);
  await mkdir("bench/results", { recursive: true });
  await copyFile("target/release/kern", binary);
  if (!process.argv.includes("--dev")) {
    for (const command of [
      ["bun", "run", "build"],
      ["cargo", "build", "--release"],
    ]) {
      const proc = Bun.spawn(command, {
        env: { ...process.env, VITE_BENCH: "0" },
        stdout: "inherit",
        stderr: "inherit",
      });
      check.equal(await proc.exited, 0);
    }
  }
}
function html(kind: string, tag: string, size: number) {
  const gradient =
    "background:repeating-linear-gradient(" +
    (kind === "wide" ? "90deg" : "180deg") +
    ",#193145 0px,#de824d 157px,#c1dcdb 270px,#193145 323px);background-size:323px 323px";
  const box =
    kind === "wide"
      ? "width:" + size + "px;height:100vh"
      : "height:" + size + "px";
  return (
    '<!doctype html><meta charset="UTF-8"><style>body{margin:0}' +
    (kind === "nested"
      ? "html,body{height:100%;overflow:hidden}#panel{height:100%;overflow-y:auto}"
      : "") +
    "</style>" +
    (kind === "nested" ? '<section id="panel">' : "") +
    '<div style="' +
    box +
    ";" +
    gradient +
    '">' +
    tag +
    "</div>" +
    (kind === "nested" ? "</section>" : "")
  );
}
const root = await realpath(await mkdtemp(join(tmpdir(), "kern-flow-")));
const first = "project/deep/Plan α.md";
const firstText =
  "# Planning\n\n" + "Details of the first document.\n\n".repeat(400);
const hash = createHash("sha256").update("deep/Plan α.md").digest("hex");
const notes = join(root, "project/.kern/comments/" + hash + ".json");
const env = { ...process.env, KERN_FIXTURE: root };
const write = (name: string, body: string) => Bun.write(join(root, name), body);
const read = (name: string) => Bun.file(join(root, name)).text();
async function replace(name: string, body: string) {
  await write(name + ".tmp", body);
  await rename(join(root, name + ".tmp"), join(root, name));
}
async function finder() {
  const target = join(root, "app-build");
  await mkdir(join(target, "release"), { recursive: true });
  await copyFile(binary, join(target, "release/kern"));
  const bundle = Bun.spawn(
    [
      "bun",
      "tauri",
      "bundle",
      "--bundles",
      "app",
      "--config",
      JSON.stringify({
        identifier: "app.kern.flow-fixture",
        productName: "KernFixture",
      }),
    ],
    {
      env: { ...process.env, CARGO_TARGET_DIR: target },
      stderr: "inherit",
      stdout: "inherit",
    },
  );
  check.equal(await bundle.exited, 0);
  const launcher = join(root, "launch");
  await build([
    "clang",
    "-fobjc-arc",
    "-framework",
    "Cocoa",
    "bench/launch.m",
    "-o",
    launcher,
  ]);
  const launch = async (file: string) =>
    build([
      launcher,
      join(target, "release/bundle/macos/KernFixture.app"),
      root,
      file,
    ]);
  const until = async (stage: string) => {
    for (let i = 0; i < 90; i++) {
      const report = await Bun.file(join(root, ".report"))
        .text()
        .catch(() => "");
      if (report.includes('"stage":"failure"')) throw Error(report);
      if (report.includes('"stage":"' + stage + '"')) {
        console.log(report);
        return;
      }
      await Bun.sleep(110);
    }
    throw Error("OS event timeout " + stage);
  };
  await launch(first);
  await until("os-warm");
  await launch("outside/Plan α.md");
  await until("success");
  await Bun.sleep(500);
}
async function test(scenario: string, ...args: string[]) {
  console.log("TEST", scenario);
  const proc = spawn(binary, args, {
    cwd: root,
    env: { ...env, KERN_FLOW: scenario },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const images = new Map<number, string>();
  let passed = false;
  const guard = setTimeout(() => proc.kill(), 45000);
  try {
    for await (const line of createInterface({ input: proc.stdout })) {
      console.log(line);
      if (line.startsWith("KERN_IMAGE ")) {
        const [, id, value] = line.split(" ");
        images.set(Number(id), required(value, "snapshot digest"));
      }
      if (!line.startsWith("KERN_BENCH ")) continue;
      const data = parseReport(line.slice(11));
      if (data.stage === "success") passed = true;
      if (data.stage === "route") {
        const child = Bun.spawn([binary, required(data.path, "route path")], {
          cwd: root,
          env: { ...env, KERN_FLOW: "secondary" },
          stdout: "ignore",
          stderr: "inherit",
        });
        const timer = setTimeout(() => {
          child.kill();
        }, 3500);
        const code = await child.exited;
        clearTimeout(timer);
        check.equal(code, 0);
      }
      if (data.stage === "replace") {
        const kind = required(data.kind, "replacement kind");
        const name = kind + ".html";
        if (!data.short)
          for (let i = 0; i < 5; i++)
            await replace(name, html(kind, "update " + i, 4600 + i * 60));
        await replace(name, html(kind, "final", data.short ? 95 : 5500));
      }
      if (data.stage === "metadata") {
        const saved = parseNotes(await Bun.file(notes).text());
        check.equal(required(saved[0], "first note").text, "original note");
        check.equal(required(saved[1], "second note").text, "still reviewing");
        check.equal(await read(first), firstText);
      }
      if (data.stage === "race") {
        check.equal(await read(first), firstText);
        check.equal(await read("outside/Plan α.md"), "outside only");
        check.equal(
          await read("replacement/Explicit.md"),
          "No default destination",
        );
        for (const dir of ["project/deep", "outside", "replacement"])
          check.ok(!(await Bun.file(join(root, dir, "Untitled.md")).exists()));
        await replace(first, "agent revision");
      }
      if (data.stage === "removed") {
        check.equal(await read(first), "agent revision");
        await rename(join(root, first), join(root, "project/deep/moved.md"));
      }
    }
  } finally {
    clearTimeout(guard);
    proc.kill();
  }
  check.ok(passed, scenario + " failed");
  if (scenario === "scroll") {
    for (let idx = 0; idx < 3; idx++) {
      const hashes = Array.from({ length: 7 }, (_, i) =>
        images.get(idx * 7 + i + 1),
      );
      check.ok(
        hashes.every((h) => h && h !== "failed"),
        "WKWebView snapshot missing",
      );
      check.notEqual(
        hashes[0],
        hashes[1],
        "wheel did not change visible pixels",
      );
      check.notEqual(hashes[1], hashes[2], "key did not change visible pixels");
      check.ok(
        hashes.slice(4).every((h) => h === hashes[3]),
        "visible position changed after restoration",
      );
    }
  }
}
try {
  for (const dir of [
    "project/deep",
    "outside",
    "replacement",
    "project/.kern/comments",
    "project/.kern/trash/777",
    ".test-session",
  ])
    await mkdir(join(root, dir), { recursive: true });
  await write(first, firstText);
  await write("project/sibling.md", "not explicitly opened");
  await write("outside/Plan α.md", "outside");
  await write("replacement/in.md", "other");
  await write("read-only.md", "unchanged");
  await chmod(join(root, "read-only.md"), 0o444);
  await Bun.write(join(root, "invalid.md"), new Uint8Array([255]));
  await symlink(join(root, first), join(root, "linked.md"));
  await write(".test-session/folder.txt", join(root, "project"));
  await write(
    "project/.kern/trash/777/entry.json",
    JSON.stringify({ id: "777", name: "old.md", time: 1 }),
  );
  await write("project/.kern/trash/777/document", "old");
  await Bun.write(
    notes,
    JSON.stringify([
      {
        id: "0",
        text: "original note",
        line: 1,
        section: "Planning",
        quote: "Planning",
        offset: 2,
        resolved: true,
      },
    ]),
  );
  for (const kind of ["long", "nested", "wide"])
    await write(kind + ".html", html(kind, "initial", 4200));
  await write("other.md", "# Different tab");
  if (process.argv.includes("--finder")) {
    await finder();
  } else if (process.argv.includes("--keyboard")) {
    await test("keyboard", first);
  } else {
    if (!process.argv.includes("--files")) await test("scroll", "long.html");
    if (!process.argv.includes("--scroll")) {
      await test("loose", first);
      await test("loose-restored");
      await test("folder");
      await test("tree-restored");
      await finder();
      await test("keyboard", first);
      await test("transitions", first);
      await test("empty");
    }
  }
  console.log("Native scenarios passed");
} finally {
  await rm(root, { recursive: true, force: true });
}
