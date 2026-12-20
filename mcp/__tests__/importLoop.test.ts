// Headless import-loop regression (specs/agentic-import-spec.md §5/§6):
// spawn the bundled CLI under plain node and drive the full agentic chain
//   bsp-scan -> bsp-import / run --source-bsp|map -> validate -> export-map
//   -> (--verify-compile) census-compare
// over committed, self-authored fixtures.
//
// Fixture provenance (cookbook): everything under mcp/testdata/import/ is
// self-authored probe-generated, no third-party content — see
// mcp/testdata/import/PROVENANCE.md for generation commands, the locked
// q3map2 SHA256 pin, and per-file SHA256s (pinned again in the "fixtures on
// disk" test below). Four r1-probe stems (patchonly / mixed / worldorg /
// worldorgpatch): authored `<stem>.src.map`, no-image convert output
// `<stem>.dec-noimg.map`, post-`-bsp` snapshot `<stem>.bsp-stage.bsp`, plus
// shared staging (shaders/room.shader + textures/embeemap/gray.tga, 32px).
// No swgeek/grievous/mymap bytes are committed. The uv-synth golden is
// referenced in place at src/lib/__tests__/fixtures/uv-synth.*.
//
// Harness rules (spec §6): unique tmp cli.js bundle via esbuild buildSync
// (outfile in mkdtempSync, so workers never collide with cli.test.ts);
// copy-first fixtures into per-test tmpdirs (the --bsp leg writes
// `<stem>_converted.map` beside its input — never point a mutating leg at
// the committed fixtures); finally rmSync cleanup; no retries. Goldens
// under testdata/import/expected/ hold sanitized envelope `data` only:
// savedAt + entity ids stripped, absolute tmp/repo/binary paths normalized,
// q3map2 logTails dropped (never golden raw logs or BSP bytes). Goldens are
// generated deliberately and reviewed — never blind `-u` (see report).
// No lab check.mjs/compare.mjs at runtime; no CI wiring.
//
// Env gates (all opt-in, default run stays fast/deterministic):
// - --bsp legs: hash-gated on the locked binary (EMBEE_Q3MAP2 env or
//   src-tauri/target/debug/q3map2.exe, SHA256 pin below) via describe.skipIf.
// - --verify-compile: double opt-in EMBEE_VERIFY_COMPILE=1 (this process)
//   + hash-gated binary; child env carries EMBEE_Q3MAP2 + TZ=UTC.
// - Real corpus: EMBEE_REAL_CORPUS_DIR=<dir of .bsp files> (local only);
//   tallies validation codes structurally — no hardcoded expected counts.
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { serializeMapForCompiler } from "../../src/lib/mapParser";
import type { MapDoc } from "../../src/types/entities";

type Rec = Record<string, unknown>;

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const fix = (n: string) => join(here, "..", "testdata", "import", n);
const uvSynthFix = (n: string) => join(repoRoot, "src", "lib", "__tests__", "fixtures", n);

/** Locked q3map2 pin (spec §3): hash-gate before any spawn, never committed. */
const Q3MAP2_PIN = "C38475D0E691DCF6E2CA2C69145E6C3DFFF953192BB99145E0B578271D77C88B";

function sha256File(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex").toUpperCase();
}

/** Locked binary for hash-gated legs: EMBEE_Q3MAP2 env, else debug build. */
function findLockedBinary(): string | null {
  const candidates = [
    process.env["EMBEE_Q3MAP2"],
    join(repoRoot, "src-tauri", "target", "debug", "q3map2.exe"),
  ].filter((v): v is string => typeof v === "string" && v.length > 0);
  for (const c of candidates) {
    try {
      if (!statSync(c).isFile()) continue;
    } catch { continue; }
    return sha256File(c) === Q3MAP2_PIN ? c : null; // hash mismatch: gated off, no fallthrough games
  }
  return null;
}
const BIN = findLockedBinary();
const binOk = BIN !== null;

// ---------------------------------------------------------------- bundle

let bundleDir: string | null = null;
let cliJs = "";

beforeAll(() => {
  bundleDir = mkdtempSync(join(tmpdir(), "embee-importloop-bundle-"));
  cliJs = join(bundleDir, "cli.js");
  buildSync({
    entryPoints: [join(here, "..", "src", "cli.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    outfile: cliJs,
    logLevel: "silent",
  });
  expect(existsSync(cliJs)).toBe(true);
}, 120000);

afterAll(() => {
  if (bundleDir) rmSync(bundleDir, { recursive: true, force: true });
});

interface RunResult { status: number; stdout: string; stderr: string }

/** Spawn the bundled CLI. EMBEE_* import env is scrubbed unless a case sets it. */
function run(args: string[], env: Record<string, string> = {}, timeoutMs = 120000): RunResult {
  const baseEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "EMBEE_Q3MAP2" && k !== "EMBEE_VERIFY_COMPILE") baseEnv[k] = v;
  }
  try {
    const stdout = execFileSync(process.execPath, [cliJs, ...args], {
      encoding: "utf8", timeout: timeoutMs, env: { ...baseEnv, ...env }, maxBuffer: 64 * 1024 * 1024,
    });
    return { status: 0, stdout, stderr: "" };
  } catch (e) {
    const err = e as { status?: unknown; stdout?: unknown; stderr?: unknown };
    return {
      status: typeof err.status === "number" ? err.status : -1,
      stdout: String(err.stdout ?? ""),
      stderr: String(err.stderr ?? ""),
    };
  }
}

interface EnvelopeLike { ok: boolean; data: Rec | null; error: string | null; code: string | null; validation: { errors: Array<{ code: string }>; warnings: Array<{ code: string }> } }

