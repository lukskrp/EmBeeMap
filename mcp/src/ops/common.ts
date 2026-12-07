// Shared plumbing for mutating ops: parsing, target resolution, editor-array
// parity (brushTint/brushSrc stay index-aligned with worldBrushes, mirroring
// the store), and the validate-delta gate (write only when the op introduces
// no NEW validation errors, so agents can iterate on already-imperfect maps).
import { writeFileSync } from "node:fs";
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import { brushContactBox, type ContactBox } from "../../../src/lib/contact";
import { normalizeHex, DEFAULT_WORLD_TINT } from "../../../src/lib/viewTint";
import { serializeProject, type ProjectFile } from "../../../src/lib/projectFile";
import { validateProject } from "../../../src/lib/validation";
import type { Brush, EntityInstance } from "../../../src/types/entities";
import { CodedError, type Envelope, type IssueRef, type ValidationReport } from "../envelope";
import type { LoadedProject } from "../project";

export type OutTarget = { kind: "file"; path: string } | { kind: "stdout" } | { kind: "in-place" };

export interface WriteTarget {
  out?: string;
  inPlace?: boolean;
  stdout?: boolean | string;
}

/** Apply a mutation with the validate-delta gate, shared by CLI + MCP server. */
export function applyWrite(
  proj: LoadedProject,
  target: OutTarget,
  mutate: (loaded: LoadedProject) => Record<string, unknown>
): Envelope<Record<string, unknown>> {
  normalizeEditorArrays(proj.file);
  const before = validateNow(proj.file).errors;
  let summary: Record<string, unknown>;
  try {
    summary = mutate(proj);
  } catch (e) {
    if (e instanceof CodedError) {
      return { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(proj.file) };
    }
    throw e;
  }
  return commitChange(proj, before, target, summary, serializeProject);
}

export function resolveWriteTarget(o: WriteTarget, command: string): OutTarget {
  const picked = [o.out !== undefined, o.stdout !== undefined, o.inPlace === true].filter(Boolean).length;
  if (picked === 0) throw new CodedError("USAGE", `${command} needs one of --out <file> | --stdout | --in-place`);
  if (picked > 1) throw new CodedError("USAGE", `${command} takes exactly one of --out | --stdout | --in-place`);
  if (o.out !== undefined) {
    if (typeof o.out !== "string" || !o.out) throw new CodedError("USAGE", "--out needs a file path");
    return { kind: "file", path: o.out };
  }
  if (o.stdout !== undefined) return { kind: "stdout" };
  return { kind: "in-place" };
}

export function parseVec3(raw: string | undefined, name: string, snap8: boolean): V3 {
  if (typeof raw !== "string") throw new CodedError("USAGE", `missing required ${name} as "x,y,z"`);
  const parts = raw.split(",").map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new CodedError("USAGE", `${name} must be three finite numbers "x,y,z", got "${raw}"`);
  }
  const v: V3 = [parts[0], parts[1], parts[2]];
  return snap8 ? [snap8round(v[0]), snap8round(v[1]), snap8round(v[2])] : v;
}

export const snap8round = (v: number): number => Math.round(v / 8) * 8;

export interface RegionBox { min: V3; max: V3 }

/** Selection names: the same charset project files enforce. */
export function isSelectionName(name: string): boolean {
  return /^[\w-]+$/.test(name);
}

/** Six finite numbers as "x0,y0,z0,x1,y1,z1" or [x0,y0,z0,x1,y1,z1]. */
export function parseRegion6(raw: unknown, what = "region"): RegionBox {
  const parts = typeof raw === "string"
    ? raw.split(",").map((s) => Number(s.trim()))
    : Array.isArray(raw)
      ? raw.map((p) => (typeof p === "string" ? Number(p.trim()) : p))
      : [];
  if (parts.length !== 6 || parts.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
    throw new CodedError("USAGE", `${what} must be six finite numbers "x0,y0,z0,x1,y1,z1", got ${typeof raw === "string" ? `"${raw}"` : "an invalid value"}`);
  }
  const [x0, y0, z0, x1, y1, z1] = parts as number[];
  return { min: [x0, y0, z0], max: [x1, y1, z1] };
}

/**
 * Region resolution shared by CLI, MCP tools, and recipes: an explicit region
 * or a saved selection name (--sel), never both. Selections live in the
 * project file (`selection-save`), so GUI intent travels with the map.
 */
