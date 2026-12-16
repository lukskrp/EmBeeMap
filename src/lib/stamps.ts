// Saved stamps + mirroring: pure fragment math shared by the editor, the CLI,
// and recipes. Headless-safe (no three/zustand/store imports — only types).
// A stamp is a deep-frozen copy of dropped geometry: world brushes with brick
// provenance, entity shells (classname/fields/brushes), and the anchor the
// fragment stamps relative to (bbox center, like the copy tool).
import type { Brush, EntityInstance, Patch } from "../types/entities";
import {
  brushBBox, cloneBrush, entityAnchor, rotateBrushYaw, rotatePointZ, translateBrush,
  type V3 as GizmoV3,
} from "./gizmo";
import { brushesOverlap } from "./overlap";
import { brushContactBox, snapShift, unionContact, type ContactBox } from "./contact";
import { buildPlacedEntity } from "./palette";
import { clonePatch, patchBBox, rotatePatchYaw, translatePatch } from "./patch";
import { uniqueStem } from "./kits";

export type V3 = [number, number, number];

export interface StampEntityShell {
  classname: string;
  fields: Record<string, string>;
  origin?: GizmoV3;
  brushes?: Brush[];
  patches?: Patch[];
}

export interface StampFragment {
  anchor: GizmoV3;
  entities: StampEntityShell[];
  worldBrushes: Brush[];
  worldPatches?: Patch[];
  /** Brick provenance aligned with worldBrushes (rotated stamps stay rigid). */
  src: ({ brick: string | null; yaw: number } | null)[];
}

export interface StampPlacement {
  entities: EntityInstance[];
  worldBrushes: Brush[];
  worldPatches: Patch[];
  src: ({ brick: string | null; yaw: number } | null)[];
}

export type StampBlockReason = "overlap";

const r8 = (v: number): number => Math.round(v);
const normYaw = (yaw: number): number => ((Math.round(yaw / 30) * 30) % 360 + 360) % 360; // 12 stops

function fragmentBBox(frag: Pick<StampFragment, "entities" | "worldBrushes" | "worldPatches">): { min: GizmoV3; max: GizmoV3 } | null {
  let min: GizmoV3 | null = null;
  let max: GizmoV3 | null = null;
  const eat = (p: GizmoV3) => {
    if (!min || !max) { min = [...p] as GizmoV3; max = [...p] as GizmoV3; return; }
    for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
      if (p[a] < min[a]) min[a] = p[a];
      if (p[a] > max[a]) max[a] = p[a];
    }
  };
  for (const e of frag.entities) { const a = entityAnchor(e as EntityInstance); if (a) eat(a); }
  for (const b of frag.worldBrushes) { const bb = brushBBox(b); if (bb) { eat(bb.min); eat(bb.max); } }
  for (const e of frag.entities) for (const p of e.patches ?? []) { const bb = patchBBox(p); eat(bb.min); eat(bb.max); }
  for (const p of frag.worldPatches ?? []) { const bb = patchBBox(p); eat(bb.min); eat(bb.max); }
  if (!min || !max) return null;
  return { min, max };
}

/** Capture the current selection as a stamp fragment (deep clones). Null when empty. */
export function captureStampFragment(
  entities: EntityInstance[],
  worldBrushes: Brush[],
  src: ({ brick: string | null; yaw: number } | null)[],
  worldPatches: Patch[] = []
): StampFragment | null {
  const bb = fragmentBBox({ entities: entities as StampEntityShell[], worldBrushes, worldPatches });
  if (!bb) return null;
  const anchor: GizmoV3 = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
  return {
    anchor,
    entities: entities.map((e) => ({
      classname: e.classname,
      fields: { ...e.fields },
      ...(e.origin ? { origin: [...e.origin] as GizmoV3 } : {}),
      brushes: e.brushes?.map(cloneBrush),
      patches: e.patches?.map(clonePatch),
    })),
    worldBrushes: worldBrushes.map(cloneBrush),
    worldPatches: worldPatches.map(clonePatch),
    src: [...src],
  };
}

/** Footprint (bbox size) for ghosts, tags, and the place UI. */
export function stampFootprint(frag: Pick<StampFragment, "entities" | "worldBrushes" | "worldPatches">): V3 {
  const bb = fragmentBBox(frag);
  if (!bb) return [16, 16, 16];
  return [
    Math.max(bb.max[0] - bb.min[0], 8),
    Math.max(bb.max[1] - bb.min[1], 8),
    Math.max(bb.max[2] - bb.min[2], 8),
  ];
}

/** First free stamp name: base, base2, base3… */
export function uniqueStampName(taken: Set<string> | string[], base: string): string {
  const has = (n: string) => Array.isArray(taken) ? taken.includes(n) : taken.has(n);
  const clean = (base.trim() || "stamp").slice(0, 48);
  if (!has(clean)) return clean;
  let i = 2;
  while (has(`${clean}${i}`)) i += 1;
  return `${clean}${i}`;
}

