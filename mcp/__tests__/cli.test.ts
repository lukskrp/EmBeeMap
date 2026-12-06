// Phase 1 gate: ops behave, goldens are stable, the import boundary holds,
// and the bundled CLI runs under plain node.
import { describe, expect, it, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { loadProjectFile } from "../src/project";
import { validateOp } from "../src/ops/validate";
import { inspectOp } from "../src/ops/inspect";
import { exportMapOp, exportSiegeOp } from "../src/ops/export";
import { paletteOp } from "../src/ops/palette";
import { registryOp } from "../src/ops/registry";
import { CodedError } from "../src/envelope";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);

const invalid = () => loadProjectFile(td("invalid-codes.embeemap.json"));
const minimal = () => loadProjectFile(td("minimal-valid.embeemap.json"));

describe("ops", () => {
  it("validate reports the exact issue set on the invalid fixture", async () => {
    const env = validateOp(invalid());
    expect(env.ok).toBe(false);
    expect(env.data).toEqual({ errorCount: 6, warningCount: 1 });
    expect(env.validation.errors.map((e) => e.code)).toEqual(["E1", "E2", "E2", "E3", "E6", "E5"]);
    expect(env.validation.warnings.map((e) => e.code)).toEqual(["E11"]);
    await expect(env).toMatchFileSnapshot(td("expected/validate-invalid.json"));
  });

  it("validate passes the minimal fixture with only spawn-count warnings", () => {
    const env = validateOp(minimal());
    expect(env.ok).toBe(true);
    expect(env.data).toEqual({ errorCount: 0, warningCount: 2 });
    expect(env.validation.warnings.map((e) => e.code)).toEqual(["E2", "E2"]);
  });

  it("inspect summarizes the minimal fixture", () => {
    const env = inspectOp(minimal());
    expect(env.ok).toBe(true);
    expect(env.data).toMatchObject({
      mapName: "fixture_minimal",
      worldBrushes: 1,
      entities: 7,
      spawns: { team1: 2, team2: 2 },
      intermissions: 1,
      objectives: 2,
    });
    expect(env.data?.bbox).toEqual({ min: [0, 0, 0], max: [512, 512, 16] });
    expect(env.data?.entitiesByClass["info_player_intermission"]).toBe(1);
  });

  it("export-map matches the golden .map text", async () => {
    const env = exportMapOp(minimal(), "-");
    expect(env.ok).toBe(true);
    expect(env.data?.bytes).toBeGreaterThan(100);
    await expect(env.data?.text).toMatchFileSnapshot(td("expected/export-map-minimal.map"));
  });

  it("export-siege matches the golden .siege text", async () => {
    const env = exportSiegeOp(minimal(), "-");
    expect(env.ok).toBe(true);
    expect(env.data?.bytes).toBeGreaterThan(50);
    await expect(env.data?.text).toMatchFileSnapshot(td("expected/export-siege-minimal.siege"));
  });

  it("export-siege blocks on invalid blocks", () => {
    const proj = minimal();
    const broken = { ...proj, file: { ...proj.file, siege: { ...proj.file.siege, teams: { team1: "Nope", team2: "Beta" } } } };
    const env = exportSiegeOp(broken, "-");
    expect(env.ok).toBe(false);
    expect(env.validation.errors.length).toBeGreaterThan(0);
  });

  it("palette lists entries and filters by query", () => {
    const all = paletteOp(undefined);
    expect(all.ok).toBe(true);
    expect(all.data!.length).toBeGreaterThan(20);
    for (const e of all.data!) expect(e.classname).toBeTruthy();
    const filtered = paletteOp("capture");
    expect(filtered.data!.length).toBeGreaterThan(0);
    expect(filtered.data!.length).toBeLessThan(all.data!.length);
    expect(filtered.data!.every((e) => /capture/i.test(e.classname + e.category + e.hint))).toBe(true);
  });

  it("registry lists defs and resolves one classname", () => {
    const all = registryOp(undefined);
    expect(all.ok).toBe(true);
    expect(Array.isArray(all.data)).toBe(true);
    expect((all.data as unknown[]).length).toBeGreaterThan(20);
    const one = registryOp("info_player_intermission");
    expect(one.ok).toBe(true);
    expect(one.data).toMatchObject({ classname: "info_player_intermission" });
    expect(() => registryOp("nope_not_a_class")).toThrow(CodedError);
  });

  it("loadProjectFile rejects missing and malformed files", () => {
    expect(() => loadProjectFile(td("does-not-exist.json"))).toThrow(/cannot read/);
    expect(() => loadProjectFile(td("not-a-project.txt"))).toThrow(/invalid project file/);
  });
});

