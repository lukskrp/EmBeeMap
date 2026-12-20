// W112 core: solid-brush penetration audit for patch surfaces.
//
// A patch tessellated coarsely (S=2) is tested against every solid brush:
// lattice verts + unique edge midpoints + triangle centroids are sampled,
// and a pair warns when the deepest sample's oriented-plane margin
// (depth(p) = min_j(d_j - n_j.p), planes from paint.orientedPlanes) is
// strictly greater than W112_DEPTH_THRESHOLD. Samples within
// W112_RING_STEPS tessellation steps of the lattice boundary are excluded
// (intentional edge embeds/seals live there; see sampleRing in buildCoarse),
// subject to the small-patch guard in findPatchBrushPenetrations.
// Coarse samples can miss a thin slab entirely (an edge can pass through
// while verts/midpoints land outside), so a Cyrus-Beck segment fallback
// clips each cached tessellation edge against margin-shrunk planes and
// fires when >1u of edge lies inside.
// One aggregated hit per (patch, brush) pair, patch-major order.
import type { MapDoc, Patch } from "../types/entities";
import { brushBBox } from "./gizmo";
import { isTriggerBrush } from "./overlap";
import { orientedPlanes } from "./paint";
import { patchDegeneracy } from "./patch";
import { tessellatePatch } from "./patchMesh";

export interface PatchOwnerRef { ownerId: string | null; label: string; index: number; patch: import("../types/entities").Patch }
export interface BrushOwnerRef { ownerId: string | null; label: string; index: number; brush: import("../types/entities").Brush }
export interface PatchBrushHit { patch: PatchOwnerRef; brush: BrushOwnerRef; at: [number, number, number]; depth: number; saturated: boolean }

/** Strictly-inside margin (map units): flush/coplanar contact reads depth 0 and stays quiet. */
export const W112_DEPTH_EPS: number = 0.5;
/** Warn iff the deepest sample depth is strictly greater than this (map units). */
export const W112_DEPTH_THRESHOLD: number = 2;
/**
 * Ring-1 border exclusion: a sample only counts when its lattice distance
 * to the patch boundary (in tessellation steps) is strictly greater than
 * this. Samples at distance <= W112_RING_STEPS are the outer ring in which
 * intentional embeds/seals are carried (P-A rule).
 */
export const W112_RING_STEPS: number = 1;

type V3 = [number, number, number];
interface OrientedPlane { n: V3; d: number }

interface CoarsePatch {
  samples: Float32Array; // lattice verts + unique edge midpoints + triangle centroids
  sampleRing: Float32Array; // per-sample lattice distance (steps) to the boundary, same order as samples
  positions: Float32Array; // lattice verts (segment endpoints)
  edges: Uint32Array; // flat vertex-index pairs (unique tessellation edges)
  nu: number; // lattice rows (vertex index = iu * nv + iv)
  nv: number; // lattice columns
  bboxMin: V3; // bbox over samples
  bboxMax: V3;
}

// Cache keyed by Patch object identity. Patches are immutable by convention
// in this app: every geometry edit (translate/rotate/control-vert move,
// clone) allocates a fresh Patch object, so a WeakMap needs no invalidation
// and stale entries are GC'd with the patch. (Mutating a Patch in place
// would go stale — the store never does that.)
const coarseCache = new WeakMap<Patch, CoarsePatch | null>();