export interface StampTargetDoc {
  entities: EntityInstance[];
  worldBrushes: Brush[];
  worldPatches?: Patch[];
}

/**
 * Build a stamp placement: yaw about the anchor, translate to the drop point,
 * contact-snap + overlap block for the world-brush union (entities ride along),
 * fresh ids, and remapped targetnames so clones never share a link graph with
 * the source or the map (two passes, so forward refs remap too). Pure: the
 * caller commits. `taken` seeds the stem allocator (map entities).
 */
export function buildStampPlacement(
  doc: StampTargetDoc,
  allowOverlap: boolean,
  frag: StampFragment,
  taken: EntityInstance[],
  origin: V3,
  yaw = 0
): { ok: true; placement: StampPlacement } | { ok: false; reason: StampBlockReason } {
  const nyaw = normYaw(yaw);
  const delta: GizmoV3 = [r8(origin[0] - frag.anchor[0]), r8(origin[1] - frag.anchor[1]), r8(origin[2] - frag.anchor[2])];
  const rotAll = (brushes: Brush[]): Brush[] =>
    brushes.map((b) => translateBrush(rotateBrushYaw(cloneBrush(b), frag.anchor, nyaw), delta));
  const rotAllPatches = (list: Patch[]): Patch[] =>
    list.map((p) => translatePatch(rotatePatchYaw(clonePatch(p), frag.anchor, nyaw), delta));
  // Contact snap for the whole stamp (brushes only; entities ride along).
  let snapExtra: GizmoV3 = [0, 0, 0];
  if (!allowOverlap) {
    const fresh = rotAll(frag.worldBrushes);
    const boxes = fresh.map((b) => brushContactBox(b)).filter((x): x is ContactBox => !!x);
    const union = unionContact(boxes);
    if (union) {
      const s = snapShift(union, obstacleBoxesOf(doc));
      if (s[0] || s[1] || s[2]) snapExtra = [s[0], s[1], s[2]];
    }
    const moved = fresh.map((b) => translateBrush(b, snapExtra));
    if (moved.some((b) => doc.worldBrushes.some((o) => brushesOverlap(b, o)))) {
      return { ok: false, reason: "overlap" };
    }
  }
  const rot = (p: GizmoV3): GizmoV3 => {
    // Rotate about the anchor, then translate: p' = R(yaw)·(p − anchor) + anchor + delta.
    const q = rotatePointZ(p, frag.anchor, nyaw);
    return [r8(q[0] + delta[0]), r8(q[1] + delta[1]), r8(q[2] + delta[2])];
  };
  // Fresh targetname stems so clones never share a link graph with the source
  // (two passes: assign every stem first, so forward refs remap too).
  const takenSrc: EntityInstance[] = [...taken];
  const stems = new Map<string, string>();
  for (const e of frag.entities) {
    const tn = e.fields["targetname"];
    if (tn && !stems.has(tn)) {
      const fresh = uniqueStem(takenSrc, tn);
      stems.set(tn, fresh);
      takenSrc.push({ id: `stem_${fresh}`, classname: e.classname, origin: [0, 0, 0], fields: { targetname: fresh } });
    }
  }
  const remap = (v: string) => stems.get(v) ?? v;
  const num = (parts: string[], i: number, fb: number) => {
    const v = parseFloat(parts[i] ?? "");
    return Number.isFinite(v) ? r8(v) : fb;
  };
  const newEntities = frag.entities.map((e) => {
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(e.fields)) fields[k] = remap(v);
    // Facing rotates with the arrangement (JKA yaw), kept only when present.
    if (nyaw !== 0 && fields["angle"] !== undefined) {
      const a = parseFloat(fields["angle"]);
      if (Number.isFinite(a)) fields["angle"] = String((((Math.round(a) + nyaw) % 360) + 360) % 360);
    }
    const op = (e.fields["origin"] ?? "").trim().split(/\s+/);
    const o0: GizmoV3 = op[0]
      ? rot([num(op, 0, origin[0]), num(op, 1, origin[1]), num(op, 2, origin[2])])
      : [origin[0], origin[1], origin[2]];
    const o: GizmoV3 = [o0[0] + snapExtra[0], o0[1] + snapExtra[1], o0[2] + snapExtra[2]];
    delete fields["origin"]; // buildPlacedEntity syncs it from the new origin
    const inst = buildPlacedEntity(e.classname, o, fields);
    if (e.brushes?.length) {
      inst.brushes = rotAll(e.brushes).map((b) => translateBrush(b, snapExtra));
    }
    if (e.patches?.length) {
      inst.patches = rotAllPatches(e.patches).map((p) => translatePatch(p, snapExtra));
    }
    return inst;
  });
  const newBrushes = rotAll(frag.worldBrushes).map((b) => translateBrush(b, snapExtra));
  const newPatches = rotAllPatches(frag.worldPatches ?? []).map((p) => translatePatch(p, snapExtra));
  const newSrc = frag.src.map((s) => s
    ? { brick: s.brick, yaw: (s.yaw + nyaw) % 360 }
    : (nyaw !== 0 ? { brick: null as string | null, yaw: nyaw } : null));
  return { ok: true, placement: { entities: newEntities, worldBrushes: newBrushes, worldPatches: newPatches, src: newSrc } };
}