describe("headless import boundary", () => {
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".ts")) sources.push(p);
    }
  };
  walk(join(here, "..", "src"));
  const blocked = [
    /\.\.\/src\/(store|App|main)(\.ts)?["']/,
    /\.\.\/src\/components\//,
    /\.\.\/src\/hooks\//,
    /\/lib\/(assets|tauriActions|tga|hotkeys)["']/,
    /from\s+["'](zustand|three|react)(["'/])/,
  ];
  it("mcp sources import only the headless-safe surface", () => {
    expect(sources.length).toBeGreaterThan(0);
    for (const f of sources) {
      const text = readFileSync(f, "utf8");
      for (const line of text.split("\n")) {
        if (!line.trim().startsWith("import")) continue;
        for (const re of blocked) expect(`${f}: ${line.trim()}`).not.toMatch(re);
      }
    }
  });
});

describe("bundled CLI under plain node", () => {
  const dist = join(here, "..", "dist", "cli.js");
  beforeAll(() => {
    mkdirSync(join(here, "..", "dist"), { recursive: true });
    buildSync({
      entryPoints: [join(here, "..", "src", "cli.ts")],
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node20",
      outfile: dist,
      logLevel: "silent",
    });
    expect(existsSync(dist)).toBe(true);
  }, 120000);

  const run = (args: string[]): { status: number; stdout: string; stderr: string } => {
    try {
      const stdout = execFileSync(process.execPath, [dist, ...args], { encoding: "utf8", timeout: 60000 });
      return { status: 0, stdout, stderr: "" };
    } catch (e) {
      const err = e as { status?: unknown; stdout?: unknown; stderr?: unknown };
      return {
        status: typeof err.status === "number" ? err.status : 1,
        stdout: String(err.stdout ?? ""),
        stderr: String(err.stderr ?? ""),
      };
    }
  };

  it("validate --json reports E1 first and exits 1 on the invalid fixture", () => {
    const r = run(["validate", "--project", td("invalid-codes.embeemap.json"), "--json"]);
    expect(r.status).toBe(1);
    const env = JSON.parse(r.stdout);
    expect(env.ok).toBe(false);
    expect(env.validation.errors[0].code).toBe("E1");
    expect(env.data).toEqual({ errorCount: 6, warningCount: 1 });
  });

  it("validate --json passes the minimal fixture with exit 0", () => {
    const r = run(["validate", "--project", td("minimal-valid.embeemap.json"), "--json"]);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).ok).toBe(true);
  });

  it("palette and registry work headless", () => {
    const p = run(["palette", "--search", "light", "--json"]);
    expect(p.status).toBe(0);
    expect(JSON.parse(p.stdout).data.length).toBeGreaterThan(0);
    const g = run(["registry", "--classname", "info_siege_objective", "--json"]);
    expect(g.status).toBe(0);
    expect(JSON.parse(g.stdout).data.classname).toBe("info_siege_objective");
  });

  it("rejects unknown commands and missing files with exit 2", () => {
    expect(run(["frobnicate"]).status).toBe(2);
    expect(run(["validate"]).status).toBe(2);
    expect(run(["validate", "--project", td("nope.json"), "--json"]).status).toBe(2);
  });
});