function buildCoarse(patch: Patch): CoarsePatch | null {
  const tess = tessellatePatch(patch, { subdivision: 2 });
  if (!tess) return null;
  const { positions, indices, nu, nv } = tess;
  const nV = positions.length / 3;
  const nT = indices.length / 3;
  const edgeSet = new Set<number>();
  const addEdge = (a: number, b: number) => edgeSet.add(a < b ? a * nV + b : b * nV + a);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
    addEdge(a, b); addEdge(b, c); addEdge(c, a);
  }
  const edges = new Uint32Array(edgeSet.size * 2);
  let ei = 0;
  for (const k of edgeSet) { edges[ei++] = Math.floor(k / nV); edges[ei++] = k % nV; }

  // Lattice distance to the boundary in tessellation steps (P-A):
  // dsteps = min(iu, iv, nu-1-iu, nv-1-iv); a sample counts iff dsteps > 1.
  // Vertex index i decodes as iu = floor(i / nv), iv = i % nv (the
  // tessellation fills positions in iu-major order). Midpoints/centroids
  // average their endpoints' grid coords, then apply the same formula.
  const gridDist = (iu: number, iv: number) => Math.min(iu, iv, nu - 1 - iu, nv - 1 - iv);
  const vertRing = (i: number) => gridDist(Math.floor(i / nv), i % nv);

  const samples = new Float32Array((nV + edgeSet.size + nT) * 3);
  const sampleRing = new Float32Array(nV + edgeSet.size + nT);
  samples.set(positions);
  for (let i = 0; i < nV; i++) sampleRing[i] = vertRing(i);
  let o = nV * 3;
  let si = nV;
  for (const k of edgeSet) {
    const ai = Math.floor(k / nV), bi = k % nV;
    const a = ai * 3, b = bi * 3;
    samples[o++] = (positions[a]! + positions[b]!) / 2;
    samples[o++] = (positions[a + 1]! + positions[b + 1]!) / 2;
    samples[o++] = (positions[a + 2]! + positions[b + 2]!) / 2;
    sampleRing[si++] = gridDist(
      (Math.floor(ai / nv) + Math.floor(bi / nv)) / 2,
      ((ai % nv) + (bi % nv)) / 2,
    );
  }
  for (let t = 0; t < indices.length; t += 3) {
    const av = indices[t]!, bv = indices[t + 1]!, cv = indices[t + 2]!;
    const a = av * 3, b = bv * 3, c = cv * 3;
    samples[o++] = (positions[a]! + positions[b]! + positions[c]!) / 3;
    samples[o++] = (positions[a + 1]! + positions[b + 1]! + positions[c + 1]!) / 3;
    samples[o++] = (positions[a + 2]! + positions[b + 2]! + positions[c + 2]!) / 3;
    sampleRing[si++] = gridDist(
      (Math.floor(av / nv) + Math.floor(bv / nv) + Math.floor(cv / nv)) / 3,
      ((av % nv) + (bv % nv) + (cv % nv)) / 3,
    );
  }
  const bboxMin: V3 = [Infinity, Infinity, Infinity];
  const bboxMax: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < samples.length; i += 3) {
    for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
      const v = samples[i + a]!;
      if (v < bboxMin[a]) bboxMin[a] = v;
      if (v > bboxMax[a]) bboxMax[a] = v;
    }
  }
  return { samples, sampleRing, positions, edges, nu, nv, bboxMin, bboxMax };
}

function getCoarse(patch: Patch): CoarsePatch | null {
  if (!coarseCache.has(patch)) coarseCache.set(patch, buildCoarse(patch));
  return coarseCache.get(patch) ?? null;
}

/** Tool / never-rendered face textures (mirrors the W108 list, plus common/). */
function isNonDrawnTexture(texture: string): boolean {
  const t = texture.toLowerCase();
  return t.startsWith("system/") || t.startsWith("common/") || t.includes("caulk") || t.includes("nodraw");
}

/** depth(p) = min_j(d_j - n_j.p); >= 0 inside, and capped by nearest face. */
function sampleDepth(x: number, y: number, z: number, planes: OrientedPlane[]): number {
  let m = Infinity;
  for (const pl of planes) {
    const d = pl.d - (pl.n[0] * x + pl.n[1] * y + pl.n[2] * z);
    if (d < m) m = d;
  }
  return m;
}

interface SegmentHit { at: V3; depth: number; length: number }

/**
 * Cyrus-Beck clip of every cached edge against the margin-shrunk brush
 * (shrunk planes: depth >= W112_DEPTH_EPS). A hit needs >1u of edge inside
 * as a through-passage (the segment enters AND exits the shrunk brush,
 * with both endpoints strictly outside the unshrunk brush): without that,
 * every shallow <=2u penetration the sample scan correctly judged quiet
 * (whole edges lying inside the shrunk volume, or boundary chords whose
 * endpoints sit on brush faces) would fire here and override the strict
 * threshold. The best candidate (deepest interval midpoint, then longest)
 * wins so the reported entry point/depth come from the most-penetrating
 * crossing. Ring-1 exclusion applies here exactly as to samples: the
 * clipped interval midpoint (the point whose depth is reported) is
 * classified by its interpolated lattice distance, and candidates whose
 * midpoint sits within the ring are skipped.
 */
