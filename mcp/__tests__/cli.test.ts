// Phase 1 gate: ops behave, goldens are stable, the import boundary holds,
// and the bundled CLI runs under plain node.
import { describe, expect, it, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { deflateSync } from "node:zlib";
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
    expect(env.data).toEqual({ errorCount: 6, warningCount: 5 });
    expect(env.validation.errors.map((e) => e.code)).toEqual(["E1", "E2", "E2", "E3", "E6", "E5"]);
    expect(env.validation.warnings.map((e) => e.code)).toEqual(["E11", "E19", "E19", "E19", "E19"]);
    await expect(env).toMatchFileSnapshot(td("expected/validate-invalid.json"));
  });

  it("validate passes the minimal fixture with only spawn-count warnings", () => {
    const env = validateOp(minimal());
    expect(env.ok).toBe(true);
    expect(env.data).toEqual({ errorCount: 0, warningCount: 6 });
    expect(env.validation.warnings.map((e) => e.code)).toEqual(["E2", "E2", "E19", "E19", "E19", "E19"]);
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
    /\/lib\/(assets|tauriActions|tga|hotkeys)(\.ts)?["']/,
    /from\s+["'](zustand|three|react)(["'/])/,
    /["']@tauri-apps\//,
    /["']vite["'\/]/,
    /["'][^"']*\.png["']/,
  ];
  it("mcp sources import only the headless-safe surface", () => {
    expect(sources.length).toBeGreaterThan(0);
    for (const f of sources) {
      const text = readFileSync(f, "utf8");
      for (const line of text.split("\n")) {
        const t = line.trim();
        // Static imports start the line; dynamic ones may sit mid-line.
        if (!t.startsWith("import") && !t.includes("import(")) continue;
        for (const re of blocked) expect(`${f}: ${t}`).not.toMatch(re);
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

  // Minimal RGB PNG encoder (filter-0 scanlines) for screenshot fixtures.
  const crc32 = (buf: Uint8Array): number => {
    const t: number[] = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]!) & 255]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const td = new Uint8Array(4 + data.length);
    td.set([...type].map((ch) => ch.charCodeAt(0)), 0);
    td.set(data, 4);
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length);
    out.set(td, 4);
    new DataView(out.buffer).setUint32(8 + data.length, crc32(td));
    return out;
  };
  const barPng = (w: number, h: number, x0: number, x1: number): Uint8Array => {
    const raw = new Uint8Array(h * (1 + w * 3));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = x >= x0 && x < x1 ? 255 : 0;
      raw.set([v, v, v], y * (1 + w * 3) + 1 + x * 3);
    }
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, w);
    new DataView(ihdr.buffer).setUint32(4, h);
    ihdr[8] = 8; ihdr[9] = 2;
    const parts = [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", new Uint8Array(deflateSync(raw))),
      chunk("IEND", new Uint8Array(0)),
    ];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };

  it("validate --json reports E1 first and exits 1 on the invalid fixture", () => {
    const r = run(["validate", "--project", td("invalid-codes.embeemap.json"), "--json"]);
    expect(r.status).toBe(1);
    const env = JSON.parse(r.stdout);
    expect(env.ok).toBe(false);
    expect(env.validation.errors[0].code).toBe("E1");
    expect(env.data).toEqual({ errorCount: 6, warningCount: 5 });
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

  it("bsp-scan censuses a .bsp headless (json + human, rejects extras)", () => {
    // Minimal RBSP: worldspawn + 1 quad planar surface.
    const enc = new TextEncoder();
    const ent = enc.encode('{\n"classname" "worldspawn"\n}\n');
    const sh = new Uint8Array(72);
    sh.set(enc.encode("textures/x/a").subarray(0, 63), 0);
    const v = new Uint8Array(4 * 80);
    const vd = new DataView(v.buffer);
    [[0, 0, 0], [64, 0, 0], [64, 64, 0], [0, 64, 0]].forEach((p, i) => {
      vd.setFloat32(i * 80, p[0]!, true); vd.setFloat32(i * 80 + 4, p[1]!, true); vd.setFloat32(i * 80 + 8, p[2]!, true);
    });
    const su = new Uint8Array(148);
    new DataView(su.buffer).setInt32(8, 1, true);
    const dir = mkdtempSync(join(tmpdir(), "embee-bspcli-"));
    try {
      const chunks = [ent, sh,
        new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0),
        new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0),
        v, new Uint8Array(24), new Uint8Array(0), su,
        new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0)];
      // fix DRAWINDEXES chunk (index 11): two tris over the quad
      const ix = new Uint8Array(24);
      const id = new DataView(ix.buffer);
      [0, 1, 2, 0, 2, 3].forEach((n, i) => id.setInt32(i * 4, n, true));
      chunks[11] = ix;
      new DataView(su.buffer).setInt32(16, 4, true);
      new DataView(su.buffer).setInt32(24, 6, true);
      let ofs = 152;
      const lumps = chunks.map((c) => { const o = ofs; ofs += c.length; return [o, c.length] as const; });
      const out = new Uint8Array(ofs);
      out.set([0x52, 0x42, 0x53, 0x50], 0);
      new DataView(out.buffer).setInt32(4, 1, true);
      const hd = new DataView(out.buffer, 8, 144);
      lumps.forEach(([o, l], i) => { hd.setInt32(i * 8, o, true); hd.setInt32(i * 8 + 4, l, true); });
      let p = 152;
      for (const c of chunks) { out.set(c, p); p += c.length; }
      const f = join(dir, "cli.bsp");
      writeFileSync(f, out);
      const j = run(["bsp-scan", "--bsp", f, "--json"]);
      expect(j.status).toBe(0);
      expect(JSON.parse(j.stdout).data).toMatchObject({ kind: "bsp-scan", map: "cli", verts: 4, faces: 1 });
      const h = run(["bsp-scan", "--bsp", f]);
      expect(h.status).toBe(0);
      expect(h.stdout).toMatch(/cli — RBSP v1/);
      expect(h.stdout).toMatch(/entities: 1/);
      expect(run(["bsp-scan"]).status).toBe(2);
      expect(run(["bsp-scan", "--bsp", join(dir, "nope.bsp"), "--json"]).status).toBe(2);
      expect(run(["bsp-scan", "--bsp", f, "--project", td("minimal-valid.embeemap.json")]).status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects unknown commands and missing files with exit 2", () => {
    expect(run(["frobnicate"]).status).toBe(2);
    expect(run(["validate"]).status).toBe(2);
    expect(run(["validate", "--project", td("nope.json"), "--json"]).status).toBe(2);
  });

  it("suggests the closest command on typos", () => {
    const r = run(["brush-bx", "--project", td("minimal-valid.embeemap.json")]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/did you mean "brush-box"/);
  });

  it("completion prints a shell script with the command list", () => {
    const b = run(["completion", "--shell", "bash"]);
    expect(b.status).toBe(0);
    expect(b.stdout).toMatch(/_embee/);
    expect(b.stdout).toMatch(/brush-box/);
    expect(b.stdout).toMatch(/bsp-import/);
    expect(b.stdout).toMatch(/--verify-compile/);
    expect(b.stdout).toMatch(/--source-bsp/);
    expect(run(["completion", "--shell", "fish"]).status).toBe(2);
  });

  it("selection-save persists and --sel resolves on region commands", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-sel-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      copyFileSync(td("minimal-valid.embeemap.json"), proj);
      const save = run(["selection-save", "--project", proj, "--name", "corner",
        "--region", "0,0,0,512,512,64", "--in-place", "--json"]);
      expect(save.status).toBe(0);
      expect(JSON.parse(save.stdout).ok).toBe(true);
      const q = run(["brush-query", "--project", proj, "--sel", "corner", "--json"]);
      expect(q.status).toBe(0);
      expect(JSON.parse(q.stdout).data.matchingBrushes).toBeGreaterThanOrEqual(1);
      const missing = run(["brush-query", "--project", proj, "--sel", "nope", "--json"]);
      expect(missing.status).toBe(2);
      expect(JSON.parse(missing.stdout).error).toMatch(/no selection "nope"/);
      const both = run(["brush-query", "--project", proj, "--sel", "corner", "--region", "0,0,0,1,1,1"]);
      expect(both.status).toBe(2);
      expect(both.stderr).toMatch(/one of --region or --sel/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("waypoint-add/list/link/validate round-trip through the CLI", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-wp-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      copyFileSync(td("minimal-valid.embeemap.json"), proj);
      const add = run(["waypoint-add", "--project", proj, "--at", "64,64,24", "--out", join(dir, "w1.embeemap.json"), "--json"]);
      expect(add.status).toBe(0);
      expect(JSON.parse(add.stdout).data).toMatchObject({ kind: "waypoint-add", id: "wp_1" });
      const w1 = join(dir, "w1.embeemap.json");
      const add2 = run(["waypoint-add", "--project", w1, "--at", "164,64,24", "--out", join(dir, "w2.embeemap.json"), "--json"]);
      expect(add2.status).toBe(0);
      const w2 = join(dir, "w2.embeemap.json");
      const list = run(["waypoint-list", "--project", w2, "--json"]);
      expect(list.status).toBe(0);
      expect(JSON.parse(list.stdout).data.count).toBe(2);
      const valid = run(["waypoint-validate", "--project", w2, "--json"]);
      expect(valid.status).toBe(0);
      expect(JSON.parse(valid.stdout).data.count).toBe(0);
      // far node on the floor but out of auto-link range is an orphan, and linking it clears E21
      const far = run(["waypoint-add", "--project", w2, "--at", "500,500,24", "--out", join(dir, "w3.embeemap.json"), "--json"]);
      expect(far.status).toBe(0);
      const w3 = join(dir, "w3.embeemap.json");
      expect(JSON.parse(run(["waypoint-validate", "--project", w3, "--json"]).stdout).data.count).toBe(1);
      const link = run(["waypoint-link", "--project", w3, "--a", "wp_2", "--b", "wp_3", "--force-jump", "--out", join(dir, "w4.embeemap.json"), "--json"]);
      expect(link.status).toBe(0);
      expect(JSON.parse(link.stdout).data).toMatchObject({ kind: "waypoint-link", linked: true });
      expect(JSON.parse(run(["waypoint-validate", "--project", join(dir, "w4.embeemap.json"), "--json"]).stdout).data.count).toBe(0);
      const del = run(["waypoint-delete", "--project", join(dir, "w4.embeemap.json"), "--id", "wp_3", "--out", join(dir, "w5.embeemap.json"), "--json"]);
      expect(del.status).toBe(0);
      expect(JSON.parse(run(["waypoint-list", "--project", join(dir, "w5.embeemap.json"), "--json"]).stdout).data.count).toBe(2);
      // unknown ids are refused (mutating-op USAGE surfaces as exit 1 with a USAGE envelope, like selection-delete)
      const badLink = run(["waypoint-link", "--project", w2, "--a", "wp_1", "--b", "nope", "--out", join(dir, "x.embeemap.json"), "--json"]);
      expect(badLink.status).toBe(1);
      expect(JSON.parse(badLink.stdout).code).toBe("USAGE");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("overlay-score grades a screenshot against the bookmark reference", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-ov-"));
    try {
      const proj = JSON.parse(readFileSync(td("minimal-valid.embeemap.json"), "utf8")) as Record<string, unknown>;
      (proj["mapDoc"] as Record<string, unknown>)["cameraBookmarks"] =
        [{ name: "Base", pos: [10, 20, 30], target: [0, 0, 0] }];
      (proj["editor"] as Record<string, unknown>) = { ...((proj["editor"] as Record<string, unknown>) ?? {}), referenceImages: ["ref.png"] };
      const p = join(dir, "p.embeemap.json");
      writeFileSync(p, JSON.stringify(proj));
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), barPng(320, 200, 100, 140));
      const same = join(dir, "same.png");
      writeFileSync(same, barPng(320, 200, 100, 140));
      const shifted = join(dir, "shifted.png");
      writeFileSync(shifted, barPng(320, 200, 148, 188));
      const ok = run(["overlay-score", "--project", p, "--bookmark", "Base", "--screenshot", same, "--json"]);
      expect(ok.status).toBe(0);
      expect(JSON.parse(ok.stdout).data).toMatchObject({ kind: "overlay-score", score: 100, reference: "ref.png" });
      const worse = run(["overlay-score", "--project", p, "--bookmark", "Base", "--screenshot", shifted, "--json"]);
      expect(worse.status).toBe(0);
      const ws = JSON.parse(worse.stdout).data.score as number;
      expect(ws).toBeLessThan(100);
      expect(ws).toBeGreaterThan(0);
      expect(run(["overlay-score", "--project", p, "--bookmark", "Nope", "--screenshot", same, "--json"]).status).toBe(2);
      expect(run(["overlay-score", "--project", p, "--bookmark", "Base", "--screenshot", same, "--size", "3"]).status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("playtest-copy clips a region and playtest-score grades the run", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-pt-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      const base = JSON.parse(readFileSync(td("minimal-valid.embeemap.json"), "utf8")) as unknown as Record<string, unknown>;
      (base["editor"] as Record<string, unknown>) = { ...((base["editor"] as Record<string, unknown>) ?? {}), referenceImages: ["ref.png"] };
      writeFileSync(proj, JSON.stringify(base));
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), barPng(320, 200, 100, 140));
      // default copy: whole map
      const copy = run(["playtest-copy", "--project", proj, "--json"]);
      expect(copy.status).toBe(0);
      const cdata = JSON.parse(copy.stdout).data as { name: string; path: string; scope: string };
      expect(cdata.scope).toBe("whole map");
      expect(JSON.parse(readFileSync(cdata.path, "utf8")).mapDoc.worldBrushes.length)
        .toBe((base["mapDoc"] as Record<string, unknown[]>)["worldBrushes"]!.length);
      // region copy: subset + stats
      const clip = run(["playtest-copy", "--project", proj, "--name", "pt-corner", "--region", "0,0,0,256,256,64", "--json"]);
      expect(clip.status).toBe(0);
      expect(JSON.parse(clip.stdout).data).toMatchObject({ name: "pt-corner", scope: expect.stringMatching(/region/) });
      expect(run(["playtest-copy", "--project", proj, "--region", "0,0,0,1,1,1", "--sel", "x"]).status).toBe(2);
      // recorded run: two shots, one posed
      const rund = join(dir, "playtest", "run-abc");
      mkdirSync(rund, { recursive: true });
      writeFileSync(join(rund, "shot-001.png"), barPng(320, 200, 100, 140));
      writeFileSync(join(rund, "shot-002.png"), barPng(320, 200, 148, 188));
      writeFileSync(join(rund, "path.json"), JSON.stringify({ shots: [{ name: "shot-001.png", pos: [1, 2, 3], target: [0, 0, 0] }] }));
      const scored = run(["playtest-score", "--project", proj, "--run", "run-abc", "--json"]);
      expect(scored.status).toBe(0);
      const sdata = JSON.parse(scored.stdout).data as {
        kind: string; count: number; mean: number;
        best: { name: string }; worst: { name: string };
        shots: Array<{ name: string; score: number; pos: unknown }>;
      };
      expect(sdata).toMatchObject({ kind: "playtest-score", count: 2, reference: "ref.png" });
      expect(sdata.best.name).toBe("shot-001.png");
      expect(sdata.shots[0].pos).toEqual([1, 2, 3]);
      expect(sdata.shots[1].pos).toBeNull();
      expect(run(["playtest-score", "--project", proj, "--run", "nope", "--json"]).status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("--format table renders columns for list commands", () => {
    const t = run(["brush-query", "--project", td("minimal-valid.embeemap.json"), "--format", "table"]);
    expect(t.status).toBe(0);
    const lines = t.stdout.trim().split("\n");
    expect(lines[0]).toMatch(/brush\s+dims/);
    expect(JSON.parse(run(["brush-query", "--project", td("minimal-valid.embeemap.json"), "--format", "json"]).stdout).ok).toBe(true);
    expect(run(["brush-query", "--project", td("minimal-valid.embeemap.json"), "--format", "yaml"]).status).toBe(2);
  });

  it("runs a recipe end to end with one write, dry-run writes nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-run-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      copyFileSync(td("minimal-valid.embeemap.json"), proj);
      const recipe = join(dir, "r.json");
      writeFileSync(recipe, JSON.stringify({
        version: 1, name: "corner",
        steps: [
          { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
          { op: "selection-save", args: { name: "corner", region: [600, 600, 0, 900, 900, 128] } },
          { op: "validate", note: "checkpoint" },
        ],
      }));
      const before = readFileSync(proj, "utf8");
      const dry = run(["run", "--project", proj, "--recipe", recipe, "--dry-run"]);
      expect(dry.status).toBe(0);
      expect(dry.stdout).toMatch(/dry run — no write/);
      expect(readFileSync(proj, "utf8")).toBe(before); // untouched
      const out = join(dir, "o.embeemap.json");
      const live = run(["run", "--project", proj, "--recipe", recipe, "--out", out, "--json"]);
      expect(live.status).toBe(0);
      const env = JSON.parse(live.stdout);
      expect(env.ok).toBe(true);
      expect(env.data.applied).toBe(3);
      const saved = JSON.parse(readFileSync(out, "utf8"));
      expect(saved.selections.corner.max).toEqual([900, 900, 128]);
      expect(saved.mapDoc.worldBrushes.length).toBeGreaterThan(JSON.parse(before).mapDoc.worldBrushes.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("run stops at the first failing step and names it", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-runfail-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      copyFileSync(td("minimal-valid.embeemap.json"), proj);
      const recipe = join(dir, "r.json");
      writeFileSync(recipe, JSON.stringify({
        version: 1,
        steps: [
          { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
          { op: "place-brick", args: { brick: "no-such-brick", at: [0, 0, 0] } },
        ],
      }));
      const out = join(dir, "o.embeemap.json");
      const r = run(["run", "--project", proj, "--recipe", recipe, "--out", out, "--json"]);
      expect(r.status).not.toBe(0);
      expect(JSON.parse(r.stdout).error).toMatch(/step 2 \(place-brick\)/);
      expect(existsSync(out)).toBe(false); // nothing written on failure
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("stamp-place drops a project stamp, mirror-brushes mirrors it back", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-stamp-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      const base = JSON.parse(readFileSync(td("minimal-valid.embeemap.json"), "utf8"));
      base.stamps = {
        hut: {
          name: "hut", anchor: [32, 32, 16], size: [64, 64, 32],
          entities: [{ classname: "light", fields: { classname: "light", origin: "32 32 64" }, origin: [32, 32, 64] }],
          worldBrushes: [{
            planes: [
              { p1: [0, 0, 0], p2: [0, 64, 0], p3: [0, 64, 32], texture: "textures/embeemap_starter/rock", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
              { p1: [64, 0, 0], p2: [64, 64, 32], p3: [64, 64, 0], texture: "textures/embeemap_starter/rock", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
              { p1: [0, 0, 0], p2: [64, 0, 32], p3: [64, 0, 0], texture: "textures/embeemap_starter/rock", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
              { p1: [0, 64, 0], p2: [64, 64, 0], p3: [64, 64, 32], texture: "textures/embeemap_starter/rock", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
              { p1: [0, 0, 0], p2: [64, 0, 0], p3: [64, 64, 0], texture: "textures/embeemap_starter/rock", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
              { p1: [0, 0, 32], p2: [64, 64, 32], p3: [64, 0, 32], texture: "textures/embeemap_starter/rock", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
            ],
          }],
          src: [null],
        },
      };
      writeFileSync(proj, JSON.stringify(base));
      const before = base.mapDoc.worldBrushes.length;
      const out = join(dir, "o.embeemap.json");
      const s = run(["stamp-place", "--project", proj, "--stamp", "hut", "--at", "2000,2000,0", "--out", out, "--json"]);
      expect(s.status).toBe(0);
      expect(JSON.parse(s.stdout).ok).toBe(true);
      const placed = JSON.parse(readFileSync(out, "utf8"));
      expect(placed.mapDoc.worldBrushes.length).toBe(before + 1);
      // mirror the new box back across its own center plane
      const m = run(["mirror-brushes", "--project", out, "--region", "2000,2000,0,2064,2064,32", "--axis", "x", "--in-place", "--json"]);
      expect(m.status).toBe(0);
      expect(JSON.parse(m.stdout).data).toMatchObject({ kind: "mirror-brushes", axis: "x" });
      const bad = run(["stamp-place", "--project", proj, "--stamp", "missing", "--at", "0,0,0", "--out", join(dir, "x.embeemap.json")]);
      expect(bad.status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("snapshot commands round-trip through sidecar files", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-snap-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      copyFileSync(td("minimal-valid.embeemap.json"), proj);
      const s = run(["snapshot-save", "--project", proj, "--name", "v1", "--json"]);
      expect(s.status).toBe(0);
      expect(JSON.parse(s.stdout).ok).toBe(true);
      expect(existsSync(join(dir, "snapshots", "v1.embeemap.json"))).toBe(true);
      const l = run(["snapshot-list", "--project", proj, "--json"]);
      expect(JSON.parse(l.stdout).data.count).toBe(1);
      // mutate, then restore over a copy
      const mutated = JSON.parse(readFileSync(proj, "utf8"));
      mutated.mapDoc.mapName = "mutated_name";
      writeFileSync(proj, JSON.stringify(mutated));
      const out = join(dir, "o.embeemap.json");
      const r = run(["snapshot-restore", "--project", proj, "--name", "v1", "--out", out, "--json"]);
      expect(r.status).toBe(0);
      expect(JSON.parse(readFileSync(out, "utf8")).mapDoc.mapName).toBe("fixture_minimal");
      const d = run(["snapshot-delete", "--project", proj, "--name", "v1", "--json"]);
      expect(d.status).toBe(0);
      expect(JSON.parse(d.stdout).ok).toBe(true);
      expect(existsSync(join(dir, "snapshots", "v1.embeemap.json"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
