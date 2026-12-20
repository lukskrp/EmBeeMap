// bsp-import: headless equivalent of the editor's Import .bsp UI
// (src/App.tsx doImportBsp). Synchronous end-to-end (callTool/server.ts
// stay sync): --bsp -> hash-gated q3map2 convert -> parseMap (+ BSP
// surface parse) -> pure UV restore (never blocks) -> origin normalize
// (notes) -> canonicalize (notes) -> project assembly mirroring
// App.tsx:363-375 -> full validation. --map skips convert AND UV.
//
// Standalone semantics (no baseline project to delta against): ALWAYS
// writes and reports validation errors via the envelope (ok:false,
// exit 1) — precedents validateOp / export-map. The exception is
// --verify-compile failure: refusal, no write (ok:false, code
// "VALIDATION"); binary/hash/spawn IO still throws CodedError("IO").
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseBsp, type BspCensus } from "../../../src/lib/bsp";
import { canonicalizeImportedDoc } from "../../../src/lib/mapCanonical";
import { normalizeDecodedOrigins } from "../../../src/lib/importNormalize";
import { createDefaultTeamConfig } from "../../../src/lib/mbtc";
import { parseMap } from "../../../src/lib/mapParser";
import { serializeProject, type ProjectFile } from "../../../src/lib/projectFile";
import { validateProject } from "../../../src/lib/validation";
import { applyUvRestore } from "../../../src/lib/uvRestore";
import { createEmptySiege } from "../../../src/types/siege";
import { tutorialScaleScript } from "../../../src/types/icarus";
import { embeemapPresets, kashyyykPresets } from "../../../src/types/presets";
import type { MapDoc } from "../../../src/types/entities";
import { CodedError, reportFromIssues, type Envelope, type ValidationReport } from "../envelope";
import type { LoadedProject } from "../project";
import { verifyCompile, type CompileVerifyResult } from "./compile-verify";
import { convert, resolveQ3Map2 } from "./q3map2";
import {
  assetIndexSummary,
  buildAssetIndex,
  buildTexSizeMap,
  type ImportAssetIndex,
} from "./uv-resolver";
import type { OutTarget } from "./common";

export interface BspImportArgs {
  bsp?: string;
  map?: string;
  assets?: string[];
  pk3?: string[];
  q3map2?: string;
  verifyCompile?: boolean;
  verifyWorkdir?: string;
}

export interface ImportedProject {
  proj: LoadedProject;
  summary: Record<string, unknown>;
  validation: ValidationReport;
}

interface BuiltImport extends ImportedProject {
  index: ImportAssetIndex;
  doc: MapDoc;
  bin?: string;
  census: BspCensus | null;
  sourcePath: string;
  sourceKind: "bsp" | "map";
}

function usage(message: string): CodedError {
  return new CodedError("USAGE", message);
}

function io(message: string): CodedError {
  return new CodedError("IO", message);
}

/** Runtime-tolerant string-list coercion (MCP callers may pass a comma string). */
function strList(value: unknown, name: string): string[] {
  if (value === undefined || value === null) return [];
  const parts = typeof value === "string" ? value.split(",") : value;
  if (!Array.isArray(parts)) throw usage(`${name} must be a path or list of paths`);
  const out: string[] = [];
  for (const p of parts) {
    if (typeof p !== "string") throw usage(`${name} entries must be path strings`);
    const t = p.trim();
    if (t) out.push(t);
  }
  return out;
}

/** Map name exactly as the UI derives it (App.tsx doImportBsp): sanitized stem, 48 chars. */
function deriveMapName(sourcePath: string, kind: "bsp" | "map"): string {
  const stem = basename(sourcePath).replace(kind === "bsp" ? /\.bsp$/i : /\.map$/i, "");
  return (stem.replace(/[^A-Za-z0-9_-]/g, "") || "mymap").slice(0, 48);
}

function readSourceBytes(path: string): Uint8Array {
  try {
    const st = statSync(path);
    if (!st.isFile()) throw new Error("not a file");
    return new Uint8Array(readFileSync(path));
  } catch {
    throw io(`cannot read source file: ${path}`);
  }
}

function readSourceText(path: string): string {
  try {
    const st = statSync(path);
    if (!st.isFile()) throw new Error("not a file");
    return readFileSync(path, "utf8");
  } catch {
    throw io(`cannot read map file: ${path}`);
  }
}

function docSummary(doc: MapDoc): Record<string, unknown> {
  const worldPatches = (doc.worldPatches ?? []).length;
  let entityPatches = 0;
  let entityBrushes = 0;
  for (const e of doc.entities) {
    entityPatches += (e.patches ?? []).length;
    entityBrushes += (e.brushes ?? []).length;
  }
  return {
    mapName: doc.mapName,
    worldBrushes: doc.worldBrushes.length,
    brushes: doc.worldBrushes.length,
    entities: doc.entities.length,
    worldPatches,
    patches: worldPatches + entityPatches,
    entityBrushes,
    worldspawnKeys: Object.keys(doc.worldspawn).length,
  };
}

