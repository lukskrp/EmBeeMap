// --verify-compile: staged locked 3-stage q3map2 compile + census compare
// (specs/agentic-import-spec.md §3). Stages the compiler-adapted map text
// plus VERBATIM shader/texture bytes from the pure resolver index into
// <work>/EmBeeMap/{shaders,textures}, runs bsp -> vis -> light with
// -fs_basepath <work> -fs_game EmBeeMap -threads 1 (cwd = work), then
// parses the result BSP and compares census (patch faces survived, bounds
// within 0.5u, no textures/textures/ double-prefix shaders).
//
// Stage/compare failures return a structured ok:false result (the caller
// turns that into an ok:false / VALIDATION refusal, no write). Binary,
// hash, spawn, timeout and staging IO failures throw CodedError("IO").
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { BSP_SHADER_SIZE, LUMP_SHADERS, parseBsp, type BspCensus } from "../../../src/lib/bsp";
import { serializeMapForCompiler } from "../../../src/lib/mapParser";
import type { MapDoc } from "../../../src/types/entities";
import { CodedError } from "../envelope";
import { gameplayMaterials, gameplayShaders } from "./gameplay";
import { resolveQ3Map2, runStage, verifyQ3Map2Hash, warnLines } from "./q3map2";
import {
  referencedTextures,
  stagedTextureDest,
  stagedTextureFiles,
  type ImportAssetIndex,
} from "./uv-resolver";

export { warnLines };

export interface CompileStageResult {
  name: "bsp" | "vis" | "light";
  argv: string[];
  args: string[];
  cwd: string;
  exitCode: number | null;
  warnings: string[];
  logTail: string;
}

export interface CompileCompare {
  ok: boolean;
  errors: string[];
  /** Patch faces: doc patchDef2 count vs compiled type-2 face count. */
  patches: { expected: number; compiledType2: number; survived: boolean };
  patchSurvived: boolean;
  /**
   * Bounds check. With a source census (--bsp leg) compiled bounds must
   * match the source BSP's census bounds within tolerance — the lab
   * compare.mjs semantics (original vs recompiled drawvert bounds).
   * Without one (--map leg) compiled bounds must be contained in the
   * doc's geometry bounds (raw plane points always overstate compiled
   * drawvert bounds: q3map2 drops hidden/exterior structural faces).
   */
  bounds: {
    mode: "census" | "containment";
    expected: BspCensus["bounds"];
    compiled: BspCensus["bounds"];
    maxDelta: number | null;
    withinTolerance: boolean;
    tolerance: number;
  };
  /** Compiled shader names carrying the textures/textures/ double prefix. */
  doublePrefixShaders: string[];
  brushContents: { shader: string; expected: number; compiled: number; flags: number[] }[];
  census: BspCensus | null;
  triangles: number | null;
}

export interface CompileVerifyResult {
  ok: boolean;
  errors: string[];
  bin: string;
  /** Scratch base dir: cwd for every stage, fs_basepath root. Contains maps/ + EmBeeMap/. */
  workdir: string;
  baseDir: string;
  mapPath: string;
  bspPath: string;
  stages: CompileStageResult[];
  compare: CompileCompare | null;
  staged: {
    shaders: number;
    textures: number;
    shaderFiles: string[];
    textureFiles: string[];
  };
  logTail: string;
}

export interface VerifyCompileArgs {
  doc: MapDoc;
  index: ImportAssetIndex;
  /** Explicit binary path (aliases the --q3map2 flag). */
  q3map2?: string;
  /** Pre-resolved binary (already chosen by the caller); still hash-gated here. */
  bin?: string;
  /** Scratch base dir; defaults to an ephemeral mkdtemp under os.tmpdir(). */
  verifyWorkdir?: string;
  workdir?: string;
  /** Source BSP census (--bsp leg): bounds compared against recompiled bounds. */
  expectedCensus?: BspCensus | null;
  /** Explicit expected bounds (wins over expectedCensus). */
  expectedBounds?: BspCensus["bounds"];
}

const BOUNDS_TOLERANCE = 0.5;

function ioError(message: string): CodedError {
  return new CodedError("IO", message);
}

function isUnderDir(child: string, parent: string): boolean {
  const a = resolve(child);
  const b = resolve(parent);
  return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
}

function sanitizeMapStem(name: string): string {
  return (name.replace(/[^A-Za-z0-9_-]/g, "") || "mymap").slice(0, 48);
}

function countDocPatches(doc: MapDoc): number {
  let n = (doc.worldPatches ?? []).length;
  for (const e of doc.entities) n += (e.patches ?? []).length;
  return n;
}

