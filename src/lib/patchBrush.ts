// W112 core: solid-brush penetration audit for patch surfaces.
//
// A patch tessellated coarsely (S=4, W112_SUBDIVISION) is tested against
// every solid brush: lattice verts + unique edge midpoints + triangle
// centroids are sampled, and a pair warns when the deepest sample's
// oriented-plane margin (depth(p) = min_j(d_j - n_j.p), planes from
// paint.orientedPlanes) is strictly greater than W112_DEPTH_THRESHOLD.
// Samples within W112_RING_STEPS tessellation steps of the lattice boundary
// are excluded (intentional edge embeds/seals live there; see sampleRing in
// buildCoarse), subject to the small-patch guard in
// findPatchBrushPenetrations. R3 evidence: at S=2 the chord ghost (2.58u on
// patcharch) exceeds the 2u threshold and a true D=6u penetration is missed
// (S2 fires only past D>8.21u patcharch / D>5.62u patch9); S=4 with ring
// steps scaled x2 (below) catches it while preserving the world-space band.
// Coarse samples can miss a thin slab entirely (an edge can pass through
// while verts/midpoints land outside), so a Cyrus-Beck segment fallback
// clips each cached tessellation edge against margin-shrunk planes and
// fires when >1u of edge lies inside.
// One aggregated hit per (patch, brush) pair, patch-major order.
import type { Brush, MapDoc, Patch } from "../types/entities";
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
 * Coarse audit tessellation density (subdivisions per Bezier cell, S=4).
 * R3: S=2's 2.58u chord ghost exceeds the 2u threshold and its
 * false-negative window misses a true D=6u penetration; S=4 catches it.
 */
export const W112_SUBDIVISION: number = 4;
/**
 * Ring border exclusion: a sample only counts when its lattice distance
 * to the patch boundary (in tessellation steps) is strictly greater than
 * this. Samples at distance <= W112_RING_STEPS are the outer ring in which
 * intentional embeds/seals are carried (P-A rule). Ring steps are
 * tessellation-step units, so scaling subdivision x2 (S2->S4) requires
 * ring 1->2 to preserve the same world-space exclusion band.
 */
export const W112_RING_STEPS: number = 2;

type V3 = [number, number, number];
interface OrientedPlane { n: V3; d: number }

interface CoarsePatch {
  samples: Float32Array; // lattice verts + unique edge midpoints + triangle centroids
  sampleRing: Float32Array; // per-sample lattice distance (steps) to the boundary, same order as samples
  positions: Float32Array; // lattice verts (segment endpoints)
  edges: Uint32Array; // flat vertex-index pairs (unique tessellation edges)
  edgeBBox: Float32Array; // per-edge AABB [minX,minY,minZ,maxX,maxY,maxZ], 6 floats per edge (segment-fallback gate)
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
  const tess = tessellatePatch(patch, { subdivision: W112_SUBDIVISION });
  if (!tess) return null;
  const { positions, indices, nu, nv } = tess;
  const nV = positions.length / 3;
  const nT = indices.length / 3;
  // Direct lattice edge enumeration (no Set dedupe): every tessellation
  // triangle edge is exactly one of a vertical (iu step), a horizontal
  // (iv step), or the cell diagonal (b,d) shared by the cell's two
  // triangles [a,b,d] / [b,c,d] in patchMesh.ts (a=iu*nv+iv,
  // b=(iu+1)*nv+iv, c=(iu+1)*nv+iv+1, d=iu*nv+iv+1). Emitting each class
  // once — (nu-1)*nv verticals + nu*(nv-1) horizontals +
  // (nu-1)*(nv-1) diagonals — yields the same edge SET the old
  // triangle-index Set produced (scratch-verified on representative
  // grids), with smaller-index-first orientation preserved: the diagonal
  // is stored d->b, as the old a*nV+b normalization stored it (nv >= 2
  // always), so Cyrus-Beck entry points along that orientation match.
  // Edges are emitted below in the old Set's first-appearance (triangle
  // scan) order, so midpoint scan order and segment tie-breaking — hence
  // reported `at` — are byte-identical to the Set version, not merely
  // set-equal.
  const nE = (nu - 1) * nv + nu * (nv - 1) + (nu - 1) * (nv - 1);