/**
 * Full import chain (no write, no verify-compile): convert (bsp only) ->
 * parseMap -> pure UV restore with the --assets/--pk3 resolver (bsp only;
 * failures are notes) -> origin normalize -> canonicalize -> project
 * assembly -> validation. Throws CodedError USAGE/IO only; UV/origin/
 * canonical failures degrade to notes, never throw (UI never-block rule).
 */
function buildInternal(a: BspImportArgs): BuiltImport {
  if (!a || typeof a !== "object") throw usage("bsp-import needs --bsp <file> or --map <file>");
  const hasBsp = typeof a.bsp === "string" && a.bsp.length > 0;
  const hasMap = typeof a.map === "string" && a.map.length > 0;
  if ((a.bsp !== undefined && !hasBsp) || (a.map !== undefined && !hasMap)) {
    throw usage("bsp-import needs exactly one of --bsp <file> | --map <file>");
  }
  if (hasBsp === hasMap) throw usage("bsp-import needs exactly one of --bsp <file> | --map <file>");
  if (a.q3map2 !== undefined && (typeof a.q3map2 !== "string" || !a.q3map2)) {
    throw usage("--q3map2 needs a binary path");
  }
  if (a.verifyWorkdir !== undefined && (typeof a.verifyWorkdir !== "string" || !a.verifyWorkdir)) {
    throw usage("--verify-workdir needs a directory path");
  }
  const assets = strList(a.assets as unknown, "--assets");
  const pk3 = strList(a.pk3 as unknown, "--pk3");

  const kind: "bsp" | "map" = hasBsp ? "bsp" : "map";
  const sourcePath = (hasBsp ? a.bsp : a.map) as string;
  const name = deriveMapName(sourcePath, kind);

  let converted: Record<string, unknown> | null = null;
  let census: BspCensus | null = null;
  let bin: string | undefined;
  let mapText: string;
  let bspBytes: Uint8Array | null = null;

  if (kind === "bsp") {
    bspBytes = readSourceBytes(sourcePath);
    bin = resolveQ3Map2(a.q3map2);
    const conv = convert(bin, sourcePath); // hash-gated inside convert; IO on any failure
    converted = {
      bin: conv.bin,
      argv: conv.argv,
      args: conv.args,
      exitCode: conv.exitCode,
      sha256: conv.sha256,
      path: conv.mapPath,
      mapPath: conv.mapPath,
      logTail: conv.logTail,
      warnings: conv.warnings,
    };
    mapText = readSourceText(conv.mapPath);
  } else {
    mapText = readSourceText(sourcePath);
  }

  let doc: MapDoc;
  let parseWarnings: ReturnType<typeof parseMap>["warnings"];
  try {
    const parsed = parseMap(mapText, name);
    doc = parsed.doc;
    parseWarnings = parsed.warnings;
  } catch (e) {
    throw io(`cannot parse map ${sourcePath}: ${e instanceof Error ? e.message : String(e)}`);
  }

  // Pure asset index (built for both legs so `assets` notes are honest;
  // only the bsp leg consumes it for UV sizes).
  const index = buildAssetIndex(assets, pk3);

  // ---- UV restore (bsp only; --map records skipped, no fake zero report) ----
  let uvRestore: Record<string, unknown>;
  let uvNotes: string[] = [];
  if (kind === "map") {
    uvRestore = { skipped: "no-bsp-surfaces" };
  } else {
    try {
      const parsedBsp = parseBsp(bspBytes as Uint8Array, { includeSurfaces: true });
      if (!parsedBsp.ok) {
        census = null;
        uvNotes = [`UV restore skipped (${parsedBsp.error.code}: ${parsedBsp.error.message})`];
        uvRestore = { skipped: "bsp-unparseable", notes: uvNotes, error: { code: parsedBsp.error.code, message: parsedBsp.error.message } };
      } else {
        census = parsedBsp.census;
        if (parsedBsp.surfaces.length === 0) {
          uvRestore = { skipped: "no-bsp-surfaces", notes: [] };
        } else {
          const keys = new Set<string>();
          for (const s of parsedBsp.surfaces) if (s.shaderName) keys.add(s.shaderName);
          const texSizeMap = buildTexSizeMap(index, keys);
          const r = applyUvRestore(doc, parsedBsp.surfaces, texSizeMap);
          uvNotes = r.notes;
          uvRestore = { ...r.report, notes: r.notes };
        }
      }
    } catch (e) {
      uvNotes = [`UV restore skipped (${String(e)})`];
      uvRestore = { skipped: "error", notes: uvNotes };
    }
  }

  // ---- origin normalization (notes only, never blocks) ----
  let originNotes: string[] = [];
  try {
    originNotes = normalizeDecodedOrigins(doc);
  } catch (e) {
    originNotes = [`origin normalization skipped (${String(e)})`];
  }

  // ---- canonical import order (notes only, never blocks) ----
  let canonicalNotes: string[] = [];
  try {
    canonicalNotes = canonicalizeImportedDoc(doc);
  } catch (e) {
    canonicalNotes = [`canonicalization skipped (${String(e)})`];
  }

  // ---- project assembly: mirror App.tsx:363-375 field-for-field ----
  const siege0 = createEmptySiege(name, "Team1", "Team2");
  const t1 = siege0.blocks[siege0.teams.team1].UseTeam;
  const t2 = siege0.blocks[siege0.teams.team2].UseTeam;
  const file: ProjectFile = {
    app: "EmBeeMap",
    version: 1,
    savedAt: new Date().toISOString(),
    mapDoc: { ...doc, mapName: name },
    siege: siege0,
    teamConfigs: {
      [t1]: createDefaultTeamConfig(t1, "Team 1", 1),
      [t2]: createDefaultTeamConfig(t2, "Team 2", 2),
    },
    icarusScripts: [tutorialScaleScript()],
    presets: [...kashyyykPresets(), ...embeemapPresets()],
  };
  const derivedSource = join(dirname(sourcePath) || ".", `${name}.embeemap.json`);
  const proj: LoadedProject = { file, source: derivedSource };

  const validation = reportFromIssues(
    validateProject(file.mapDoc, file.siege, file.icarusScripts ?? [], file.presets ?? [], file.generatedSkies ?? [])
  );

  const summary: Record<string, unknown> = {
    kind: "bsp-import",
    source: sourcePath,
    converted,
    census,
    parseWarnings,
    doc: docSummary(file.mapDoc),
    uvRestore,
    uvNotes,
    originNotes,
    canonicalNotes,
    assets: assetIndexSummary(index),
    validationCounts: {
      errors: validation.errors.length,
      warnings: validation.warnings.length,
      errorCount: validation.errors.length,
      warningCount: validation.warnings.length,
    },
    out: derivedSource,
    compile: null,
  };

  return { proj, summary, validation, index, doc: file.mapDoc, bin, census, sourcePath, sourceKind: kind };
}