function findSegmentHit(coarse: CoarsePatch, planes: OrientedPlane[]): SegmentHit | null {
  const { positions, edges, nu, nv } = coarse;
  // Small-patch guard (see findPatchBrushPenetrations): no ring exclusion
  // when either lattice dimension is < 5.
  const applyRing = nu >= 5 && nv >= 5;
  let best: SegmentHit | null = null;
  for (let e = 0; e < edges.length; e += 2) {
    const ai = edges[e]! * 3, bi = edges[e + 1]! * 3;
    const ax = positions[ai]!, ay = positions[ai + 1]!, az = positions[ai + 2]!;
    const dx = positions[bi]! - ax, dy = positions[bi + 1]! - ay, dz = positions[bi + 2]! - az;
    const segLen = Math.hypot(dx, dy, dz);
    if (segLen === 0) continue;
    let t0 = 0, t1 = 1, ok = true;
    for (const pl of planes) {
      // Inside the shrunk brush iff n.p - d + EPS <= 0 for every plane.
      const va = pl.n[0] * ax + pl.n[1] * ay + pl.n[2] * az - pl.d + W112_DEPTH_EPS;
      const vd = pl.n[0] * dx + pl.n[1] * dy + pl.n[2] * dz;
      if (Math.abs(vd) < 1e-12) { if (va > 0) { ok = false; break; } continue; }
      const t = -va / vd;
      if (vd > 0) { if (t < t1) t1 = t; } else if (t > t0) t0 = t;
      if (t0 > t1) { ok = false; break; }
    }
    if (!ok || t0 > t1) continue;
    if (!(t0 > 0 && t1 < 1)) continue; // through-passage only (see doc comment)
    // Both endpoints outside the unshrunk brush (on-face endpoints read
    // depth ~0 and belong to the sample scan's shallow regime).
    if (sampleDepth(ax, ay, az, planes) >= -1e-6) continue;
    if (sampleDepth(ax + dx, ay + dy, az + dz, planes) >= -1e-6) continue;
    const length = segLen * (t1 - t0);
    if (length <= 1.0) continue;
    const tm = (t0 + t1) / 2;
    if (applyRing) {
      // Classify the clipped interval midpoint exactly like a sample:
      // interpolate the endpoints' grid coords at tm, then the P-A
      // distance min(iuM, ivM, nu-1-iuM, nv-1-ivM). (Not an endpoint rule:
      // an edge with one endpoint in the ring can still cross interior.)
      const aIdx = edges[e]!, bIdx = edges[e + 1]!;
      const iuA = Math.floor(aIdx / nv), ivA = aIdx % nv;
      const iuM = iuA + (Math.floor(bIdx / nv) - iuA) * tm;
      const ivM = ivA + ((bIdx % nv) - ivA) * tm;
      if (Math.min(iuM, ivM, nu - 1 - iuM, nv - 1 - ivM) <= W112_RING_STEPS + 1e-9) continue;
    }
    const depth = sampleDepth(ax + dx * tm, ay + dy * tm, az + dz * tm, planes);
    if (!best || depth > best.depth || (depth === best.depth && length > best.length)) {
      best = { at: [ax + dx * t0, ay + dy * t0, az + dz * t0], depth, length };
    }
  }
  return best;
}

interface BrushInfo {
  ref: BrushOwnerRef;
  planes: OrientedPlane[];
  bboxMin: V3;
  bboxMax: V3;
  halfMinSpan: number;
}

function collectPatches(doc: MapDoc): PatchOwnerRef[] {
  const out: PatchOwnerRef[] = [];
  (doc.worldPatches ?? []).forEach((patch, index) => out.push({ ownerId: null, label: "World", index, patch }));
  for (const ent of doc.entities) {
    const label = `${ent.classname} ${ent.id}`;
    (ent.patches ?? []).forEach((patch, index) => out.push({ ownerId: ent.id, label, index, patch }));
  }
  return out;
}