function envelopeOf(r: RunResult): EnvelopeLike {
  return JSON.parse(r.stdout) as EnvelopeLike;
}
const errorCodes = (env: EnvelopeLike) => env.validation.errors.map((e) => e.code);
const warningCodes = (env: EnvelopeLike) => env.validation.warnings.map((e) => e.code);

// ------------------------------------------------------------ sanitizing

/** Absolute-path replacements (both separators), longest first. */
function pathReplacements(dir: string): Array<[string, string]> {
  const raw: Array<[string, string]> = [
    [dir, "<TMP>"],
    [fix(""), "<FIX>"],
    [repoRoot, "<REPO>"],
  ];
  if (BIN) raw.push([BIN, "<BIN>"]);
  const out: Array<[string, string]> = [];
  for (const [from, to] of raw) {
    if (!from) continue;
    out.push([from, to]);
    const slashed = from.replaceAll("\\", "/");
    if (slashed !== from) out.push([slashed, to]);
  }
  out.sort((a, b) => b[0].length - a[0].length);
  return out;
}

/**
 * Golden/fixed-point normalization: drop savedAt/key ids/log tails, scrub
 * generated entity-id tokens in strings, normalize absolute paths.
 */
function sanitize(value: unknown, replacements: Array<[string, string]>): unknown {
  if (Array.isArray(value)) return value.map((v) => sanitize(v, replacements));
  if (value !== null && typeof value === "object") {
    const out: Rec = {};
    for (const [k, v] of Object.entries(value as Rec)) {
      if (k === "savedAt" || k === "id" || k === "logTail" || k === "stdout" || k === "stderr") continue;
      out[k] = sanitize(v, replacements);
    }
    return out;
  }
  if (typeof value === "string") {
    let s = value;
    for (const [from, to] of replacements) s = s.split(from).join(to);
    s = s.replace(/\be[0-9a-z]{6,}_\d+\b/g, "e_<id>");
    s = s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>");
    return s;
  }
  return value;
}

const sanitizedData = (data: Rec, dir: string): string =>
  `${JSON.stringify(sanitize(data, pathReplacements(dir)), null, 2)}\n`;

// ---------------------------------------------------------------- helpers

function tmpDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** Copy-first: committed dec map lands in the tmpdir as `<stem>.map`. */
function copyDec(stem: string, dir: string): string {
  const dest = join(dir, `${stem}.map`);
  copyFileSync(fix(`${stem}.dec-noimg.map`), dest);
  return dest;
}

/** Copy-first: committed stage BSP lands in the tmpdir as `<stem>.bsp`. */
function copyBsp(stem: string, dir: string): string {
  const dest = join(dir, `${stem}.bsp`);
  copyFileSync(fix(`${stem}.bsp-stage.bsp`), dest);
  return dest;
}

/** Copy-first staging assets (room.shader + gray.tga) into the tmpdir. */
function copyAssets(dir: string): string {
  const dest = join(dir, "assets");
  cpSync(fix("staging"), dest, { recursive: true });
  return dest;
}

function readProject(path: string): Rec {
  return JSON.parse(readFileSync(path, "utf8")) as Rec;
}
const mapDocOf = (proj: Rec): Rec => proj["mapDoc"] as Rec;

function docCounts(doc: Rec): Rec {
  const entities = (doc["entities"] as Rec[]) ?? [];
  const worldPatches = ((doc["worldPatches"] as Rec[]) ?? []).length;
  let patches = worldPatches;
  let entityBrushes = 0;
  for (const e of entities) {
    patches += ((e["patches"] as Rec[]) ?? []).length;
    entityBrushes += ((e["brushes"] as Rec[]) ?? []).length;
  }
  return {
    mapName: doc["mapName"],
    worldBrushes: (doc["worldBrushes"] as Rec[]).length,
    entities: entities.length,
    worldPatches,
    patches,
    entityBrushes,
  };
}

/** Authored patch verts (probe-pinned grid), index order r-major. */
function authoredPatchVerts(x0: number): Array<{ xyz: number[]; uv: number[] }> {
  const yRows = [
    [180, 180, 180, 180, 180],
    [180, 192, 196.97, 192, 180],
    [180, 196.97, 204, 196.97, 180],
    [180, 192, 196.97, 192, 180],
    [180, 180, 180, 180, 180],
  ];
  const verts: Array<{ xyz: number[]; uv: number[] }> = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      verts.push({ xyz: [x0 + 32 * c, yRows[r]![c]!, 16 + 16 * r], uv: [c / 4, r / 4] });
    }
  }
  return verts;
}

/** Multiset match: every authored vert has an imported vert within tol. */
function expectPatchAtAuthored(patch: Rec, x0: number): void {
  expect(patch["width"]).toBe(5);
  expect(patch["height"]).toBe(5);
  const verts = patch["verts"] as Array<{ xyz: number[]; uv: number[] }>;
  const authored = authoredPatchVerts(x0);
  expect(verts).toHaveLength(authored.length);
  const used = new Set<number>();
  for (const a of authored) {
    let best = -1;
    let bestDev = Infinity;
    verts.forEach((v, i) => {
      if (used.has(i)) return;
      const dev = Math.max(...a.xyz.map((n, ax) => Math.abs(n - v.xyz[ax]!)));
      if (dev < bestDev) { bestDev = dev; best = i; }
    });
    expect(best).toBeGreaterThanOrEqual(0);
    expect(bestDev).toBeLessThanOrEqual(1e-6);
    expect(verts[best]!.uv).toEqual(a.uv);
    used.add(best);
  }
}