// RBSP dbrush_t is three int32s; its shader (not a draw surface's shader)
// controls volume collision. parseBsp already bounds-checks the lump directory.
function checkContents(doc: MapDoc, bytes: Uint8Array, census: BspCensus, errors: string[]): CompileCompare["brushContents"] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const int = (offset: number) => view.getInt32(offset, true);
  const shaders = int(8 + LUMP_SHADERS * 8);
  const LUMP_BRUSHES = 8;
  const start = int(8 + LUMP_BRUSHES * 8), length = int(12 + LUMP_BRUSHES * 8);
  const brushes = [...doc.worldBrushes, ...doc.entities.flatMap(e => e.brushes ?? [])];
  const report: CompileCompare["brushContents"] = [];
  for (const { name, contents } of gameplayMaterials) {
    const expected = brushes.filter(b => b.planes.length && b.planes.every(p =>
      p.texture.toLowerCase().replace(/^textures\//, "") === name.slice("textures/".length))).length;
    if (!expected) continue;
    const flags = new Set<number>();
    let compiled = 0;
    for (let i = start; i + 12 <= start + length; i += 12) {
      const idx = int(i + 8);
      if (census.shaderNames[idx]?.toLowerCase() !== name) continue;
      const mask = view.getUint32(shaders + idx * BSP_SHADER_SIZE + 68, true);
      flags.add(mask);
      if ((mask & contents) && !(mask & 0x8001)) compiled++; // neither OPAQUE nor SOLID
      else errors.push(`${name} brush has invalid JA contents 0x${mask.toString(16)}`);
    }
    if (compiled < expected) errors.push(`${name}: expected ${expected} non-solid volume brushes, compiled ${compiled}`);
    report.push({ shader: name, expected, compiled, flags: [...flags] });
  }
  return report;
}

/** Expected bounds from doc geometry points (brush plane points + patch verts). */
function docBounds(doc: MapDoc): BspCensus["bounds"] {
  let found = false;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const visit = (x: number, y: number, z: number) => {
    found = true;
    const v = [x, y, z] as [number, number, number];
    for (let i = 0; i < 3; i++) {
      if (v[i] < min[i]) min[i] = v[i];
      if (v[i] > max[i]) max[i] = v[i];
    }
  };
  const visitPatch = (verts: { xyz: [number, number, number] }[]) => {
    for (const v of verts) visit(v.xyz[0], v.xyz[1], v.xyz[2]);
  };
  for (const b of doc.worldBrushes) for (const p of b.planes) { visit(...p.p1); visit(...p.p2); visit(...p.p3); }
  for (const p of doc.worldPatches ?? []) visitPatch(p.verts);
  for (const e of doc.entities) {
    for (const b of e.brushes ?? []) for (const p of b.planes) { visit(...p.p1); visit(...p.p2); visit(...p.p3); }
    for (const p of e.patches ?? []) visitPatch(p.verts);
  }
  return found ? { min, max } : null;
}

function boundsDelta(expected: BspCensus["bounds"], compiled: BspCensus["bounds"]): number | null {
  if (!expected || !compiled) return null;
  let d = 0;
  for (let i = 0; i < 3; i++) {
    d = Math.max(d, Math.abs(expected.min[i] - compiled.min[i]), Math.abs(expected.max[i] - compiled.max[i]));
  }
  return d;
}

function writeStaged(dest: string, bytes: Uint8Array, what: string): void {
  try {
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes);
  } catch {
    throw ioError(`cannot stage ${what}: ${dest}`);
  }
}

/**
 * Run the locked 3-stage compile over a staged copy of the doc and
 * census-compare the result. Returns ok:false (with per-stage detail)
 * for stage/compare failures; throws CodedError("IO") for binary/hash/
 * spawn/staging failures. Artifacts stay in the workdir (ephemeral tmp
 * or the caller's --verify-workdir; never under the repo).
 */
export function verifyCompile(a: VerifyCompileArgs): CompileVerifyResult {
  if (!a || typeof a !== "object" || !a.doc || !a.index) {
    throw new CodedError("USAGE", "verifyCompile needs {doc, index}");
  }
  const bin = a.bin !== undefined ? (() => { verifyQ3Map2Hash(a.bin); return resolve(a.bin); })() : resolveQ3Map2(a.q3map2);
  const userWorkdir = a.verifyWorkdir ?? a.workdir;
  let work: string;
  if (userWorkdir !== undefined) {
    if (typeof userWorkdir !== "string" || !userWorkdir) throw ioError("--verify-workdir needs a directory path");
    work = resolve(userWorkdir);
    // Never stage artifacts under the repo. cwd is the repo root in the
    // intended invocation (the default q3map2 path also assumes it);
    // only enforce when cwd actually looks like the repo, so a caller
    // whose cwd is their own scratch dir is not falsely rejected.
    const cwd = process.cwd();
    const cwdLooksLikeRepo = existsSync(join(cwd, "src-tauri")) && existsSync(join(cwd, "mcp"));
    if (cwdLooksLikeRepo && isUnderDir(work, cwd)) {
      throw ioError(`--verify-workdir must not be under the repo: ${work}`);
    }
  } else {
    try {
      work = mkdtempSync(join(tmpdir(), "embeemap-verify-"));
    } catch {
      throw ioError(`cannot create ephemeral verify workdir under ${tmpdir()}`);
    }
  }
  const name = sanitizeMapStem(a.doc.mapName);
  const mapRel = `maps/${name}.map`;
  const bspRel = `maps/${name}.bsp`;
  const mapPath = join(work, "maps", `${name}.map`);
  const bspPath = join(work, "maps", `${name}.bsp`);

  // --- stage: compiler map text + verbatim shader/texture bytes ---
  try {
    mkdirSync(join(work, "maps"), { recursive: true });
    mkdirSync(join(work, "EmBeeMap", "shaders"), { recursive: true });
    mkdirSync(join(work, "EmBeeMap", "textures"), { recursive: true });
  } catch {
    throw ioError(`cannot create verify workdir: ${work}`);
  }
  writeStaged(mapPath, new TextEncoder().encode(serializeMapForCompiler(a.doc)), "compiler map");

  const shaderFilesStaged: string[] = [];
  const seenShaderDest = new Set<string>();
  for (const file of a.index.shaderFiles) {
    const base = basename(file.path.replace(/\\/g, "/"));
    if (!base) continue;
    const key = base.toLowerCase();
    if (seenShaderDest.has(key)) continue; // first verbatim file per name wins
    seenShaderDest.add(key);
    const dest = join(work, "EmBeeMap", "shaders", base);
    writeStaged(dest, file.bytes, "shader file");
    shaderFilesStaged.push(dest);
  }
  for (const file of gameplayShaders(a.doc, a.index.shaders)) {
    const dest = join(work, "EmBeeMap", file.path);
    if (seenShaderDest.has(basename(dest).toLowerCase())) throw ioError(`shader staging conflict: ${dest}`);
    writeStaged(dest, file.data, "gameplay shader");
    shaderFilesStaged.push(dest);
  }

  const textureFilesStaged: string[] = [];
  for (const f of stagedTextureFiles(a.index, referencedTextures(a.doc))) {
    const dest = join(work, "EmBeeMap", ...stagedTextureDest(f.path).split("/"));
    writeStaged(dest, f.bytes, "texture file");
    textureFilesStaged.push(dest);
  }

  const staged = {
    shaders: shaderFilesStaged.length,
    textures: textureFilesStaged.length,
    shaderFiles: shaderFilesStaged,
    textureFiles: textureFilesStaged,
  };

  // --- locked 3-stage chain (cwd = work, abort on first failure) ---
  const baseArgs = ["-game", "ja", "-fs_basepath", work, "-fs_game", "EmBeeMap", "-threads", "1"];
  const stageDefs: { name: CompileStageResult["name"]; args: string[] }[] = [
    { name: "bsp", args: [...baseArgs, "-bsp", "-meta", mapRel] },
    { name: "vis", args: [...baseArgs, "-vis", bspRel] },
    { name: "light", args: [...baseArgs, "-light", "-fast", bspRel] },
  ];
  const stages: CompileStageResult[] = [];
  const errors: string[] = [];
  for (const def of stageDefs) {
    const r = runStage(bin, def.args, { cwd: work }); // IO throws propagate (exit 2)
    stages.push({
      name: def.name,
      argv: r.argv,
      args: r.args,
      cwd: r.cwd,
      exitCode: r.exitCode,
      warnings: r.warnings,
      logTail: r.logTail,
    });
    if (r.exitCode !== 0) {
      errors.push(`stage ${def.name} exited ${r.exitCode ?? r.signal ?? "unknown"}`);
      break;
    }
    if (def.name === "bsp" && (/^\s*\**\s*LEAKED\s*\**\s*$/im.test(`${r.stdout}\n${r.stderr}`) ||
      existsSync(join(work, "maps", `${name}.lin`)))) {
      errors.push("BSP stage reported a map leak");
      break;
    }
  }
  const lastTail = stages.length ? stages[stages.length - 1].logTail : "";

  if (errors.length > 0) {
    return { ok: false, errors, bin, workdir: work, baseDir: work, mapPath, bspPath, stages, compare: null, staged, logTail: lastTail };
  }

  if (!existsSync(bspPath) || !statSync(bspPath).isFile()) {
    errors.push(`compile produced no BSP at ${bspPath}`);
    return { ok: false, errors, bin, workdir: work, baseDir: work, mapPath, bspPath, stages, compare: null, staged, logTail: lastTail };
  }

  // --- parse result + census compare ---
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(bspPath));
  } catch {
    throw ioError(`cannot read compiled BSP: ${bspPath}`);
  }
  const parsed = parseBsp(bytes);
  if (!parsed.ok) {
    errors.push(`compiled BSP unreadable (${parsed.error.code}: ${parsed.error.message})`);
    const compare: CompileCompare = {
      ok: false,
      errors: [...errors],
      patches: { expected: countDocPatches(a.doc), compiledType2: 0, survived: countDocPatches(a.doc) === 0 },
      patchSurvived: countDocPatches(a.doc) === 0,
      bounds: { mode: a.expectedBounds ?? a.expectedCensus?.bounds ? "census" : "containment", expected: a.expectedBounds ?? a.expectedCensus?.bounds ?? docBounds(a.doc), compiled: null, maxDelta: null, withinTolerance: false, tolerance: BOUNDS_TOLERANCE },
      doublePrefixShaders: [],
      brushContents: [],
      census: null,
      triangles: null,
    };
    return { ok: false, errors, bin, workdir: work, baseDir: work, mapPath, bspPath, stages, compare, staged, logTail: lastTail };
  }

  const census = parsed.census;
  const brushContents = checkContents(a.doc, bytes, census, errors);
  const expectedPatches = countDocPatches(a.doc);
  const compiledType2 = census.facesByType[2] ?? 0;
  const patchSurvived = expectedPatches === 0 ? true : compiledType2 >= expectedPatches;
  if (!patchSurvived) {
    errors.push(`patch surfaces did not survive compile: ${expectedPatches} patchDef2 in doc, ${compiledType2} type-2 (patch) faces in BSP`);
  }
  const sourceBounds = a.expectedBounds ?? a.expectedCensus?.bounds ?? null;
  const boundsMode: "census" | "containment" = sourceBounds ? "census" : "containment";
  const expectedBounds = sourceBounds ?? docBounds(a.doc);
  const maxDelta = boundsDelta(expectedBounds, census.bounds);
  let withinTolerance: boolean;
  if (boundsMode === "census") {
    withinTolerance = expectedBounds === null
      ? census.bounds === null
      : maxDelta !== null && maxDelta <= BOUNDS_TOLERANCE;
    if (!withinTolerance) {
      errors.push(
        `compiled bounds differ from source census bounds by ${maxDelta === null ? "unknown (missing bounds)" : `${maxDelta.toFixed(3)}u`} (tolerance ${BOUNDS_TOLERANCE}u)`
      );
    }
  } else {
    // No source census (--map leg): compiled drawvert bounds must sit
    // inside the doc geometry bounds (tolerance-expanded). Raw doc
    // plane-point bounds overstate compiled bounds (hidden/exterior
    // faces dropped), so exact-delta is only reported, not enforced.
    withinTolerance = expectedBounds === null
      ? census.bounds === null
      : census.bounds !== null
        && census.bounds.min.every((v, i) => v >= expectedBounds.min[i] - BOUNDS_TOLERANCE)
        && census.bounds.max.every((v, i) => v <= expectedBounds.max[i] + BOUNDS_TOLERANCE);
    if (!withinTolerance) {
      errors.push(`compiled bounds escape doc bounds by more than ${BOUNDS_TOLERANCE}u (expected ${JSON.stringify(expectedBounds)}, compiled ${JSON.stringify(census.bounds)})`);
    }
  }
  const doublePrefixShaders = census.shaderNames.filter((s) => s.toLowerCase().startsWith("textures/textures/"));
  if (doublePrefixShaders.length > 0) {
    errors.push(`compiled BSP has double-prefix shaders: ${doublePrefixShaders.join(", ")}`);
  }
  const compare: CompileCompare = {
    ok: errors.length === 0,
    errors: [...errors],
    patches: { expected: expectedPatches, compiledType2, survived: patchSurvived },
    patchSurvived,
    bounds: { mode: boundsMode, expected: expectedBounds, compiled: census.bounds, maxDelta, withinTolerance, tolerance: BOUNDS_TOLERANCE },
    doublePrefixShaders,
    brushContents,
    census,
    triangles: parsed.mesh.triangles,
  };
  return { ok: errors.length === 0, errors, bin, workdir: work, baseDir: work, mapPath, bspPath, stages, compare, staged, logTail: lastTail };
}

/** Aliases for callers that name the operation differently. */
export const runCompileVerify = verifyCompile;
export const compileVerify = verifyCompile;