export function resolveRegion(
  o: { region?: unknown; sel?: unknown },
  file: ProjectFile,
  what = "--region/--sel"
): RegionBox | undefined {
  const sel = o.sel === undefined || o.sel === null ? undefined : String(o.sel);
  if (sel !== undefined && o.region !== undefined) {
    throw new CodedError("USAGE", `use one of --region or --sel, not both (${what})`);
  }
  if (sel !== undefined) {
    if (!isSelectionName(sel)) throw new CodedError("USAGE", `--sel must match [A-Za-z0-9_-]+ (got "${sel}")`);
    const found = file.selections?.[sel];
    if (!found) {
      const known = Object.keys(file.selections ?? {});
      throw new CodedError("USAGE", `no selection "${sel}" in this project${known.length ? ` (have: ${known.join(", ")})` : " (none saved — see selection-save)"}`);
    }
    return { min: [...found.min] as V3, max: [...found.max] as V3 };
  }
  if (o.region === undefined) return undefined;
  return parseRegion6(o.region);
}

export function normYaw(yaw: number): number {
  return ((Math.round(yaw / 30) * 30) % 360 + 360) % 360;
}

export function parseNumber(raw: string | undefined, name: string): number {
  if (typeof raw !== "string") throw new CodedError("USAGE", `missing required ${name}`);
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new CodedError("USAGE", `${name} must be a number, got "${raw}"`);
  return n;
}

export function parseSide(raw: string | undefined): 1 | 2 {
  if (raw === undefined) return 1;
  if (raw === "1") return 1;
  if (raw === "2") return 2;
  throw new CodedError("USAGE", `--side must be 1 or 2, got "${raw}"`);
}

/** Fresh per-call brush resolution: containing brush wins, else nearest center within radius. Never returned for later reuse. */
export function resolveBrushIndex(mapBrushes: Brush[], at: V3, radius = 64): number {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < mapBrushes.length; i++) {
    const bb = brushBBox(mapBrushes[i]);
    if (!bb) continue;
    const inside = at[0] >= bb.min[0] && at[0] <= bb.max[0]
      && at[1] >= bb.min[1] && at[1] <= bb.max[1]
      && at[2] >= bb.min[2] && at[2] <= bb.max[2];
    if (inside) return i;
    const cx = (bb.min[0] + bb.max[0]) / 2;
    const cy = (bb.min[1] + bb.max[1]) / 2;
    const cz = (bb.min[2] + bb.max[2]) / 2;
    const d = Math.hypot(at[0] - cx, at[1] - cy, at[2] - cz);
    if (d < bestDist && d <= Math.max(radius, 0)) { bestDist = d; best = i; }
  }
  if (best < 0) throw new CodedError("USAGE", `no world brush near [${at.join(", ")}] (radius ${radius})`);
  return best;
}

/** Entity lookup by stable id or targetname. First targetname match wins. */
export function resolveEntity(entities: EntityInstance[], sel: { id?: string; targetname?: string }): EntityInstance {
  const { id, targetname } = sel;
  if ((id === undefined) === (targetname === undefined)) {
    throw new CodedError("USAGE", "exactly one of --id or --targetname is required");
  }
  const found = id !== undefined
    ? entities.find((e) => e.id === id)
    : entities.find((e) => e.fields["targetname"] === targetname);
  if (!found) throw new CodedError("USAGE", id !== undefined ? `no entity with id "${id}"` : `no entity with targetname "${targetname}"`);
  return found;
}

export interface ParallelArrays {
  tint: (string | null)[];
  src: ({ brick: string | null; yaw: number } | null)[];
}