  // Lattice distance to the boundary in tessellation steps (P-A):
  // dsteps = min(iu, iv, nu-1-iu, nv-1-iv); a sample counts iff
  // dsteps > W112_RING_STEPS.
  // Vertex index i decodes as iu = floor(i / nv), iv = i % nv (the
  // tessellation fills positions in iu-major order). Midpoints/centroids
  // average their endpoints' grid coords, then apply the same formula.
  const gridDist = (iu: number, iv: number) => Math.min(iu, iv, nu - 1 - iu, nv - 1 - iv);
  const vertRing = (i: number) => gridDist(Math.floor(i / nv), i % nv);

  const samples = new Float32Array((nV + nE + nT) * 3);
  const sampleRing = new Float32Array(nV + nE + nT);
  samples.set(positions);
  for (let i = 0; i < nV; i++) sampleRing[i] = vertRing(i);
  const edges = new Uint32Array(nE * 2);
  const edgeBBox = new Float32Array(nE * 6); // [minX,minY,minZ,maxX,maxY,maxZ] per edge
  let ei = 0;
  let o = nV * 3;
  let si = nV;
  // Emit one unique lattice edge + its midpoint sample. Ring coords are
  // the endpoints' grid-coord averages, passed in by the generating loop
  // (no div/mod decode of flat indices needed).
  const emitEdge = (aIdx: number, bIdx: number, ring: number) => {
    edges[ei * 2] = aIdx;
    edges[ei * 2 + 1] = bIdx;
    const ao = aIdx * 3, bo = bIdx * 3;
    const ax = positions[ao]!, ay = positions[ao + 1]!, az = positions[ao + 2]!;
    const bx = positions[bo]!, by = positions[bo + 1]!, bz = positions[bo + 2]!;
    const eb = ei * 6;
    edgeBBox[eb] = Math.min(ax, bx); edgeBBox[eb + 1] = Math.min(ay, by); edgeBBox[eb + 2] = Math.min(az, bz);
    edgeBBox[eb + 3] = Math.max(ax, bx); edgeBBox[eb + 4] = Math.max(ay, by); edgeBBox[eb + 5] = Math.max(az, bz);
    samples[o++] = (ax + bx) / 2;
    samples[o++] = (ay + by) / 2;
    samples[o++] = (az + bz) / 2;
    sampleRing[si++] = ring;
    ei++;
  };
  // Per-cell emission in first-appearance order of the old triangle scan
  // (triangles [a,b,d] then [b,c,d] per cell; Set kept only first hits):
  //   a-b vertical — first here only at iv=0 (at iv>0 the previous cell
  //     already emitted it as its c-d edge);
  //   d-b diagonal — unique to this cell, stored d->b (smaller first);
  //   a-d horizontal — first here only at iu=0 (at iu>0 the cell above
  //     already emitted it as its b-c edge);
  //   b-c horizontal — first here;
  //   d-c vertical — first here (includes the last column, iv=nv-2).
  // Totals: (nu-1) + (nu-1)*(nv-1) verticals = (nu-1)*nv, likewise
  // nu*(nv-1) horizontals, plus (nu-1)*(nv-1) diagonals.
  for (let iu = 0; iu < nu - 1; iu++) {
    for (let iv = 0; iv < nv - 1; iv++) {
      const a = iu * nv + iv, b = (iu + 1) * nv + iv, c = (iu + 1) * nv + iv + 1, d = iu * nv + iv + 1;
      if (iv === 0) emitEdge(a, b, gridDist(iu + 0.5, iv));
      emitEdge(d, b, gridDist(iu + 0.5, iv + 0.5));
      if (iu === 0) emitEdge(a, d, gridDist(iu, iv + 0.5));
      emitEdge(b, c, gridDist(iu + 1, iv + 0.5));
      emitEdge(d, c, gridDist(iu + 0.5, iv + 1));
    }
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
  return { samples, sampleRing, positions, edges, edgeBBox, nu, nv, bboxMin, bboxMax };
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
 * crossing. Ring exclusion applies here exactly as to samples: the
 * clipped interval midpoint (the point whose depth is reported) is
 * classified by its interpolated lattice distance, and candidates whose
 * midpoint sits within the ring are skipped.
 */
function findSegmentHit(coarse: CoarsePatch, planes: OrientedPlane[], brushBboxMin: V3, brushBboxMax: V3): SegmentHit | null {
  const { positions, edges, edgeBBox, nu, nv } = coarse;
  // Small-patch guard (see findPatchBrushPenetrations): no ring exclusion
  // unless both dimensions are >= 2*W112_RING_STEPS+3 (7 at ring=2).
  const applyRing = nu >= 2 * W112_RING_STEPS + 3 && nv >= 2 * W112_RING_STEPS + 3;
  // Edge-bbox gate (mirrors the sample AABB prefilter): a hit needs >1u of
  // edge inside the shrunk brush, so the edge AABB must overlap the brush
  // bbox. Expanding generously by W112_DEPTH_THRESHOLD + 1 (3u: covers the
  // 2u warn threshold plus >1u of slop over the 0.5u shrink) keeps this
  // conservative — no edge the Cyrus-Beck clip could hit is skipped.
  const expand = W112_DEPTH_THRESHOLD + 1;
  const loX = brushBboxMin[0] - expand, loY = brushBboxMin[1] - expand, loZ = brushBboxMin[2] - expand;
  const hiX = brushBboxMax[0] + expand, hiY = brushBboxMax[1] + expand, hiZ = brushBboxMax[2] + expand;
  let best: SegmentHit | null = null;
  for (let e = 0, edgeIdx = 0; e < edges.length; e += 2, edgeIdx++) {
    const eb = edgeIdx * 6;
    if (edgeBBox[eb + 3]! < loX || edgeBBox[eb]! > hiX ||
        edgeBBox[eb + 4]! < loY || edgeBBox[eb + 1]! > hiY ||
        edgeBBox[eb + 5]! < loZ || edgeBBox[eb + 2]! > hiZ) continue;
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

// Geometry derived from a Brush, cached by Brush object identity (mirrors
// the patch coarseCache above). Brushes are immutable by convention in
// this app: every geometry edit allocates a fresh Brush object, so a
// WeakMap needs no invalidation and stale entries are GC'd with the
// brush. (Mutating a Brush in place would go stale — the store never
// does that.) Only the geometry-derived fields are cached: `ref`
// (owner/label/index) is placement-specific, so collectBrushes rebuilds
// it per call — a brush re-placed at a new index/owner in another doc
// still reports its current placement. Null = skipped brush (trigger /
// all-non-drawn / <4 planes / no bbox).
type BrushGeom = Omit<BrushInfo, "ref">;
const brushGeomCache = new WeakMap<Brush, BrushGeom | null>();

function getBrushGeom(brush: Brush): BrushGeom | null {
  if (brushGeomCache.has(brush)) return brushGeomCache.get(brush) ?? null;
  let geom: BrushGeom | null = null;
  if (brush.planes.length >= 4 && !isTriggerBrush(brush) && !brush.planes.every((p) => isNonDrawnTexture(p.texture))) {
    const bb = brushBBox(brush);
    if (bb) {
      const spans = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
      geom = {
        planes: orientedPlanes(brush),
        bboxMin: bb.min,
        bboxMax: bb.max,
        halfMinSpan: Math.min(...spans) / 2,
      };
    }
  }
  brushGeomCache.set(brush, geom);
  return geom;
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
    const geom = getBrushGeom(ref.brush);
    if (!geom) continue;
    out.push({ ref, ...geom });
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
      // Small-patch guard: ring exclusion only applies when both lattice
      // dimensions are >= 2*W112_RING_STEPS+3 (7 at ring=2; reduces to the
      // old >=5 for ring=1). A lattice needs a retained sample with
      // dsteps > ring: the centre vertex has dsteps=floor((dim-1)/2) along
      // an axis, which exceeds ring iff dim >= 2*ring+3. Below that every
      // sample is within ring steps of the boundary along the short axis,
      // so applying the ring there would make the patch completely blind.
      const applyRing = coarse.nu >= 2 * W112_RING_STEPS + 3 && coarse.nv >= 2 * W112_RING_STEPS + 3;
      for (let i = 0, k = 0; i < samples.length; i += 3, k++) {
        // Ring exclusion (P-A): keep iff dsteps > W112_RING_STEPS. The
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
        const seg = findSegmentHit(coarse, brushInfo.planes, brushInfo.bboxMin, brushInfo.bboxMax);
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
