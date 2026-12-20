import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isRecord, parseJson } from "../src/lib/json";

const root = fileURLToPath(new URL("../", import.meta.url));

async function run(tool: "oxlint" | "oxfmt", args: string[]) {
  const proc = Bun.spawn(
    ["node", join(root, "node_modules", tool, "bin", tool), ...args],
    {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, code };
}

test("Oxlint enforces unsafe data, promise handling and Solid reactivity", async () => {
  // These ephemeral sources use the real root config and tsconfig. No mocked rules.
  const dir = await mkdtemp(join(root, "src", "quality-probes-"));
  try {
    const unsafe = join(dir, "unsafe.ts"),
      broken = join(dir, "broken.tsx"),
      valid = join(dir, "valid.tsx");
    await Bun.write(
      unsafe,
      `
export function unsafeFlow(): string { const parsed = JSON.parse("{}"); return parsed.value; }
export function floating(): void { Promise.resolve("ignored"); }
export function misused(button: HTMLButtonElement): void { button.addEventListener("click", async () => { await Promise.resolve(); }); }
export function asserted(value: string | undefined): string { return value!; }
`,
    );
    await Bun.write(
      broken,
      `
import { createSignal } from "solid-js";
export function Broken(props: { label: string }) {
  const snapshot = props.label;
  const [count] = createSignal(1);
  const value = count();
  return <span>{snapshot}{value}</span>;
}
`,
    );
    await Bun.write(
      valid,
      `
import { createSignal } from "solid-js";
export function Valid(props: { label: string }) {
  const [count] = createSignal(1);
  return <span>{props.label}{count()}</span>;
}
export async function handled(): Promise<string> { return await Promise.resolve("safe"); }
`,
    );
    const flags = ["--type-aware", "--deny-warnings", "--format", "json"];
    const failed = await run("oxlint", [...flags, unsafe, broken]);
    expect(failed.code).toBe(1);
    expect(failed.stderr).toBe("");
    const report = parseJson(failed.stdout);
    if (!isRecord(report) || !Array.isArray(report["diagnostics"]))
      throw new Error("Missing lint diagnostics");
    const codes = report["diagnostics"].map((value: unknown) =>
      isRecord(value) ? value["code"] : undefined,
    );
    for (const code of [
      "typescript(no-unsafe-assignment)",
      "typescript(no-unsafe-return)",
      "typescript(no-unsafe-member-access)",
      "typescript(no-floating-promises)",
      "typescript(no-misused-promises)",
      "typescript(no-non-null-assertion)",
      "solid(reactivity)",
    ]) {
      expect(codes).toContain(code);
    }
    const passed = await run("oxlint", [...flags, valid]);
    expect(passed.code).toBe(0);
    expect(passed.stderr).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 30_000);

test("Oxfmt rejects unformatted source and produces a clean check", async () => {
  const dir = await mkdtemp(join(root, "src", "quality-probes-"));
  try {
    const file = join(dir, "format.ts");
    await Bun.write(file, "export function formatted( ){return 1}\n");
    expect((await run("oxfmt", ["--check", file])).code).toBe(1);
    expect((await run("oxfmt", ["--write", file])).code).toBe(0);
    expect((await run("oxfmt", ["--check", file])).code).toBe(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 30_000);
