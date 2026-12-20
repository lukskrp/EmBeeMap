import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DETAIL_CHOICES } from "../src/ops/detail-options";
import { callTool, TOOLS } from "../src/tools";

const dir = mkdtempSync(join(tmpdir(), "embee-detail-"));
const cli = join(dir, "cli.mjs");
const file = join(dir, "layout.json");
const flags = ["--detail-level", "ornate", "--corridor-profile", "arched", "--corridor-width", "wide",
  "--pillars", "single", "--ceiling-ribs", "low", "--utility-detail", "medium", "--lighting-style", "emergency"];
const detailing = { level: "ornate", corridorProfile: "arched", corridorWidth: "wide", pillars: "single",
  ceilingRibs: "low", utilityDetail: "medium", lightingStyle: "emergency" };

beforeAll(() => {
  buildSync({
    entryPoints: [fileURLToPath(new URL("../src/cli.ts", import.meta.url))], outfile: cli,
    bundle: true, platform: "node", format: "esm", target: "node20", logLevel: "silent",
  });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[], status = 0) {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  expect(r.status, r.error?.message ?? (r.stderr + r.stdout).slice(0, 1000)).toBe(status);
  return r.stdout;
}

it("merges individual v2 overrides, preserving layout choices over role and preset defaults", () => {
  const layout = { version: 2, preset: "imperial-facility", detailing };
  const original = JSON.stringify({ ...layout, detailing: { ...detailing, level: "standard", corridorWidth: "narrow" } });
  writeFileSync(file, original);
  const dry = JSON.parse(run(["--json", "generate-map", "--layout", file, "--corridor-width=wide", "--detail-level", "ornate", "--dry-run"]));
  expect(dry).toEqual(callTool("generate_map", { layout, dryRun: true }));
  expect(dry.ok).toBe(true);
  expect(dry.data.options.detailing).toEqual(detailing);
  expect(dry.data.reservations?.stage).toBe("planning");
  expect(dry.data.reservations.runs.length).toBeGreaterThan(0);
  for (const run of dry.data.reservations.runs) {
    expect(run).toMatchObject({ detail: detailing, clearWidth: 384, shellWidth: 496 });
  }
  expect(dry.data.reservations.details).toHaveLength(dry.data.reservations.runs.length);
  for (const item of dry.data.reservations.details) {
    expect(item.brushes).toBe(Object.values(item.byFeature).reduce((a: number, b) => a + (b as number), 0));
    expect(item.budget).toEqual({ brushes: item.brushes, cap: 56 });
    expect(item.skipped).toEqual([]);
  }
  expect(readFileSync(file, "utf8")).toBe(original);
});

it("matches all seven flags to unversioned MCP input across dry runs and writes", () => {
  const layout = { detailing };
  const out = join(dir, "cli.json");
  const other = join(dir, "mcp.json");
  const dry = JSON.parse(run(["--json", "generate-map", ...flags, "--dry-run"]));
  expect(dry).toEqual(callTool("generate_map", { layout, dryRun: true }));
  expect(dry.data.options.version).toBe(2);
  expect(dry.data.options.detailing).toEqual(detailing);
  const write = JSON.parse(run(["--json", "generate-map", ...flags, "--out", out]));
  expect(write.data.reservations).toEqual(dry.data.reservations);
  const mcp = callTool("generate_map", { layout, out: other });
  expect(mcp.ok).toBe(true);
  const project = JSON.parse(readFileSync(out, "utf8"));
  expect(project.version).toBe(1);
  expect(project.mapDoc).toEqual(JSON.parse(readFileSync(other, "utf8")).mapDoc);
  expect(dry.data.reservations?.stage).toBe("planning");
  expect(mcp.data).toHaveProperty("reservations", dry.data.reservations);
}, 20000);

it("keeps explicit v1 free of reservations", () => {
  writeFileSync(file, '{"version":1}');
  const dry = JSON.parse(run(["--json", "generate-map", "--layout", file, "--dry-run"]));
  expect(dry.data.reservations).toBeNull();
  expect(dry).toEqual(callTool("generate_map", { layout: { version: 1 }, dryRun: true }));
});

it("refuses incompatible or malformed requests before writing", () => {
  const out = join(dir, "refused.json");
  const args = ["--json", "generate-map", "--layout", file];
  for (const [source, extra, layout] of [
    [{ version: 1 }, ["--corridor-width", "auto"], { version: 1, detailing: { corridorWidth: "auto" } }],
    [{ detailing: { pillars: "paired" } }, ["--detail-level", "blockout"], { detailing: { level: "blockout", pillars: "paired" } }],
    [{}, ["--lighting-style", "daylight"], { detailing: { lightingStyle: "daylight" } }],
    [{ detailing: null }, ["--pillars", "single"], { detailing: null }],
    [{ detailing: { width: "wide" } }, [], { detailing: { width: "wide" } }],
  ] as const) {
    writeFileSync(file, JSON.stringify(source));
    expect(JSON.parse(run([...args, ...extra, "--out", out], 2))).toMatchObject({ ok: false, code: "USAGE" });
    expect(() => callTool("generate_map", { layout, out })).toThrow(expect.objectContaining({ code: "USAGE" }));
    expect(existsSync(out)).toBe(false);
  }
}, 20000);

it("exposes the choices in MCP, CLI help and completions", () => {
  const help = run(["help", "generate-map"]);
  const scripts = ["bash", "zsh", "powershell"].map(shell => run(["completion", "--shell", shell]));
  for (const flag of flags.filter(arg => arg.startsWith("--"))) {
    for (const text of [help, ...scripts]) expect(text).toContain(flag);
  }
  const schema = TOOLS.find(tool => tool.name === "generate_map")!.inputSchema.properties.layout;
  expect(schema).toMatchObject({ properties: {
    version: { enum: [1, 2], default: 2 },
    detailing: { additionalProperties: false, properties: Object.fromEntries(
      Object.entries(DETAIL_CHOICES).map(([key, choices]) => [key, { enum: choices }])) },
  } });
  expect(help).toContain("Corridor width shapes the shell");
});

it("labels resolved detail in human output", () => {
  const report = run(["generate-map", ...flags, "--dry-run"]);
  expect(report).toContain("lighting fixtures are built");
  expect(report).toContain("Detail:");
  expect(report).toContain("busiest run");
  expect(report).toContain("clear 384u, shell 496u");
  expect(report).toContain("arched");
  expect(report).toContain("lighting=emergency");
}, 15000);
