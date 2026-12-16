// Canonical import order for decompiled (.bsp-converted) maps.
//
// convert re-emits entities/brushes in lump order, which is arbitrary with
// respect to the editor (lab: "raw order is never compared" —
// EmbeeMap-BSP-Lab spec v0.3+). Sorting on import gives every import of the
// same .bsp the same doc order: stable Inspector/event-graph listings and
// diffable exports. See also the fixed-point finding (lab W3): ordering is
// idempotent, so canonical order is stable across repeated imports.
//
// Deliberate deviations from a naive port of the lab canonicalizer
// (ir/map-canonical.mjs), all load-bearing:
// - NO number rewriting. The lab rounds to 3dp for comparison; the app's
//   parseMap preserves full float precision and rewriting on import would
//   destroy it. Ordering keys use exact values; nothing is reformatted.
// - NO texture-prefix stripping. The lab strips `textures/` for
//   prefix-insensitive comparison; the app keeps tokens verbatim all the
//   way to serializeMapForCompiler (which adapts at stage time). Stripping
//   on import would corrupt asset identity.
// - NO zero-origin drop+re-emit. At doc level an explicit "0 0 0" and a
//   missing key both parse to origin [0,0,0] while serializeMap writes
//   fields verbatim, so the text rule's drop+re-emit is a no-op at best
//   and field noise at worst. Revisit only if import diffs ever show
//   origin churn (none observed to date).
// Volatile `_q3map2_*` build-metadata keys ARE stripped: meaningless and
// noisy in user files (engine ignores them; lab treats them as volatile).
import type { Brush, EntityInstance, MapDoc, Patch } from "../types/entities";

type V3 = [number, number, number];

/** Exact plane equation (no quantization — ordering only, never output). */
function planeEq(p1: V3, p2: V3, p3: V3): [number, number, number, number] {
  const ux = p2[0] - p1[0], uy = p2[1] - p1[1], uz = p2[2] - p1[2];
  const vx = p3[0] - p1[0], vy = p3[1] - p1[1], vz = p3[2] - p1[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  return [nx, ny, nz, -(nx * p1[0] + ny * p1[1] + nz * p1[2])];
}

function brushKey(b: Brush): string {
  const sig = b.planes
    .map((p) => planeEq(p.p1, p.p2, p.p3).join(","))
    .sort()
    .join("|");
  const shaders = b.planes.map((p) => p.texture).join(" ");
  const raw = JSON.stringify(b.planes.map((p) => [p.p1, p.p2, p.p3, p.texture]));
  return `${sig} # ${shaders} # ${raw}`;
}

function entityBody(e: EntityInstance): string {
  const keys = Object.keys(e.fields).sort();
  const fs = keys.map((k) => `${k}=${e.fields[k]}`).join(";");
  const bs = (e.brushes ?? []).map(brushKey).join(" // ");
  const ps = (e.patches ?? []).map(patchKey).join(" // ");
  return `${e.classname} { ${fs} } [ ${bs} ] ( ${ps} )`;
}

/** Geometry-keyed patch identity (convert reorders patches positionally). */
function patchKey(p: Patch): string {
  const verts = p.verts.map((v) => `${v.xyz.join(",")}@${v.uv.join(",")}`).join("|");
  return `${p.width}x${p.height} ${p.shader} ${verts}`;
}

/**
 * Sort doc entities (worldspawn lives outside `entities`, untouched) and
 * all brush lists into canonical order, in place. Strips volatile
 * `_q3map2_*` keys from worldspawn + entity fields. Pure w.r.t. content:
 * no numbers rewritten, no tokens touched (ids, origins, textures all
 * preserved — order only). Returns human-readable notes for the import
 * status line (empty when nothing moved).
 */
export function canonicalizeImportedDoc(doc: MapDoc): string[] {
  const notes: string[] = [];

  // Volatile build metadata first (it would otherwise pollute sort bodies).
  let stripped = 0;
  const stripVolatile = (fields: Record<string, string>) => {
    for (const k of Object.keys(fields)) {
      if (k.startsWith("_q3map2_")) { delete fields[k]; stripped++; }
    }
  };
  stripVolatile(doc.worldspawn);
  for (const e of doc.entities) stripVolatile(e.fields);
  if (stripped > 0) notes.push(`stripped ${stripped} volatile key${stripped === 1 ? "" : "s"}`);

  // Entities: (classname, serialized body, id). Ids are unique per import,
  // so with the id tiebreak this is a total order — the same input always
  // yields the same order (Array.sort is stable, so even full ties are
  // deterministic).
  const beforeEntities = doc.entities.map((e) => e.id);
  const bodies = new Map<string, string>();
  for (const e of doc.entities) bodies.set(e.id, entityBody(e));
  doc.entities.sort((a, b) => {
    if (a.classname !== b.classname) return a.classname < b.classname ? -1 : 1;
    const ba = bodies.get(a.id)!, bb = bodies.get(b.id)!;
    if (ba !== bb) return ba < bb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  if (doc.entities.some((e, i) => e.id !== beforeEntities[i])) {
    notes.push(`sorted ${doc.entities.length} entities`);
  }

  // Brushes: world + per-entity. Sorted by exact plane-equation
  // multiset + shader sequence + raw JSON (total order ⇒ deterministic).
  const sortBrushes = (list: Brush[]): boolean => {
    const before = list.slice();
    const keys = new Map<Brush, string>();
    for (const b of list) keys.set(b, brushKey(b));
    list.sort((a, b) => {
      const ka = keys.get(a)!, kb = keys.get(b)!;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    return list.some((b, i) => b !== before[i]);
  };
  let brushLists = 0;
  let brushCount = 0;
  if (sortBrushes(doc.worldBrushes)) brushLists++;
  brushCount += doc.worldBrushes.length;
  for (const e of doc.entities) {
    if (e.brushes && e.brushes.length > 0) {
      if (sortBrushes(e.brushes)) brushLists++;
      brushCount += e.brushes.length;
    }
  }
  if (brushLists > 0) notes.push(`sorted ${brushCount} brushes`);

  // Patches: geometry-keyed order (convert reorders patches; within a
  // patch file order is identity and never sorted).
  const sortPatches = (list: Patch[]): boolean => {
    const before = list.slice();
    const keys = new Map<Patch, string>();
    for (const p of list) keys.set(p, patchKey(p));
    list.sort((a, b) => {
      const ka = keys.get(a)!, kb = keys.get(b)!;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    return list.some((p, i) => p !== before[i]);
  };
  let patchLists = 0;
  let patchCount = 0;
  if (doc.worldPatches && doc.worldPatches.length) {
    if (sortPatches(doc.worldPatches)) patchLists++;
    patchCount += doc.worldPatches.length;
  }
  for (const e of doc.entities) {
    if (e.patches && e.patches.length) {
      if (sortPatches(e.patches)) patchLists++;
      patchCount += e.patches.length;
    }
  }
  if (patchLists > 0) notes.push(`sorted ${patchCount} patches`);

  return notes;
}
