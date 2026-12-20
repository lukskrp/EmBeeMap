import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applyStockRoster, createDefaultTeamConfig } from "../../../src/lib/mbtc";
import { serializeProject, type ProjectFile } from "../../../src/lib/projectFile";
import type { MapDoc } from "../../../src/types/entities";
import { createEmptySiege } from "../../../src/types/siege";
import { CodedError, ok, type Envelope } from "../envelope";
import type { LoadedProject } from "../project";
import { architecture } from "./architecture";
import { applyWrite, commitChange, normalizeEditorArrays, validateNow, type OutTarget } from "./common";
import { verifyCompile } from "./compile-verify";
import { facility } from "./facility";
import { gameplay } from "./gameplay";
import { layoutOptions, usage } from "./layout-options";
import { scanLayout } from "./layout-scan";
import { buildAssetIndex, textureRefs } from "./uv-resolver";

type Result = Envelope<Record<string, unknown>>;
interface GenerateArgs {
  layout?: unknown;
  out?: string;
  stdout?: boolean;
  dryRun?: boolean;
  verifyCompile?: boolean;
  q3map2?: string;
  verifyWorkdir?: string;
}

function project(doc: MapDoc): ProjectFile {
  const siege = createEmptySiege(doc.mapName);
  const teamConfigs: ProjectFile["teamConfigs"] = {};
  for (const side of [1, 2] as const) {
    const block = siege.blocks[`Team${side}`];
    block.UseTeam = `${doc.mapName}_${side}`;
    block.attackers = side === 1 ? 1 : 0;
    block.Timed = side === 1 ? 600 : null;
    block.wonround = "Sector secured";
    block.lostround = "Sector lost";
    block.briefing = `${side === 1 ? "Hack" : "Protect"} the upper east control terminal`;
    block.Objectives.push({ index: 1, goalname: block.briefing, final: side === 1 ? 1 : 0 });
    teamConfigs[block.UseTeam] = applyStockRoster(createDefaultTeamConfig(block.UseTeam, `Team ${side}`, side), side);
  }
  return { app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
    mapDoc: doc, siege, teamConfigs, icarusScripts: [] };
}

function verify(doc: MapDoc, a: GenerateArgs) {
  // Source tests, bundled mcp/dist and single-file CLI tests respectively.
  const roots = ["../../../src/assets", "../../src/assets"].map(p => fileURLToPath(new URL(p, import.meta.url)));
  const assets = [...roots, resolve("src/assets")].find(p => existsSync(resolve(p, "textures/kenney")));
  const index = buildAssetIndex(assets ? [assets] : []);
  // Match the PK3 starter-texture alias; supply a preview for the shader-only
  // water material (the actual game shader uses $whiteimage).
  for (const [source, target] of [["metal", "embeemap_starter/metal"], ["water", "embeemap_gameplay/water"]]) {
    const refs = textureRefs(index, `textures/starter/${source}`).filter(r => r.path.endsWith(".jpg"));
    if (refs.length) index.textures.set(`textures/${target}`, refs.map(r => ({ ...r, path: `textures/${target}.jpg` })));
  }
  const result = verifyCompile({ doc, index,
    q3map2: a.q3map2, verifyWorkdir: a.verifyWorkdir });
  if (result.ok) {
    // parseBsp already checked the RBSP directory. VIS removes the portal file.
    let bytes: Buffer;
    try { bytes = readFileSync(result.bspPath); }
    catch { throw new CodedError("IO", `cannot read VIS data: ${result.bspPath}`); }
    const entry = 8 + 16 * 8;
    const offset = bytes.readUInt32LE(entry), length = bytes.readUInt32LE(entry + 4);
    const clusters = length >= 8 ? bytes.readUInt32LE(offset) : 0;
    const stride = length >= 8 ? bytes.readUInt32LE(offset + 4) : 0;
    if (!clusters || stride * 8 < clusters || 8 + clusters * stride !== length) {
      result.errors.push("missing or inconsistent RBSP visibility data");
      result.ok = false;
    }
    return { ...result, visibility: { clusters, stride, length } };
  }
  return result;
}

export function generateMapOp(a: GenerateArgs): Result {
  if ([a.out !== undefined, !!a.stdout, !!a.dryRun].filter(Boolean).length !== 1)
    usage("generate-map requires exactly one of --out, --stdout or --dry-run");
  if (a.out !== undefined && !a.out.trim()) usage("--out needs a file path");
  if (a.dryRun && a.verifyCompile) usage("--verify-compile cannot be used with --dry-run");
  if (!a.verifyCompile && (a.q3map2 !== undefined || a.verifyWorkdir !== undefined))
    usage("compiler options require --verify-compile");
  const options = layoutOptions(a.layout);
  const { doc, counts, graph, reservations } = facility(options);
  const file = project(doc);
  const validation = validateNow(file);
  const scan = scanLayout(doc, graph);
  if (reservations) scan.errors.push(...reservations.errors);
  const data = { kind: "generate-map", mapName: doc.mapName, options, graph, reservations, diagnostics: scan,
    counts: { ...counts, brushes: doc.worldBrushes.length, entities: doc.entities.length } };
  if (scan.errors.length || validation.errors.length)
    return { ok: false, code: "VALIDATION", error: [...scan.errors, ...validation.errors.map(e => e.message)].join("; "), data, validation };
  if (a.dryRun) return ok({ ...data, dryRun: true }, validation);
  const compile = a.verifyCompile ? verify(doc, a) : null;
  if (compile && !compile.ok) return { ok: false, code: "VALIDATION", error: compile.errors.join("; "),
    data: { ...data, compile }, validation };
  return commitChange({ file, source: "" }, [], a.stdout ? { kind: "stdout" } : { kind: "file", path: a.out! },
    { ...data, compile }, serializeProject);
}

export function placeArchitecture(doc: MapDoc, part: unknown): Record<string, unknown> {
  const kind = (part as { kind?: string } | null)?.kind;
  if (!kind) usage("part requires kind");
  const { brushes, entities } = ["water", "death", "shaft", "door", "elevator"].includes(kind)
    ? gameplay(part) : { brushes: architecture(part), entities: [] };
  for (const e of entities) {
    if (doc.entities.some(other => other.id === e.id ||
      (e.fields.targetname && e.fields.targetname === other.fields.targetname)))
      throw new CodedError("VALIDATION", `entity or targetname collision for ${e.id}; choose another kit id`);
  }
  doc.worldBrushes.push(...brushes);
  doc.entities.push(...entities);
  return { kind: "architecture-place", part: kind, brushes: brushes.length, entities: entities.map(e => e.id) };
}

export function architecturePlaceOp(proj: LoadedProject, part: unknown, target: OutTarget): Result {
  return applyWrite(proj, target, ({ file }) => {
    const summary = placeArchitecture(file.mapDoc, part);
    normalizeEditorArrays(file);
    return summary;
  });
}

export function layoutScanOp(proj: LoadedProject): Result {
  const doc = proj.file.mapDoc;
  const scan = scanLayout(doc, doc.layoutGraph);
  const validation = validateNow(proj.file);
  const data = { kind: "layout-scan", ...scan };
  return scan.errors.length ? { ok: false, code: "VALIDATION", error: scan.errors.join("; "), data, validation }
    : ok(data, validation);
}