function entityByClass(doc: Rec, classname: string): Rec {
  const found = ((doc["entities"] as Rec[]) ?? []).find((e) => e["classname"] === classname);
  expect(found, `entity ${classname}`).toBeTruthy();
  return found!;
}

/** Solid-color uncompressed TGA (header only is sniffed; pixels filler). */
function solidTga(w: number, h: number): Buffer {
  const d = Buffer.alloc(18 + w * h * 3, 128);
  d[2] = 2; d[12] = w & 255; d[13] = (w >> 8) & 255; d[14] = h & 255; d[15] = (h >> 8) & 255; d[16] = 24;
  return d;
}

const ORIGIN_NOTE = "normalized origin on 1 owner, removed 1 origin brush";
const EXPECTED_ERRORS = ["E1", "E2", "E2"];
const EXPECTED_WARNINGS = ["E17", "E19", "E19", "E19", "E19"];

interface StemInfo {
  stem: string; entities: number; worldPatches: number; patches: number; entityBrushes: number;
  patchOwner: "entity" | "world" | null; patchX0: number;
  censusFaces: number; censusFacesByType: Record<string, number>;
}
const STEMS: StemInfo[] = [
  { stem: "patchonly", entities: 2, worldPatches: 0, patches: 1, entityBrushes: 0, patchOwner: "entity", patchX0: -64, censusFaces: 7, censusFacesByType: { "1": 6, "2": 1 } },
  { stem: "mixed", entities: 2, worldPatches: 0, patches: 1, entityBrushes: 1, patchOwner: "entity", patchX0: -192, censusFaces: 13, censusFacesByType: { "1": 12, "2": 1 } },
  { stem: "worldorg", entities: 1, worldPatches: 0, patches: 0, entityBrushes: 0, patchOwner: null, patchX0: 0, censusFaces: 6, censusFacesByType: { "1": 6 } },
  { stem: "worldorgpatch", entities: 1, worldPatches: 1, patches: 1, entityBrushes: 0, patchOwner: "world", patchX0: -64, censusFaces: 7, censusFacesByType: { "1": 6, "2": 1 } },
];
const stemInfo = (stem: string): StemInfo => STEMS.find((s) => s.stem === stem)!;

/** Shared origin/patch assertions over an imported project's mapDoc. */
function expectImportedGeometry(doc: Rec, info: StemInfo): void {
  expect(docCounts(doc)).toEqual({
    mapName: info.stem, worldBrushes: 6, entities: info.entities,
    worldPatches: info.worldPatches, patches: info.patches, entityBrushes: info.entityBrushes,
  });
  if (info.patchOwner === "entity") {
    const ent = entityByClass(doc, "func_static");
    expect((ent["fields"] as Rec)["origin"]).toBe("64 32 0");
    expect(ent["origin"]).toEqual([64, 32, 0]);
    expect(((ent["patches"] as Rec[]) ?? [])).toHaveLength(1);
    expectPatchAtAuthored((ent["patches"] as Rec[])[0]!, info.patchX0);
  } else if (info.patchOwner === "world") {
    expect((doc["worldspawn"] as Rec)["origin"]).toBe("64 32 0");
    const patches = (doc["worldPatches"] as Rec[]) ?? [];
    expect(patches).toHaveLength(1);
    expectPatchAtAuthored(patches[0]!, info.patchX0);
  }
  if (info.stem === "worldorg") {
    expect((doc["worldspawn"] as Rec)["origin"]).toBe("64 32 0");
  }
  // compiler.map: the dropped origin cube must never reappear staged.
  const compilerText = serializeMapForCompiler(doc as unknown as MapDoc);
  expect(compilerText).not.toContain("system/origin");
  expect(compilerText).not.toContain("textures/textures/");
}

// ------------------------------------------------------- fixture pinning

describe("fixtures on disk (SHA256 pins match PROVENANCE.md)", () => {
  const PINS: Record<string, string> = {
    "patchonly.src.map": "C5701AB2CCF513671493994DC216442F8DDC4C3B9E9DF2110E519DB52780482A",
    "patchonly.dec-noimg.map": "DF8BB5EB6F5BA9C77A1183B6DCD36E46FE20ED1A86711EF4A099C90552860D5E",
    "patchonly.bsp-stage.bsp": "81C95A2E03E2BA1847161D5F2F24C8812E9E46F4AE2459BC04DDAF7316C3EE1C",
    "mixed.src.map": "9C5D4AF72EB59DC4A135CDC5601ABC76E87C7853609DF38C7EA2CC986CD4752A",
    "mixed.dec-noimg.map": "5D740C8BE2D1A0CEF21A61B5E4E1F221DB21B047139152BC7B03F6A0800099E8",
    "mixed.bsp-stage.bsp": "CD9375B3390651D21B547811AC8F0765BC7F70F6F5071D46858BB036B01E69FF",
    "worldorg.src.map": "73538CBAC7016C6A1B82E148CE734A43EC49A30CB09658277FBB52D491C09636",
    "worldorg.dec-noimg.map": "2176E777386DF568EBC32F6AE7E0E5F3F7FC274F3F4DC807C3AE11ABFEE0ED3F",
    "worldorg.bsp-stage.bsp": "2149ACD262D79D46B7464719AE5CCC7AEAA9DF46D1668553FAC6302962ACFA91",
    "worldorgpatch.src.map": "EC878A1DFB89D48C28BBC6C0728CD4D54C3B7536764B216F37E92B445B4A81BA",
    "worldorgpatch.dec-noimg.map": "84D8F2591A24D74DFD076572F9267688D9BEA873CC32D634398AEA588EB9E09B",
    "worldorgpatch.bsp-stage.bsp": "AC0574F292DE05AC30FD2A51C599079B9FA004E7FB4EB72E3398BC5D29AAFFFD",
    "staging/shaders/room.shader": "A70776A156146C339512CFB3D5638E39C389CD85B1745521732B83ED8C05D12D",
    "staging/textures/embeemap/gray.tga": "3F29FF7CF2BA913B083AEC2BA8E91417718613EF0CB2A10E159D6EB4077E5DA5",
  };

  it("pins every committed fixture byte-for-byte", () => {
    for (const [name, sha] of Object.entries(PINS)) {
      const p = fix(name);
      expect(existsSync(p), name).toBe(true);
      expect(sha256File(p), name).toBe(sha);
    }
    // Self-authored staging TGA really sniffs as 32x32 (UV goldens rely on it).
    const tga = readFileSync(fix("staging/textures/embeemap/gray.tga"));
    expect(tga[12]).toBe(32); expect(tga[14]).toBe(32); expect(tga[16]).toBe(24);
    // uv-synth golden is referenced in place, never copied here.
    for (const n of ["uv-synth.bsp", "uv-synth.dec.map", "uv-synth.map"]) {
      expect(existsSync(uvSynthFix(n)), n).toBe(true);
    }
  });
});