/** Mirror loadProject: coerce + pad/truncate the editor parallel arrays. Mutates file in place. */
export function normalizeEditorArrays(file: ProjectFile): ParallelArrays {
  const n = file.mapDoc.worldBrushes.length;
  if (!file.editor || typeof file.editor !== "object") file.editor = {};
  const rawTint: unknown = (file.editor as { brushTint?: unknown }).brushTint;
  const tint: (string | null)[] = file.mapDoc.worldBrushes.map((_, i) => {
    const v = Array.isArray(rawTint) ? rawTint[i] : undefined;
    if (typeof v !== "string") return null;
    try {
      const norm = normalizeHex(v);
      return norm && norm !== DEFAULT_WORLD_TINT ? norm : null;
    } catch {
      return null;
    }
  });
  while (tint.length < n) tint.push(null);
  const rawSrc: unknown = (file.editor as { brushSrc?: unknown }).brushSrc;
  const src: ({ brick: string | null; yaw: number } | null)[] = file.mapDoc.worldBrushes.map((_, i) => {
    const v = (Array.isArray(rawSrc) ? rawSrc[i] : undefined) as { brick?: unknown; yaw?: unknown } | null | undefined;
    if (!v || typeof v !== "object") return null;
    if (!(v.brick === null || typeof v.brick === "string") || typeof v.yaw !== "number" || !Number.isFinite(v.yaw)) return null;
    return { brick: v.brick, yaw: ((Math.round(v.yaw) % 360) + 360) % 360 };
  });
  while (src.length < n) src.push(null);
  file.editor.brushTint = tint;
  file.editor.brushSrc = src;
  return { tint, src };
}

function keyOf(i: { code: string; message: string }): string {
  return `${i.code} ${i.message}`;
}

/** Validate the doc as it stands (mirrors the app's pre-compile check). */
export function validateNow(file: ProjectFile): ValidationReport {
  const errors: IssueRef[] = [];
  const warnings: IssueRef[] = [];
  for (const i of validateProject(file.mapDoc, file.siege, file.icarusScripts ?? [], file.presets ?? [], file.generatedSkies ?? [])) {
    (i.severity === "error" ? errors : warnings).push({
      code: i.code,
      message: i.message,
      severity: i.severity === "confirm" ? "warn" : i.severity,
    });
  }
  return { errors, warnings };
}

/**
 * Gate + write shared by every mutating op: validate after the mutation,
 * refuse when it introduced NEW errors vs `before`, otherwise write
 * (--out file | --stdout text | --in-place) and report.
 * Blocked-but-unchanged drops (overlap, degenerate cut) are refused by the
 * caller before reaching here via CodedError("VALIDATION", ...).
 */
export function commitChange(
  proj: LoadedProject,
  beforeErrors: IssueRef[],
  target: OutTarget,
  summary: Record<string, unknown>,
  serialize: (file: ProjectFile) => string
): Envelope<Record<string, unknown>> {
  const after = validateNow(proj.file);
  const beforeKeys = new Set(beforeErrors.map(keyOf));
  const fresh = after.errors.filter((e) => !beforeKeys.has(keyOf(e)));
  if (fresh.length > 0) {
    return {
      ok: false,
      data: null,
      error: `refusing: op introduces ${fresh.length} new validation error(s): ${fresh.map((e) => e.code).join(", ")}`,
      code: "VALIDATION",
      validation: after,
    };
  }
  if (target.kind === "stdout") {
    return { ok: true, data: { ...summary, text: serialize(proj.file) }, error: null, code: null, validation: after };
  }
  const path = target.kind === "in-place" ? proj.source : target.path;
  try {
    writeFileSync(path, serialize(proj.file), "utf8");
  } catch {
    throw new CodedError("IO", `cannot write ${path}`);
  }
  return { ok: true, data: { ...summary, path }, error: null, code: null, validation: after };
}

/** Obstacle boxes for the overlap/contact rule (same set as the editor). */
export function obstacleBoxesOf(mapDoc: ProjectFile["mapDoc"]): ContactBox[] {
  const out: ContactBox[] = [];
  for (const b of mapDoc.worldBrushes) {
    const bb = brushContactBox(b);
    if (bb) out.push(bb);
  }
  return out;
}

/**
 * Dry-run preview for mutating ops (agent-instructed read-only mode): clone
 * the project file, run the mutation against the clone with full placement
 * rules (contact snap, overlap blocks, refusals), then discard it. Returns
 * the would-be summary tagged dryRun:true plus the would-be validation.
 * Never writes.
 */
export function previewOp(
  proj: LoadedProject,
  mutate: (loaded: LoadedProject) => Record<string, unknown>
): Envelope<Record<string, unknown>> {
  const file = JSON.parse(JSON.stringify(proj.file)) as LoadedProject["file"];
  const clone: LoadedProject = { ...proj, file };
  try {
    const summary = mutate(clone);
    return { ok: true, data: { ...summary, dryRun: true }, error: null, code: null, validation: validateNow(clone.file) };
  } catch (e) {
    if (e instanceof CodedError) {
      return { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(clone.file) };
    }
    throw e;
  }
}