function collectBrushes(doc: MapDoc): BrushInfo[] {
  const refs: BrushOwnerRef[] = [];
  doc.worldBrushes.forEach((brush, index) => refs.push({ ownerId: null, label: "World", index, brush }));
  for (const ent of doc.entities) {
    const label = `${ent.classname} ${ent.id}`;
    (ent.brushes ?? []).forEach((brush, index) => refs.push({ ownerId: ent.id, label, index, brush }));
  }
  const out: BrushInfo[] = [];
  for (const ref of refs) {
    const brush = ref.brush;
    if (brush.planes.length < 4) continue;
    if (isTriggerBrush(brush)) continue;
    if (brush.planes.every((p) => isNonDrawnTexture(p.texture))) continue;
    const bb = brushBBox(brush);
    if (!bb) continue;
    const spans = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
    out.push({
      ref,
      planes: orientedPlanes(brush),
      bboxMin: bb.min,
      bboxMax: bb.max,
      halfMinSpan: Math.min(...spans) / 2,
    });
  }
  return out;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** True when depth hit the brush-thickness cap (best-effort via bbox span). */
function isSaturated(depth: number, halfMinSpan: number): boolean {
  return halfMinSpan > 0 && depth >= halfMinSpan - 1e-6;
}

/**
 * One hit per (patch, brush) pair where the patch surface penetrates the
 * solid brush by more than W112_DEPTH_THRESHOLD, patch-major order,
 * truncated at `maxIssues` (default 50). Entity patches are never tested
 * against brushes of the same entity (attached geometry; keyed on
 * EntityInstance.id) — world (ownerId null) pairs are tested normally.
 */
export function findPatchBrushPenetrations(doc: MapDoc, opts?: { maxIssues?: number }): PatchBrushHit[] {
  const rawCap = opts?.maxIssues;
  const cap = rawCap === undefined || !Number.isFinite(rawCap) ? 50 : Math.max(0, Math.floor(rawCap));
  if (cap === 0) return [];
  const patches = collectPatches(doc);
  const brushes = collectBrushes(doc);
  const hits: PatchBrushHit[] = [];

  for (const patchRef of patches) {
    if (patchDegeneracy(patchRef.patch) !== null) continue; // W111's job
    const coarse = getCoarse(patchRef.patch);
    if (!coarse) continue;
    for (const brushInfo of brushes) {
      // Same-entity attached geometry is exempt; world (null) is not.
      if (patchRef.ownerId !== null && patchRef.ownerId === brushInfo.ref.ownerId) continue;
      // Sample-bbox prefilter vs brush bbox expanded by the threshold.
      let separated = false;
      for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
        if (coarse.bboxMax[a] < brushInfo.bboxMin[a] - W112_DEPTH_THRESHOLD ||
            coarse.bboxMin[a] > brushInfo.bboxMax[a] + W112_DEPTH_THRESHOLD) { separated = true; break; }
      }
      if (separated) continue;

      let maxDepth = -Infinity;
      let deepest: V3 = [0, 0, 0];
      const { samples, sampleRing } = coarse;
      // Small-patch guard: ring-1 exclusion only applies when both lattice
      // dimensions are >= 5. On a 3x3 lattice every sample has dsteps <= 1,
      // so applying the ring there would make the patch completely blind
      // (and likewise any lattice with a dimension < 5, where every sample
      // is within 1 step of the boundary along that dimension).
      const applyRing = coarse.nu >= 5 && coarse.nv >= 5;
      for (let i = 0, k = 0; i < samples.length; i += 3, k++) {
        // Ring-1 exclusion (P-A): keep iff dsteps > W112_RING_STEPS. The
        // 1e-9 slack absorbs float rounding in averaged grid coords. The
        // bbox prefilter above intentionally stays over ALL samples.
        if (applyRing && sampleRing[k]! <= W112_RING_STEPS + 1e-9) continue;
        const x = samples[i]!, y = samples[i + 1]!, z = samples[i + 2]!;
        const d = sampleDepth(x, y, z, brushInfo.planes);
        if (d > maxDepth) { maxDepth = d; deepest = [x, y, z]; }
      }

      if (maxDepth > W112_DEPTH_THRESHOLD) {
        hits.push({
          patch: patchRef,
          brush: brushInfo.ref,
          at: deepest,
          depth: round1(maxDepth),
          saturated: isSaturated(maxDepth, brushInfo.halfMinSpan),
        });
      } else {
        // No sample crossed: an edge may still pass through a thin slab.
        const seg = findSegmentHit(coarse, brushInfo.planes);
        if (seg) {
          hits.push({
            patch: patchRef,
            brush: brushInfo.ref,
            at: seg.at,
            depth: round1(seg.depth),
            saturated: isSaturated(seg.depth, brushInfo.halfMinSpan),
          });
        }
      }
      if (hits.length >= cap) return hits;
    }
  }
  return hits;
}