/** Obstacle set for stamp placement (same rule as the editor: world solids). */
function obstacleBoxesOf(mapDoc: StampTargetDoc): ContactBox[] {
  const out: ContactBox[] = [];
  for (const b of mapDoc.worldBrushes) {
    const bb = brushContactBox(b);
    if (bb) out.push(bb);
  }
  return out;
}

// ---------- mirroring ----------

/** Mirror a point across the plane `axis = plane`. */
export function mirrorPoint(p: V3, axis: "x" | "y", plane: number): V3 {
  const q: V3 = [p[0], p[1], p[2]];
  q[axis === "x" ? 0 : 1] = 2 * plane - q[axis === "x" ? 0 : 1];
  return [r8(q[0]), r8(q[1]), r8(q[2])];
}

/** JKA yaw mirror: x-flip negates the X component, y-flip the Y component. */
export function mirrorYaw(yawDeg: number, axis: "x" | "y"): number {
  const a = ((Math.round(yawDeg) % 360) + 360) % 360;
  return axis === "x" ? (180 - a + 360) % 360 : (360 - a) % 360;
}

/**
 * Mirror brush planes across the plane. Reflection flips handedness, so p2/p3
 * swap keeps outward normals pointing out. Texture alignment mirrors with the
 * geometry (documented caveat — re-point faces that read backwards).
 */
export function mirrorBrush(b: Brush, axis: "x" | "y", plane: number): Brush {
  const m = (p: [number, number, number]): [number, number, number] =>
    mirrorPoint(p, axis, plane);
  return {
    ...b,
    planes: b.planes.map((pl) => ({ ...pl, p1: m(pl.p1), p2: m(pl.p3), p3: m(pl.p2) })),
  };
}

export interface MirrorableEntity {
  classname: string;
  fields: Record<string, string>;
  origin?: V3;
  brushes?: Brush[];
}

/**
 * Mirror entities across the plane. Point entities move origin + yaw; entities
 * carrying brushes keep their origin (their brushes hold the geometry —
 * mirroring [0,0,0] would displace them) and only brushes + angle mirror.
 * Ids and targetnames are preserved (in-place use); duplicate callers must
 * remap (see remapTargetnames below).
 */
export function mirrorFragmentEntities<T extends MirrorableEntity>(entities: T[], axis: "x" | "y", plane: number): T[] {
  return entities.map((e) => {
    const fields = { ...e.fields };
    if (fields["angle"] !== undefined) {
      const a = parseFloat(fields["angle"]);
      if (Number.isFinite(a)) fields["angle"] = String(mirrorYaw(a, axis));
    }
    if (e.brushes?.length) {
      return { ...e, fields, brushes: e.brushes.map((b) => mirrorBrush(b, axis, plane)) };
    }
    const origin = e.origin ? mirrorPoint(e.origin, axis, plane) : undefined;
    if (origin) fields["origin"] = `${origin[0]} ${origin[1]} ${origin[2]}`;
    return { ...e, fields, ...(origin ? { origin } : {}) };
  });
}

/**
 * Two-pass targetname remap for duplicated entities: every targetname gets a
 * fresh stem first (forward refs included), then all field values remap.
 * Returns the rewritten entities plus the stem map.
 */
export function remapTargetnames<T extends MirrorableEntity>(
  entities: T[],
  taken: { fields: Record<string, string> }[],
  makeId: () => string
): { entities: (T & { id: string })[]; stems: Map<string, string> } {
  const takenSrc: { fields: Record<string, string> }[] = [...taken];
  const stems = new Map<string, string>();
  for (const e of entities) {
    const tn = e.fields["targetname"];
    if (tn && !stems.has(tn)) {
      const fresh = uniqueStem(takenSrc as EntityInstance[], tn);
      stems.set(tn, fresh);
      takenSrc.push({ fields: { targetname: fresh } });
    }
  }
  const remap = (v: string) => stems.get(v) ?? v;
  return {
    entities: entities.map((e) => {
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(e.fields)) fields[k] = remap(v);
      return { ...e, fields, id: makeId() };
    }),
    stems,
  };
}

// ---------- stamp refs (placement encoding, like brick:/glass:/kit:) ----------

export const stampRef = (id: string): string => `stamp:${id}`;

export const isStampRef = (ref: string | null | undefined): boolean =>
  typeof ref === "string" && ref.startsWith("stamp:");

export function stampIdFromRef(ref: string | null | undefined): string | null {
  return isStampRef(ref) ? (ref as string).slice("stamp:".length) : null;
}

/** Short label for ghosts, tags and rows: the stamp name. */
export function stampLabel(name: string): string {
  return name.slice(0, 24);
}