// ------------------------------------------------------------- --map leg

describe("--map leg (dec-noimg fixtures, no binary)", () => {
  for (const info of STEMS) {
    it(`imports ${info.stem}: census/origin/patch/compiler-map + golden`, async () => {
      const dir = tmpDir("embee-import-map-");
      try {
        const src = copyDec(info.stem, dir);
        const out = join(dir, `${info.stem}.embeemap.json`);
        const r = run(["bsp-import", "--map", src, "--out", out, "--json"]);
        const env = envelopeOf(r);
        // exit/ok follow validation exactly (spec §5 no-baseline gate:
        // standalone import always writes, errors ride the envelope).
        expect(r.status).toBe(1);
        expect(env.ok).toBe(false);
        expect(errorCodes(env)).toEqual(EXPECTED_ERRORS);
        expect(warningCodes(env)).toEqual(EXPECTED_WARNINGS);
        const data = env.data!;
        expect(data["kind"]).toBe("bsp-import");
        expect(String(data["source"])).toMatch(new RegExp(`${info.stem}\\.map$`));
        expect(data["converted"]).toBeNull();
        expect(data["census"]).toBeNull();
        expect(data["compile"]).toBeNull();
        expect(data["uvRestore"]).toEqual({ skipped: "no-bsp-surfaces" });
        expect(data["originNotes"]).toEqual([ORIGIN_NOTE]);
        expect(data["parseWarnings"]).toEqual([]);
        expect(Array.isArray(data["canonicalNotes"])).toBe(true);
        expect(data["validationCounts"]).toMatchObject({ errors: 3, errorCount: 3, warnings: 5, warningCount: 5 });
        expect(data["doc"]).toMatchObject({
          mapName: info.stem, worldBrushes: 6, entities: info.entities,
          worldPatches: info.worldPatches, patches: info.patches, entityBrushes: info.entityBrushes,
        });
        expect(data["out"]).toBe(out);
        expect(existsSync(out)).toBe(true); // written despite validation errors

        const proj = readProject(out);
        expect(proj["app"]).toBe("EmBeeMap");
        expect(typeof proj["savedAt"]).toBe("string");
        const doc = mapDocOf(proj);
        expectImportedGeometry(doc, info);

        await expect(sanitizedData(data, dir)).toMatchFileSnapshot(fix(`expected/map-${info.stem}.json`));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60000);
  }
});

// ------------------------------------------- re-serialize chain/fixed point

describe("re-serialize chain (validate / export-map / prefix-strip / fixed point)", () => {
  it("mixed: validate agrees, export-map clean, compiler prefix-strip proven", () => {
    const dir = tmpDir("embee-import-reser-");
    try {
      const src = copyDec("mixed", dir);
      const out = join(dir, "mixed.embeemap.json");
      const imp = run(["bsp-import", "--map", src, "--out", out, "--json"]);
      const impEnv = envelopeOf(imp);
      expect(imp.status).toBe(1);

      const val = run(["validate", "--project", out, "--json"]);
      const valEnv = envelopeOf(val);
      expect(val.status).toBe(1);
      expect(errorCodes(valEnv)).toEqual(errorCodes(impEnv));
      expect(warningCodes(valEnv)).toEqual(warningCodes(impEnv));

      const exported = join(dir, "mixed.map");
      const exp = run(["export-map", "--project", out, "--out", exported, "--json"]);
      expect(exp.status).toBe(0);
      const text = readFileSync(exported, "utf8");
      expect(text).not.toContain("system/origin");
      expect(text).toContain('"origin" "64 32 0"');
      expect(text).toContain("patchDef2");
      expect(text).toContain("embeemap/gray");

      // Prefix-strip proof on the staging serializer: a textures/-prefixed
      // token (as editor project files carry) must stage prefix-less, so
      // the compiled BSP never sees textures/textures/ (spec §3).
      const doc = JSON.parse(JSON.stringify(mapDocOf(readProject(out)))) as MapDoc;
      doc.worldBrushes[0]!.planes[0]!.texture = "textures/embeemap/gray";
      const ent = doc.entities.find((e) => e.classname === "func_static")!;
      ent.patches![0]!.shader = "textures/embeemap/gray";
      const compilerText = serializeMapForCompiler(doc);
      expect(compilerText).not.toContain("textures/textures/");
      expect(compilerText).not.toContain("textures/embeemap/gray");
      expect(compilerText).toContain("embeemap/gray");
      expect(compilerText).not.toContain("system/origin");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  it("mixed: fixed point — export then re-import re-serializes byte-identically", () => {
    const dir = tmpDir("embee-import-fixed-");
    try {
      const src = copyDec("mixed", dir);
      const out1 = join(dir, "one.embeemap.json");
      const imp1 = run(["bsp-import", "--map", src, "--out", out1, "--json"]);
      expect(imp1.status).toBe(1);
      expect(envelopeOf(imp1).data!["originNotes"]).toEqual([ORIGIN_NOTE]);

      const sub = join(dir, "again");
      mkdirSync(sub, { recursive: true });
      const exported1 = join(sub, "mixed.map");
      expect(run(["export-map", "--project", out1, "--out", exported1, "--json"]).status).toBe(0);
      const text1 = readFileSync(exported1, "utf8");

      // Re-import the exported (authored-form) map: origin already data,
      // no cube left to normalize; re-export must be the same bytes.
      // (serializeMap fmtNum rounds texdefs to 3dp, so the *text* is the
      // fixed point — the first doc can still carry longer dec texdefs.)
      const out2 = join(sub, "two.embeemap.json");
      const imp2 = run(["bsp-import", "--map", exported1, "--out", out2, "--json"]);
      const env2 = envelopeOf(imp2);
      expect(imp2.status).toBe(1);
      expect(env2.data!["originNotes"]).toEqual([]);
      expect(env2.data!["uvRestore"]).toEqual({ skipped: "no-bsp-surfaces" });
      expectImportedGeometry(mapDocOf(readProject(out2)), stemInfo("mixed"));

      const exported2 = join(sub, "mixed2.map");
      expect(run(["export-map", "--project", out2, "--out", exported2, "--json"]).status).toBe(0);
      expect(readFileSync(exported2, "utf8")).toBe(text1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
});

// ------------------------------------------------------- usage/IO negatives

describe("usage/IO negatives (exit 2)", () => {
  it("rejects bad bsp-import/run shapes with USAGE/IO envelopes", () => {
    const dir = tmpDir("embee-import-neg-");
    try {
      const srcMap = copyDec("mixed", dir);
      const srcBsp = copyBsp("mixed", dir);
      const out = join(dir, "x.embeemap.json");
      const recipe = join(dir, "r.json");
      writeFileSync(recipe, JSON.stringify({ version: 1, steps: [{ op: "validate" }] }));
      const minimal = join(dir, "minimal.embeemap.json");
      copyFileSync(join(here, "..", "testdata", "minimal-valid.embeemap.json"), minimal);

      const cases: Array<{ args: string[]; code: string; message: RegExp; env?: Record<string, string> }> = [
        { args: ["bsp-import", "--out", out, "--json"], code: "USAGE", message: /exactly one of --bsp/ },
        { args: ["bsp-import", "--bsp", srcBsp, "--map", srcMap, "--out", out, "--json"], code: "USAGE", message: /exactly one of --bsp/ },
        { args: ["bsp-import", "--map", join(dir, "nope.map"), "--out", out, "--json"], code: "IO", message: /cannot read/ },
        { args: ["bsp-import", "--bsp", join(dir, "nope.bsp"), "--out", out, "--json"], code: "IO", message: /cannot read/ },
        { args: ["bsp-import", "--map", srcMap, "--json"], code: "USAGE", message: /one of --out/ },
        { args: ["bsp-import", "--map", srcMap, "--out", out, "--in-place", "--json"], code: "USAGE", message: /exactly one/ },
        { args: ["bsp-import", "--map", srcMap, "--project", minimal, "--out", out, "--json"], code: "USAGE", message: /./ },
        { args: ["run", "--project", minimal, "--source-map", srcMap, "--recipe", recipe, "--out", out, "--json"], code: "USAGE", message: /exactly one seed/ },
        { args: ["run", "--source-map", srcMap, "--recipe", recipe, "--json"], code: "USAGE", message: /--out/ },
        { args: ["run", "--source-map", srcMap, "--recipe", recipe, "--in-place", "--json"], code: "USAGE", message: /--out/ },
        { args: ["run", "--source-bsp", srcBsp, "--recipe", recipe, "--stdout", "--json"], code: "USAGE", message: /--out/ },
      ];
      for (const c of cases) {
        const r = run(c.args, c.env ?? {});
        expect(r.status, c.args.join(" ")).toBe(2);
        const env = envelopeOf(r);
        expect(env.ok).toBe(false);
        expect(env.code).toBe(c.code);
        expect(env.data).toBeNull();
        expect(env.error ?? "").toMatch(c.message);
      }
      expect(existsSync(out)).toBe(false); // nothing written on any refusal above

      // Hash gate fails closed: a fake binary is refused before any spawn,
      // so no _converted.map can appear beside the copied input.
      const fake = join(dir, "q3map2.exe");
      writeFileSync(fake, Buffer.from("not the locked binary"));
      const gated = run(["bsp-import", "--bsp", srcBsp, "--q3map2", fake, "--out", out, "--json"]);
      expect(gated.status).toBe(2);
      const gatedEnv = envelopeOf(gated);
      expect(gatedEnv.code).toBe("IO");
      expect(gatedEnv.error ?? "").toMatch(/hash mismatch|expected SHA256/i);
      expect(existsSync(join(dir, "mixed_converted.map"))).toBe(false);

      // EMBEE_Q3MAP2 pointing at a missing file also fails closed (IO).
      const envGated = run(
        ["bsp-import", "--bsp", srcBsp, "--out", out, "--json"],
        { EMBEE_Q3MAP2: join(dir, "missing-q3map2.exe") },
      );
      expect(envGated.status).toBe(2);
      expect(envelopeOf(envGated).code).toBe("IO");
      expect(existsSync(join(dir, "mixed_converted.map"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
});

// ------------------------------------------------- run --source-map (no bin)

describe("run --source-map composability (no binary)", () => {
  const recipeText = JSON.stringify({
    version: 1, name: "import-edit",
    steps: [
      { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
      { op: "validate", note: "checkpoint" },
    ],
  });

  it("seeds from the imported dec map; delta gate tolerates pre-existing errors", () => {
    const dir = tmpDir("embee-import-runmap-");
    try {
      const src = copyDec("mixed", dir);
      const recipe = join(dir, "r.json");
      writeFileSync(recipe, recipeText);
      const out = join(dir, "edited.embeemap.json");
      const r = run(["run", "--source-map", src, "--recipe", recipe, "--out", out, "--json"]);
      const env = envelopeOf(r);
      expect(r.status).toBe(0); // no NEW validation errors beyond the import's
      expect(env.ok).toBe(true);
      const data = env.data!;
      expect(data["kind"]).toBe("run");
      expect(data["applied"]).toBe(2);
      const imp = data["import"] as Rec;
      expect(imp["kind"]).toBe("bsp-import");
      expect(imp["originNotes"]).toEqual([ORIGIN_NOTE]);
      expect(imp["doc"]).toMatchObject({ mapName: "mixed", worldBrushes: 6, entities: 2, patches: 1 });

      const doc = mapDocOf(readProject(out));
      expect((doc["worldBrushes"] as Rec[]).length).toBe(7); // imported 6 + recipe box
      expectImportedGeometry({ ...doc, worldBrushes: (doc["worldBrushes"] as Rec[]).slice(0, 6) }, stemInfo("mixed"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  it("dry-run seeds and writes nothing", () => {
    const dir = tmpDir("embee-import-rundry-");
    try {
      const src = copyDec("mixed", dir);
      const recipe = join(dir, "r.json");
      writeFileSync(recipe, recipeText);
      const r = run(["run", "--source-map", src, "--recipe", recipe, "--dry-run", "--json"]);
      expect(r.status).toBe(0);
      const env = envelopeOf(r);
      expect(env.data!["dryRun"]).toBe(true);
      expect(readdirSync(dir).some((n) => n.endsWith(".embeemap.json"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
});

// ------------------------------------------------------ --bsp leg (gated)

describe.skipIf(!binOk)("bsp leg (hash-gated locked q3map2)", () => {
  it("mixed --bsp + staging assets: convert, UV restore (incl. refit), origins, census golden", async () => {
    const dir = tmpDir("embee-import-bsp-");
    try {
      const bsp = copyBsp("mixed", dir);
      const assets = copyAssets(dir);
      const out = join(dir, "mixed.embeemap.json");
      const r = run(["bsp-import", "--bsp", bsp, "--q3map2", BIN!, "--assets", assets, "--out", out, "--json"], {}, 120000);
      const env = envelopeOf(r);
      expect(r.status).toBe(1);
      expect(env.ok).toBe(false);
      expect(errorCodes(env)).toEqual(EXPECTED_ERRORS);
      expect(warningCodes(env)).toEqual(EXPECTED_WARNINGS); // no W110 with a resolver
      const data = env.data!;
      expect(data["kind"]).toBe("bsp-import");

      const converted = data["converted"] as Rec;
      expect(converted["exitCode"]).toBe(0);
      expect(converted["sha256"]).toBe(Q3MAP2_PIN);
      expect(String(converted["path"])).toMatch(/mixed_converted\.map$/);
      expect(existsSync(converted["path"] as string)).toBe(true);

      const census = data["census"] as Rec;
      expect(census["entities"]).toBe(3);
      expect(census["faces"]).toBe(stemInfo("mixed").censusFaces);
      expect(census["facesByType"]).toEqual(stemInfo("mixed").censusFacesByType);
      expect(census["shaderNames"]).toEqual(["textures/embeemap/gray"]);

      const uv = data["uvRestore"] as Rec;
      expect(uv["skipped"]).toBeUndefined();
      expect(Number(uv["restored"])).toBeGreaterThan(0);
      expect(uv["failed"]).toBe(0);
      expect(Number(uv["refitted"])).toBeGreaterThan(0); // entity-origin brush faces
      expect(data["originNotes"]).toEqual([ORIGIN_NOTE]);

      const doc = mapDocOf(readProject(out));
      expectImportedGeometry(doc, stemInfo("mixed"));
      // Authored entity-brush texdef (3 4 10 1 2) recovered via UV refit.
      const ent = entityByClass(doc, "func_static");
      const planes = (ent["brushes"] as Rec[])[0]!["planes"] as Rec[];
      expect(planes).toHaveLength(6);
      for (const p of planes) {
        expect(p["xScale"] as number).toBeCloseTo(1, 5);
        expect(p["yScale"] as number).toBeCloseTo(2, 5);
        expect(p["rotation"] as number).toBeCloseTo(10, 5);
        expect(((Math.round(p["xOff"] as number) % 32) + 32) % 32).toBe(3);
        expect(((Math.round(p["yOff"] as number) % 32) + 32) % 32).toBe(4);
      }

      await expect(sanitizedData(data, dir)).toMatchFileSnapshot(fix("expected/bsp-mixed.json"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180000);

  it("patchonly --bsp + staging assets: patch survives convert+restore at authored coords", () => {
    const dir = tmpDir("embee-import-bsp-");
    try {
      const bsp = copyBsp("patchonly", dir);
      const assets = copyAssets(dir);
      const out = join(dir, "patchonly.embeemap.json");
      const r = run(["bsp-import", "--bsp", bsp, "--q3map2", BIN!, "--assets", assets, "--out", out, "--json"], {}, 120000);
      const env = envelopeOf(r);
      expect(r.status).toBe(1);
      expect(env.data!["originNotes"]).toEqual([ORIGIN_NOTE]);
      const census = env.data!["census"] as Rec;
      expect(census["faces"]).toBe(stemInfo("patchonly").censusFaces);
      expect(census["facesByType"]).toEqual(stemInfo("patchonly").censusFacesByType);
      const uv = env.data!["uvRestore"] as Rec;
      expect(uv["failed"]).toBe(0);
      expect(Number(uv["restored"])).toBeGreaterThan(0);
      expectImportedGeometry(mapDocOf(readProject(out)), stemInfo("patchonly"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180000);

  it("uv-synth --bsp restores rot-30 texdefs with offsets mod IMG", () => {
    const dir = tmpDir("embee-import-uvsynth-");
    try {
      const bsp = join(dir, "uv-synth.bsp");
      copyFileSync(uvSynthFix("uv-synth.bsp"), bsp);
      // Assets: committed gray (32) plus on-the-fly checker (64) / nonsq
      // (48x16) TGAs matching the lab synth ground-truth sizes.
      const assets = join(dir, "assets");
      const texDir = join(assets, "textures", "embeemap");
      mkdirSync(texDir, { recursive: true });
      copyFileSync(fix("staging/textures/embeemap/gray.tga"), join(texDir, "gray.tga"));
      writeFileSync(join(texDir, "checker.tga"), solidTga(64, 64));
      writeFileSync(join(texDir, "nonsq.tga"), solidTga(48, 16));
      const out = join(dir, "uv-synth.embeemap.json");
      const r = run(["bsp-import", "--bsp", bsp, "--q3map2", BIN!, "--assets", assets, "--out", out, "--json"], {}, 120000);
      const env = envelopeOf(r);
      expect([0, 1]).toContain(r.status);
      expect(env.ok).toBe(r.status === 0);
      const uv = env.data!["uvRestore"] as Rec;
      expect(uv["failed"]).toBe(0);
      expect(Number(uv["restored"])).toBeGreaterThan(0);
      expect(warningCodes(env)).not.toContain("W110");

      const doc = mapDocOf(readProject(out));
      const planes = (doc["worldBrushes"] as Rec[]).flatMap((b) => b["planes"] as Rec[]);
      const hit = planes.find((p) => String(p["texture"]).includes("gray") && Math.abs((p["rotation"] as number) - 30) < 1e-3);
      expect(hit, "rot-30 gray plane").toBeTruthy();
      expect(hit!["xScale"] as number).toBeCloseTo(0.5, 5);
      expect(hit!["yScale"] as number).toBeCloseTo(2, 5);
      const mod = (v: number, m: number) => ((Math.round(v) % m) + m) % m;
      expect(mod(hit!["xOff"] as number, 32)).toBe(5);
      expect(mod(hit!["yOff"] as number, 32)).toBe(25); // -7 mod 32
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180000);

  it("no-resolver --bsp keeps convert UVs and flags W110 exactly once", () => {
    const dir = tmpDir("embee-import-nores-");
    try {
      const bsp = copyBsp("mixed", dir);
      const out = join(dir, "mixed.embeemap.json");
      const r = run(["bsp-import", "--bsp", bsp, "--q3map2", BIN!, "--out", out, "--json"], {}, 120000);
      const env = envelopeOf(r);
      expect(r.status).toBe(1);
      expect(errorCodes(env)).toEqual(EXPECTED_ERRORS);
      expect(warningCodes(env).filter((c) => c === "W110")).toHaveLength(1);
      const uv = env.data!["uvRestore"] as Rec;
      expect(uv["skipped"]).toBeUndefined();
      expect(Number(uv["failed"])).toBeGreaterThan(0);
      expect(uv["reasons"]).toEqual({ UNKNOWN_TEXSIZE: uv["failed"] });
      expect(env.data!["originNotes"]).toEqual([ORIGIN_NOTE]);

      const doc = mapDocOf(readProject(out));
      expect((doc["uvRestore"] as Rec)["failed"]).toBe(uv["failed"]);
      expectImportedGeometry(doc, stemInfo("mixed"));
      const worldPlanes = (doc["worldBrushes"] as Rec[]).flatMap((b) => b["planes"] as Rec[]);
      expect(worldPlanes.some((p) => Math.abs((p["xScale"] as number) - 0.5) < 1e-9)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180000);

  it("run --source-bsp seeds a recipe end to end", () => {
    const dir = tmpDir("embee-import-runbsp-");
    try {
      const bsp = copyBsp("mixed", dir);
      const assets = copyAssets(dir);
      const recipe = join(dir, "r.json");
      writeFileSync(recipe, JSON.stringify({
        version: 1, name: "import-edit",
        steps: [
          { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
          { op: "validate", note: "checkpoint" },
        ],
      }));
      const out = join(dir, "edited.embeemap.json");
      const r = run(
        ["run", "--source-bsp", bsp, "--recipe", recipe, "--assets", assets, "--q3map2", BIN!, "--out", out, "--json"],
        {}, 120000,
      );
      const env = envelopeOf(r);
      expect(r.status).toBe(0);
      expect(env.data!["applied"]).toBe(2);
      const imp = env.data!["import"] as Rec;
      expect(imp["originNotes"]).toEqual([ORIGIN_NOTE]);
      expect((imp["uvRestore"] as Rec)["failed"]).toBe(0);
      expect(imp["doc"]).toMatchObject({ mapName: "mixed", worldBrushes: 6, patches: 1 });
      const doc = mapDocOf(readProject(out));
      expect((doc["worldBrushes"] as Rec[]).length).toBe(7);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180000);
});

// ---------------------------------------------------- verify-compile (2x opt-in)

describe.skipIf(!(process.env["EMBEE_VERIFY_COMPILE"] === "1" && binOk))(
  "verify-compile (double opt-in: EMBEE_VERIFY_COMPILE=1 + hash-gated binary)",
  () => {
    it("mixed --map --verify-compile: 3-stage compile, census compare, bsp-scan prefix proof", () => {
      const dir = tmpDir("embee-import-verify-");
      try {
        const src = copyDec("mixed", dir);
        const assets = copyAssets(dir);
        const work = join(dir, "verify");
        const out = join(dir, "mixed.embeemap.json");
        const r = run(
          ["bsp-import", "--map", src, "--assets", assets, "--verify-compile", "--verify-workdir", work,
            "--out", out, "--json"],
          { EMBEE_VERIFY_COMPILE: "1", EMBEE_Q3MAP2: BIN!, TZ: "UTC" },
          240000,
        );
        const env = envelopeOf(r);
        // Validation errors still exit 1, but a successful compile writes.
        expect(r.status).toBe(1);
        expect(errorCodes(env)).toEqual(EXPECTED_ERRORS);
        const compile = env.data!["compile"] as Rec;
        expect(compile["ok"]).toBe(true);
        const stages = compile["stages"] as Rec[];
        expect(stages.map((s) => s["name"])).toEqual(["bsp", "vis", "light"]);
        expect(stages.map((s) => s["exitCode"])).toEqual([0, 0, 0]);
        const compare = compile["compare"] as Rec;
        expect(compare["ok"]).toBe(true);
        expect(compare["patchSurvived"]).toBe(true);
        expect(compare["patches"]).toMatchObject({ expected: 1, survived: true });
        expect(Number((compare["patches"] as Rec)["compiledType2"])).toBeGreaterThanOrEqual(1);
        const bounds = compare["bounds"] as Rec;
        expect(bounds["withinTolerance"]).toBe(true);
        // Raw plane points include the outside of the 16u shell. Compare
        // drawvert bounds with the original BSP, not with those plane points.
        expect(bounds).toMatchObject({ mode: "containment", tolerance: 0.5, maxDelta: 16 });
        const original = run(["bsp-scan", "--bsp", copyBsp("mixed", dir), "--json"]);
        expect(original.status).toBe(0);
        expect(bounds["compiled"]).toEqual(envelopeOf(original).data!["bounds"]);
        expect(compare["doublePrefixShaders"]).toEqual([]);
        const staged = compile["staged"] as Rec;
        expect(Number(staged["shaders"])).toBeGreaterThanOrEqual(1);
        expect(Number(staged["textures"])).toBeGreaterThanOrEqual(1);
        expect(existsSync(out)).toBe(true);

        // Prefix-strip proof through the agent loop: scan the compiled BSP.
        const scan = run(["bsp-scan", "--bsp", String(compile["bspPath"]), "--json"]);
        expect(scan.status).toBe(0);
        const scanData = envelopeOf(scan).data!;
        expect(scanData["shaders"]).toEqual(["textures/embeemap/gray"]);
        expect(Number((scanData["facesByType"] as Rec)["2"])).toBeGreaterThanOrEqual(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 300000);
  },
);

// ------------------------------------------------------------ real corpus

const REAL_DIR = process.env["EMBEE_REAL_CORPUS_DIR"];

function walkBsps(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walkBsps(p));
    else if (name.toLowerCase().endsWith(".bsp")) out.push(p);
  }
  return out;
}

describe.skipIf(!REAL_DIR || !binOk)(
  "real corpus (env-gated EMBEE_REAL_CORPUS_DIR + hash-gated binary)",
  () => {
    it("tallies validation codes structurally (no hardcoded counts)", () => {
      const files = walkBsps(REAL_DIR!).slice(0, 20); // bounded local smoke pass
      expect(files.length).toBeGreaterThan(0);
      const dir = tmpDir("embee-import-real-");
      const tally: Record<string, number> = {};
      let issues = 0;
      let envelopes = 0;
      try {
        files.forEach((file, i) => {
          const sub = join(dir, `m${i}`);
          mkdirSync(sub, { recursive: true });
          const copy = join(sub, `${stemSafe(file)}.bsp`);
          copyFileSync(file, copy);
          const out = join(sub, "proj.embeemap.json");
          const r = run(["bsp-import", "--bsp", copy, "--q3map2", BIN!, "--out", out, "--json"], {}, 180000);
          expect([0, 1, 2], `${file} exit`).toContain(r.status);
          const env = envelopeOf(r);
          expect(env.ok).toBe(r.status === 0);
          if (r.status === 2) return; // IO refusals tally nothing (no envelope data)
          envelopes++;
          for (const issue of [...env.validation.errors, ...env.validation.warnings]) {
            tally[issue.code] = (tally[issue.code] ?? 0) + 1;
            issues++;
          }
        });
        expect(envelopes).toBeGreaterThan(0);
        const tallied = Object.values(tally).reduce((n, c) => n + c, 0);
        expect(tallied).toBe(issues);
        for (const code of Object.keys(tally)) expect(code).toMatch(/^[A-Z]+\d+$/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 900000);
  },
);

function stemSafe(p: string): string {
  const base = p.split(/[\\/]/).pop()!.replace(/\.bsp$/i, "");
  return base.replace(/[^A-Za-z0-9_-]/g, "") || "map";
}
