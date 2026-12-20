import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { callTool } from "../src/tools";

const root = fileURLToPath(new URL("../", import.meta.url));
const project = join(root, "testdata/minimal-valid.embeemap.json");
const dir = mkdtempSync(join(tmpdir(), "embee-generation-"));
const cli = join(dir, "cli.mjs");
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));

beforeAll(() => {
  buildSync({
    entryPoints: [join(root, "src/cli.ts")], outfile: cli, bundle: true,
    platform: "node", format: "esm", target: "node20", logLevel: "silent",
  });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[], status = 0) {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  expect(r.status, r.error?.message ?? (r.stderr + r.stdout).slice(0, 1000)).toBe(status);
  return r.stdout;
}

it("merges CLI overrides into the reactor file and matches MCP generation and scanning", () => {
  const layout = read(join(root, "examples/imperial-reactor.json"));
  const file = join(dir, "override.json");
  writeFileSync(file, JSON.stringify({
    ...layout, name: "before", seed: 1, floors: 1, size: "small", preset: "industrial-complex",
    layout: { ...layout.layout, rooms: 5, mainRoutes: 1 },
    dressing: { ...layout.dressing, crates: "none", barrels: "none" },
  }));
  const args = ["generate-map", "--layout", file, "--name", layout.name, "--seed", String(layout.seed),
    "--preset", layout.preset, "--size", layout.size, "--floors", String(layout.floors),
    "--rooms", String(layout.layout.rooms), "--routes", String(layout.layout.mainRoutes),
    "--crates", layout.dressing.crates, "--barrels", layout.dressing.barrels];
  const dry = JSON.parse(run(["--json", ...args, "--dry-run"]));
  expect(dry.ok).toBe(true);
  expect(dry).toEqual(callTool("generate_map", { layout, dryRun: true }));
  const out = join(dir, "generated.embeemap.json");
  expect(callTool("generate_map", { layout, out }).ok).toBe(true);
  const raw = JSON.parse(run([...args, "--stdout"]));
  expect(raw.mapDoc.mapName).toBe(layout.name);
  expect(raw.mapDoc).toEqual(read(out).mapDoc);
  const scan = JSON.parse(run(["--json", "layout-scan", "--project", out]));
  expect(scan).toEqual(callTool("layout_scan", { project: out }));
}, 30000);

it("places the same kit through the CLI, MCP and a recipe without changing the source", () => {
  const original = readFileSync(project, "utf8");
  const part = { kind: "stairs", at: [1024, 0, 0], steps: 8 };
  const out = join(dir, "stairs.json");
  const direct = JSON.parse(run(["architecture-place", "--project", project, "--part", JSON.stringify(part), "--stdout"]));
  expect(direct.mapDoc.worldBrushes.length).toBe(JSON.parse(original).mapDoc.worldBrushes.length + 8);
  expect(callTool("architecture_place", { project, part, out }).ok).toBe(true);
  expect(read(out).mapDoc).toEqual(direct.mapDoc);
  const steps = [{ op: "architecture-place", args: { part } }];
  const recipe = join(dir, "recipe.json");
  writeFileSync(recipe, JSON.stringify({ version: 1, steps }));
  expect(JSON.parse(run(["run", "--project", project, "--recipe", recipe, "--stdout"])).mapDoc).toEqual(direct.mapDoc);
  const failed = join(dir, "failed.json");
  const result = callTool("run_recipe", { project, out: failed, steps: [...steps, { op: "architecture-place", args: { part, extra: true } }] });
  expect(result).toMatchObject({ ok: false, code: "USAGE", error: expect.stringContaining("step 2") });
  expect(existsSync(failed)).toBe(false);
  expect(readFileSync(project, "utf8")).toBe(original);
});

it("distinguishes layout IO and usage failures and refuses unrelated flags before writing", () => {
  const file = join(dir, "bad.json");
  const out = join(dir, "unwritten.json");
  const args = ["--json", "generate-map", "--out", out];
  expect(JSON.parse(run([...args, "--layout", file], 2)).code).toBe("IO");
  for (const text of ["{", "[]", '{"layout":null}', '{"dressing":false}']) {
    writeFileSync(file, text);
    expect(JSON.parse(run([...args, "--layout", file, "--rooms", "8", "--crates", "low"], 2)).code).toBe("USAGE");
  }
  for (const extra of [["--dry-run"], ["--project", project], ["--q3map2", "unused"], ["--verify-workdir", dir], ["--seed"], ["--rooms", "2.5"], ["--__proto__", "x"]]) {
    expect(JSON.parse(run([...args, ...extra], 2)).code).toBe("USAGE");
  }
  expect(JSON.parse(run(["--json", "architecture-place", "--project", project, "--part", "{", "--out", out], 2)).code).toBe("USAGE");
  expect(JSON.parse(run(["--json", "layout-scan", "--project", project, "--out", out], 2)).code).toBe("USAGE");
  expect(() => callTool("layout_scan", { project, out })).toThrow(/out/);
  expect(() => callTool("generate_map", { out, verifyWorkdir: dir })).toThrow(/verifyCompile/);
  expect(() => callTool("architecture_place", { project, out, part: "{}" })).toThrow(/part/);
  expect(JSON.parse(run(["--json", "generate-map", "--dry-run", "--verify-compile"], 2)).code).toBe("USAGE");
  expect(() => callTool("generate_map", { dryRun: true, verifyCompile: true })).toThrow(/verifyCompile/);
  expect(existsSync(out)).toBe(false);
}, 20000);

it("advertises generation flags and reports human dry runs", () => {
  expect(run(["help", "generate-map"])).toContain("--verify-compile");
  for (const shell of ["bash", "zsh", "powershell"]) {
    const text = run(["completion", "--shell", shell]);
    for (const term of ["generate-map", "layout-scan", "architecture-place", "--part", "--routes", "--layout"]) {
      expect(text).toContain(term);
    }
  }
  expect(run(["generate-map", "--dry-run"])).toContain("dry run");
});