/** Full import chain without writing. Throws CodedError USAGE/IO only. */
export function buildImportedProject(a: BspImportArgs): ImportedProject {
  const built = buildInternal(a);
  return { proj: built.proj, summary: built.summary, validation: built.validation };
}

function writeProject(proj: LoadedProject, path: string): void {
  try {
    writeFileSync(path, serializeProject(proj.file), "utf8");
  } catch {
    throw io(`cannot write ${path}`);
  }
}

/**
 * Standalone bsp-import: build + optional verify-compile + write.
 * Always writes (no baseline for a validate-delta gate) and reports
 * validation errors via the envelope (ok = errors.length === 0).
 * --verify-compile failure refuses the write (ok:false, code
 * "VALIDATION"); domain outcomes return Envelopes, only USAGE/IO throw.
 * --stdout puts the serialized project in data.text; --in-place writes
 * the derived <mapName>.embeemap.json next to the source; --out (file
 * target) writes the given path.
 */
export function bspImportOp(a: BspImportArgs, target: OutTarget): Envelope<Record<string, unknown>> {
  if (!target || (target.kind !== "file" && target.kind !== "stdout" && target.kind !== "in-place")) {
    throw usage("bsp-import needs a write target (--out <file> | --stdout | --in-place)");
  }
  if (target.kind === "file" && (typeof target.path !== "string" || !target.path)) {
    throw usage("bsp-import --out needs a file path");
  }
  const built = buildInternal(a);
  const { proj, validation } = built;
  const summary: Record<string, unknown> = { ...built.summary };

  // Optional locked compile verification (IO throws propagate as exit 2).
  if (a.verifyCompile === true) {
    const compile: CompileVerifyResult = verifyCompile({
      doc: proj.file.mapDoc,
      index: built.index,
      bin: built.bin,
      q3map2: a.q3map2,
      verifyWorkdir: a.verifyWorkdir,
      expectedCensus: built.census,
    });
    summary["compile"] = compile;
    if (!compile.ok) {
      summary["out"] = null;
      summary["path"] = null;
      summary["intendedOut"] = target.kind === "file" ? target.path : target.kind === "in-place" ? proj.source : null;
      return {
        ok: false,
        data: summary,
        error: `verify-compile failed, refusing to write: ${compile.errors.join("; ")}`,
        code: "VALIDATION",
        validation,
      };
    }
  }

  const ok = validation.errors.length === 0;
  if (target.kind === "stdout") {
    summary["out"] = null;
    summary["path"] = null;
    summary["text"] = serializeProject(proj.file);
    return { ok, data: summary, error: null, code: null, validation };
  }

  const outPath = target.kind === "in-place" ? proj.source : target.path;
  writeProject(proj, outPath);
  summary["out"] = outPath;
  summary["path"] = outPath;
  return { ok, data: summary, error: null, code: null, validation };
}
