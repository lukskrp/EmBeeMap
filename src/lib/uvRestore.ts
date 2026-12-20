// Import-time UV restoration for decompiled (.bsp-converted) maps.
//
// convert re-derives texdefs by inverting baked drawVert STs assuming a
// hardcoded 64px texture (lab emission LAW, 261/261 faces: visible faces
// emit dec.scale = src.scale·IMG/64, dec.off = (src.off mod IMG)·64/IMG,
// rotation exact; hidden faces collapse to (0,0,0,0.25,0.25)). The editor
// knows the true IMG per texture, so the inversion is exact for visible
// faces. Every restoration is verified by forward-baking the candidate
// texdef and comparing against the BSP's baked STs (residual gate) —
// failures keep convert values and flag, never write unverified numbers.
// Offsets restore exactly modulo IMG (appearance-exact under wrap; the
// baked STs cannot distinguish off + k·IMG — fundamental, lab spike).
// See EmbeeMap-BSP-Lab spec v0.8 + F:\tmp\uvfit\VERDICT.md (T_RES rule).
// Entity-origin track: convert TRANSLATES entity-brush dec geometry by
// +origin and distorts dec offsets (VERDICT §4), while BSP verts/STs stay
// absolute. Those planes get a least-squares refit candidate computed
// directly from baked STs, still behind the same forward-verification gate.
import type { BrushPlane, MapDoc, UvFailReason, UvRestoreProvenance } from "../types/entities";
import type { BspSurfaceUv } from "./bsp";
import type { ImageSize } from "./imageSize";

export interface UvRestoreReport extends UvRestoreProvenance {
  skippedTool: number;
  hidden: number;
  degenerateSurfaces: number;
  orphanSurfaces: number;
  /** Entity-origin planes recovered by ST-direct refit (second candidate). */
  refitted: number;
}

/** Canonical shader key: lowercase, one leading `textures/` stripped. */
export function normShaderKey(tex: string): string {
  return tex.replace(/\\/g, "/").toLowerCase().replace(/^textures\//, "");
}

function isToolTexture(tex: string): boolean {
  const k = normShaderKey(tex);
  return k === "noshader" || k.startsWith("system/") || k.startsWith("common/") || k.includes("caulk") || k.includes("nodraw");
}

type V3 = [number, number, number];

function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a: V3, b: V3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

// q3map2 TextureAxisFromPlane baseaxes (normal, xv, yv) — copied from the
// lab refit spike (fit2.mjs), which copies upstream exactly.
const BASEAXIS: [V3, V3, V3][] = [
  [[0, 0, 1], [1, 0, 0], [0, -1, 0]],
  [[0, 0, -1], [1, 0, 0], [0, -1, 0]],
  [[1, 0, 0], [0, 1, 0], [0, 0, -1]],
  [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
];

interface AxisFrame { xv: V3; yv: V3; sv: number; tv: number; }

function textureAxisFromPlane(n: V3): AxisFrame {
  let best = 0, bestaxis = 0;
  for (let i = 0; i < 6; i++) {
    const ax = BASEAXIS[i]![0];
    const d = dot(n, ax);
    if (d > best + 0.0001) { best = d; bestaxis = i; }
  }
  const xv = BASEAXIS[bestaxis]![1], yv = BASEAXIS[bestaxis]![2];
  const sv = xv[0] !== 0 ? 0 : xv[1] !== 0 ? 1 : 2;
  const tv = yv[0] !== 0 ? 0 : yv[1] !== 0 ? 1 : 2;
  return { xv, yv, sv, tv };
}

interface PreparedSurface {
  surf: BspSurfaceUv;
  n: V3;
  d: number;
  key: string;
  axis: number;
  /** Window AABB — rejects coplanar neighbours sharing the plane but not the face. */
  min: V3;
  max: V3;
}

interface PlaneMatch {
  plane: BrushPlane;
  candidates: PreparedSurface[];
  tool: boolean;
  /** Entity-brush planes may be translated by +origin in convert output. */
  entityBrush: boolean;
  /** BSP surfaces matching this plane after undoing the +origin translation. */
  shifted: PreparedSurface[];
}

function dominantAxis(n: V3): number {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  return ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
}

/** Pair dec planes with BSP surfaces (geometry + shader, tolerances per lab fit2). */
function matchPlanes(doc: MapDoc, surfaces: BspSurfaceUv[]): { matches: PlaneMatch[]; degenerateSurfaces: number } {
  const buckets = new Map<string, Map<number, PreparedSurface[]>>();
  const allPreps: PreparedSurface[] = [];
  let degenerateSurfaces = 0;
  for (const surf of surfaces) {
    if (surf.type !== 1) continue;
    const key = normShaderKey(surf.shaderName);
    if (!surf.meanNormal || !key) { degenerateSurfaces++; continue; }
    const n = surf.meanNormal;
    const p0: V3 = [surf.positions[0] ?? 0, surf.positions[1] ?? 0, surf.positions[2] ?? 0];
    const prep: PreparedSurface = { surf, n, d: dot(n, p0), key, axis: dominantAxis(n), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (let i = 0; i + 2 < surf.positions.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        const v = surf.positions[i + a]!;
        if (v < prep.min[a]!) prep.min[a] = v;
        if (v > prep.max[a]!) prep.max[a] = v;
      }
    }
    let byAxis = buckets.get(key);
    if (!byAxis) { byAxis = new Map(); buckets.set(key, byAxis); }
    const list = byAxis.get(prep.axis) ?? [];
    list.push(prep);
    byAxis.set(prep.axis, list);
    allPreps.push(prep);
  }

  const matches: PlaneMatch[] = [];
  // Convert translates entity-brush dec geometry by +origin and distorts
  // dec offsets (lab VERDICT §4), leaving BSP verts/STs absolute. Recover
  // the translation from centroids, then require the same plane/extent
  // checks as the normal path before trusting a shifted candidate.
  const findShifted = (plane: BrushPlane, nd: V3, dd: number, key: string, pool: PreparedSurface[]): PreparedSurface[] => {
    const pts = [plane.p1, plane.p2, plane.p3];
    const out: PreparedSurface[] = [];
    for (const prep of pool) {
      if (prep.key !== key || Math.abs(dot(prep.n, nd)) <= 0.999) continue;
      const n = prep.surf.numVerts;
      if (!n) continue;
      // A plane triplet is 3 of the face's corners — centroids don't
      // coincide. Derive the translation from corner-to-corner pairs.
      const decMin: V3 = [Infinity, Infinity, Infinity];
      const decMax: V3 = [-Infinity, -Infinity, -Infinity];
      for (const p of pts) for (let a = 0; a < 3; a++) {
        if (p[a] < decMin[a]!) decMin[a] = p[a]!;
        if (p[a] > decMax[a]!) decMax[a] = p[a]!;
      }
      let found = false;
      for (const p0 of pts) {
        for (let i = 0; i < n && !found; i++) {
          const q0: V3 = [prep.surf.positions[i * 3]!, prep.surf.positions[i * 3 + 1]!, prep.surf.positions[i * 3 + 2]!];
          const T: V3 = [q0[0] - p0[0], q0[1] - p0[1], q0[2] - p0[2]];
          if (Math.abs(dot(prep.n, [pts[0][0] + T[0], pts[0][1] + T[1], pts[0][2] + T[2]] as V3) - prep.d) > 0.1) continue;
          let ok = true;
          // Symmetric extent test (R6 harness finding): a small entity brush
          // must NOT match a larger world surface that merely contains its
          // triplet points. The surface window (shifted back by -T) has to
          // fit inside the dec triplet's bbox too — same-sized faces only.
          for (let a = 0; a < 3; a++) {
            if (prep.min[a]! - T[a] < decMin[a]! - 0.1 || prep.max[a]! - T[a] > decMax[a]! + 0.1) { ok = false; break; }
          }
          if (!ok) continue;
          for (const p of pts) {
            const q: V3 = [p[0] + T[0], p[1] + T[1], p[2] + T[2]];
            if (Math.abs(dot(prep.n, q) - prep.d) > 0.1) { ok = false; break; }
            for (let a = 0; a < 3; a++) if (q[a] < prep.min[a]! - 0.1 || q[a] > prep.max[a]! + 0.1) { ok = false; break; }
            if (!ok) break;
          }
          if (!ok) continue;
          const pos = prep.surf.positions;
          for (let k = 0; k + 2 < pos.length; k += 3) {
            const q: V3 = [pos[k]! - T[0], pos[k + 1]! - T[1], pos[k + 2]! - T[2]];
            if (Math.abs(dot(nd, q) - dd) > 0.1) { ok = false; break; }
          }
          if (ok) { found = true; out.push(prep); }
        }
        if (found) break;
      }
    }
    return out;
  };

  const consider = (plane: BrushPlane, entityBrush = false) => {
    if (isToolTexture(plane.texture)) {
      matches.push({ plane, candidates: [], tool: true, entityBrush, shifted: [] });
      return;
    }
    const cr = cross(sub(plane.p2, plane.p1), sub(plane.p3, plane.p1));
    const len = Math.hypot(cr[0], cr[1], cr[2]);
    if (!(len > 0) || !Number.isFinite(len)) return; // degenerate triplet: untouched
    const nd: V3 = [cr[0] / len, cr[1] / len, cr[2] / len];
    const dd = dot(nd, plane.p1);
    const key = normShaderKey(plane.texture);
    const bucket = buckets.get(key)?.get(dominantAxis(nd)) ?? [];
    const candidates: PreparedSurface[] = [];
    for (const prep of bucket) {
      if (Math.abs(dot(prep.n, nd)) <= 0.999) continue;
      let ok = true;
      for (const p of [plane.p1, plane.p2, plane.p3]) {
        if (Math.abs(dot(prep.n, p) - prep.d) > 0.1) { ok = false; break; }
        // Face-extent test: coplanar neighbours (floor sides on a wall's
        // plane, ...) share the plane equation but not the face rect.
        for (let a = 0; a < 3; a++) {
          if (p[a] < prep.min[a]! - 0.1 || p[a] > prep.max[a]! + 0.1) { ok = false; break; }
        }
        if (!ok) break;
      }
      if (!ok) continue;
      const pos = prep.surf.positions;
      for (let i = 0; i + 2 < pos.length; i += 3) {
        const x: V3 = [pos[i]!, pos[i + 1]!, pos[i + 2]!];
        if (Math.abs(dot(nd, x) - dd) > 0.1) { ok = false; break; }
      }
      if (ok) candidates.push(prep);
    }
    matches.push({ plane, candidates, tool: false, entityBrush, shifted: entityBrush ? findShifted(plane, nd, dd, key, allPreps) : [] });
  };

  for (const b of doc.worldBrushes) for (const p of b.planes) consider(p);
  for (const e of doc.entities) for (const b of e.brushes ?? []) for (const p of b.planes) consider(p, true);
  return { matches, degenerateSurfaces };
}

function posMod(v: number, m: number): number {
  const r = ((v % m) + m) % m;
  return r < 1e-9 || m - r < 1e-9 ? 0 : r;
}

function ulp32(maxAbs: number): number {
  const e = Math.max(1, maxAbs);
  return Math.pow(2, Math.floor(Math.log2(e)) - 23);
}

function solve3(m: number[][], r: number[]): number[] | null {
  const d = (a: number[][]) => {
    const [x, y, z] = a;
    return x[0]! * (y[1]! * z[2]! - y[2]! * z[1]!)
      - x[1]! * (y[0]! * z[2]! - y[2]! * z[0]!)
      + x[2]! * (y[0]! * z[1]! - y[1]! * z[0]!);
  };
  const det = d(m);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return null;
  const cols = [0, 1, 2].map((c) => d(m.map((row, i) => row.map((v, j) => (j === c ? r[i]! : v)))));
  const out = cols.map((v) => v / det);
  return out.every(Number.isFinite) ? out : null;
}

interface TexCandidate { xScale: number; yScale: number; rotation: number; xOff: number; yOff: number }

/**
 * Least-squares texdef refit directly from baked STs (lab fit2 decomposition).
 * Used ONLY as a second candidate for entity-brush planes whose inversion
 * failed the forward gate — convert shifts their dec geometry by +origin
 * and distorts offsets, while BSP STs stay absolute (VERDICT §4). Never
 * applied without passing forwardVerifies afterwards.
 */
function refitTexdef(prep: PreparedSurface, img: ImageSize): TexCandidate | null {
  const { surf } = prep;
  const n = surf.numVerts;
  if (n < 3 || !(img.w > 0) || !(img.h > 0)) return null;
  const frame = textureAxisFromPlane(prep.n);
  const a = frame.sv, b = frame.tv;
  const P: V3[] = [];
  let ca = 0, cb = 0;
  for (let i = 0; i < n; i++) {
    const p: V3 = [surf.positions[i * 3]!, surf.positions[i * 3 + 1]!, surf.positions[i * 3 + 2]!];
    P.push(p);
    ca += p[a]! / n; cb += p[b]! / n;
  }
  const XtX = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const Xts = [0, 0, 0], Xtt = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const r = [P[i]![a]! - ca, P[i]![b]! - cb, 1];
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) XtX[x]![y] = XtX[x]![y]! + r[x]! * r[y]!;
    for (let x = 0; x < 3; x++) { Xts[x] = Xts[x]! + r[x]! * surf.sts[i * 2]!; Xtt[x] = Xtt[x]! + r[x]! * surf.sts[i * 2 + 1]!; }
  }
  const cs = solve3(XtX, Xts), ct = solve3(XtX, Xtt);
  if (!cs || !ct) return null;
  const A = cs[0]!, B = cs[1]!, Cc = cs[2]! - cs[0]! * ca - cs[1]! * cb;
  const D = ct[0]!, E = ct[1]!, F = ct[2]! - ct[0]! * ca - ct[1]! * cb;
  if (![A, B, Cc, D, E, F].every(Number.isFinite)) return null;
  const xvs = frame.xv[a]!, yvs = frame.yv[b]!;
  const thS = Math.atan2(B * xvs, A * xvs);
  const thT = Math.atan2(-D * yvs, E * yvs);
  const shear = Math.abs(thS - thT);
  if (shear > 1e-6) return null;
  const rowS = Math.hypot(A, B), rowT = Math.hypot(D, E);
  if (!(rowS > 0) || !(rowT > 0)) return null;
  if ((A * E - B * D) * xvs * yvs < 0) return null; // mirror
  const xs = 1 / (img.w * rowS), ys = 1 / (img.h * rowT);
  let rawSMin = Infinity, rawSMax = -Infinity, rawTMin = Infinity, rawTMax = -Infinity;
  for (const p of P) {
    const rs = A * p[a]! + B * p[b]!, rt = D * p[a]! + E * p[b]!;
    rawSMin = Math.min(rawSMin, rs); rawSMax = Math.max(rawSMax, rs);
    rawTMin = Math.min(rawTMin, rt); rawTMax = Math.max(rawTMax, rt);
  }
  const Bs = Math.floor((rawSMin + rawSMax) / 2), Bt = Math.floor((rawTMin + rawTMax) / 2);
  const cand: TexCandidate = {
    xScale: xs, yScale: ys, rotation: ((thS + thT) / 2) * 180 / Math.PI,
    xOff: posMod((Cc + Bs) * img.w, img.w),
    yOff: posMod((F + Bt) * img.h, img.h),
  };
  return [cand.xScale, cand.yScale, cand.rotation, cand.xOff, cand.yOff].every(Number.isFinite) ? cand : null;
}

/** Forward-bake a candidate texdef over a surface window; true iff it re-bakes to the baked STs. */
function forwardVerifies(cand: { xScale: number; yScale: number; rotation: number; xOff: number; yOff: number }, prep: PreparedSurface, img: ImageSize): boolean {
  const { surf } = prep;
  const frame = textureAxisFromPlane(prep.n);
  const theta = (cand.rotation * Math.PI) / 180;
  const cos = Math.cos(theta), sin = Math.sin(theta);
  // Forward matrix in (sv,tv) index coords, derived by inverting fit2's
  // decomposition (thS=atan2(B·xvs,A·xvs)=θ, thT=atan2(−D·yvs,E·yvs)=θ,
  // row norms 1/(scale·IMG)) — empirically pinned against synth ground truth.
  const rS = 1 / (cand.xScale * img.w), rT = 1 / (cand.yScale * img.h);
  const A = frame.xv[frame.sv]! * cos * rS;
  const B = frame.xv[frame.sv]! * sin * rS;
  const D = -frame.yv[frame.tv]! * sin * rT;
  const E = frame.yv[frame.tv]! * cos * rT;
  const nv = surf.numVerts;
  const rawS = new Float64Array(nv), rawT = new Float64Array(nv);
  let minS = Infinity, maxS = -Infinity, minT = Infinity, maxT = -Infinity;
  let maxAbsS = 0, maxAbsT = 0;
  for (let i = 0; i < nv; i++) {
    const P: V3 = [surf.positions[i * 3]!, surf.positions[i * 3 + 1]!, surf.positions[i * 3 + 2]!];
    const rs = A * P[frame.sv]! + B * P[frame.tv]! + cand.xOff / img.w;
    const rt = D * P[frame.sv]! + E * P[frame.tv]! + cand.yOff / img.h;
    rawS[i] = rs; rawT[i] = rt;
    if (rs < minS) minS = rs; if (rs > maxS) maxS = rs;
    if (rt < minT) minT = rt; if (rt > maxT) maxT = rt;
    const bs = Math.abs(surf.sts[i * 2]!), bt = Math.abs(surf.sts[i * 2 + 1]!);
    if (bs > maxAbsS) maxAbsS = bs;
    if (bt > maxAbsT) maxAbsT = bt;
  }
  const Bs = Math.floor((minS + maxS) / 2), Bt = Math.floor((minT + maxT) / 2);
  const axisPass = (raw: Float64Array, bakedOff: number, imgAxis: number, maxAbs: number): boolean => {
    const deltas: number[] = [];
    for (let i = 0; i < nv; i++) deltas.push(raw[i]! - surf.sts[i * 2 + bakedOff]!);
    const sorted = [...deltas].sort((a, b) => a - b);
    const k = Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0);
    const tol = Math.max(1e-3, 8 * imgAxis * ulp32(maxAbs));
    return deltas.every((d) => Math.abs(d - k) * imgAxis <= tol);
  };
  // Bias was included in the raw range above via floor((min+max)/2) on raws
  // that already carry offsets; subtract it before comparing (design §3):
  // pred = raw - B, and the integer-alignment absorbs any residual repeat
  // count, so compare (raw - B) deltas directly.
  const shiftedS = new Float64Array(nv), shiftedT = new Float64Array(nv);
  for (let i = 0; i < nv; i++) { shiftedS[i] = rawS[i]! - Bs; shiftedT[i] = rawT[i]! - Bt; }
  return axisPass(shiftedS, 0, img.w, maxAbsS) && axisPass(shiftedT, 1, img.h, maxAbsT);
}

function applyWithMatches(doc: MapDoc, matches: PlaneMatch[], texSize: Map<string, ImageSize>, degenerateSurfaces: number, surfaces: BspSurfaceUv[]): { notes: string[]; report: UvRestoreReport } {
  const report: UvRestoreReport = {
    restored: 0, failed: 0, reasons: {}, skippedTool: 0, hidden: 0,
    degenerateSurfaces, orphanSurfaces: 0, refitted: 0,
  };
  const fail = (r: UvFailReason) => {
    report.failed++;
    report.reasons[r] = (report.reasons[r] ?? 0) + 1;
  };
  const matchedIdx = new Set<number>();
  for (const m of matches) {
    if (m.tool) { report.skippedTool++; continue; }
    if (m.candidates.length === 0 && m.shifted.length === 0) { report.hidden++; continue; }
    for (const c of m.candidates) matchedIdx.add(c.surf.index);
    const p = m.plane;
    const img = texSize.get(normShaderKey(p.texture));
    if (!img) { fail("UNKNOWN_TEXSIZE"); continue; }
    const cand = {
      xScale: (p.xScale * 64) / img.w,
      yScale: (p.yScale * 64) / img.h,
      rotation: p.rotation,
      xOff: posMod((p.xOff * img.w) / 64, img.w),
      yOff: posMod((p.yOff * img.h) / 64, img.h),
    };
    const sane = [cand.xScale, cand.yScale, cand.rotation, cand.xOff, cand.yOff].every(Number.isFinite)
      && cand.xScale > 0 && cand.yScale > 0 && cand.xScale <= 1e6 && cand.yScale <= 1e6;
    if (!sane) { fail("BAD_TEXDEF"); continue; }
    let applied: TexCandidate | null = null;
    if (m.candidates.some((prep) => forwardVerifies(cand, prep, img))) applied = cand;
    else if (m.entityBrush && m.shifted.length) {
      // Entity-origin fallback: convert displaced this plane's geometry and
      // offsets; refit straight from baked STs (absolute BSP coords), still
      // behind the very same forward gate. No gate weakening.
      for (const prep of m.shifted) {
        const fit = refitTexdef(prep, img);
        if (fit && forwardVerifies(fit, prep, img)) {
          applied = fit;
          matchedIdx.add(prep.surf.index);
          report.refitted++;
          break;
        }
      }
    }
    if (!applied) { fail("RESIDUAL"); continue; }
    p.xScale = applied.xScale; p.yScale = applied.yScale;
    p.xOff = applied.xOff; p.yOff = applied.yOff;
    p.rotation = applied.rotation;
    report.restored++;
  }
  const type1Total = surfaces.filter((s) => s.type === 1).length;
  report.orphanSurfaces = Math.max(0, type1Total - degenerateSurfaces - matchedIdx.size);
  doc.uvRestore = { restored: report.restored, failed: report.failed, reasons: { ...report.reasons } };

  const notes: string[] = [];
  if (report.restored > 0) notes.push(`restored UVs on ${report.restored} face${report.restored === 1 ? "" : "s"}`);
  if (report.refitted > 0) notes.push(`refitted ${report.refitted} entity-origin face${report.refitted === 1 ? "" : "s"} from baked STs`);
  if (report.failed > 0) {
    const parts: string[] = [];
    for (const r of ["UNKNOWN_TEXSIZE", "RESIDUAL", "BAD_TEXDEF"] as UvFailReason[]) {
      const n = report.reasons[r];
      if (n) parts.push(`${r} ${n}`);
    }
    notes.push(`kept convert UVs on ${report.failed} visible face${report.failed === 1 ? "" : "s"} (${parts.join(", ")})`);
  }
  return { notes, report };
}

/** Synchronous core: restore using a pre-resolved texture-size map (canonical keys). */
export function applyUvRestore(doc: MapDoc, surfaces: BspSurfaceUv[], texSize: Map<string, ImageSize>): { notes: string[]; report: UvRestoreReport } {
  const { matches, degenerateSurfaces } = matchPlanes(doc, surfaces);
  return applyWithMatches(doc, matches, texSize, degenerateSurfaces, surfaces);
}

/**
 * Async wrapper: match first, resolve sizes only for matched shader keys,
 * then apply. `resolveSize` receives canonical (prefix-less lowercase)
 * keys. Never throws by contract of the caller — App wraps in try/catch
 * so restoration can never block an import.
 */
export async function restoreImportedUvs(
  doc: MapDoc,
  surfaces: BspSurfaceUv[],
  resolveSize: (canonKey: string) => Promise<ImageSize | null>,
): Promise<{ notes: string[]; report: UvRestoreReport }> {
  const { matches, degenerateSurfaces } = matchPlanes(doc, surfaces);
  const keys = new Set<string>();
  for (const m of matches) {
    if (!m.tool && (m.candidates.length > 0 || m.shifted.length > 0)) keys.add(normShaderKey(m.plane.texture));
  }
  const texSize = new Map<string, ImageSize>();
  await Promise.all([...keys].map(async (k) => {
    const sz = await resolveSize(k);
    if (sz) texSize.set(k, sz);
  }));
  return applyWithMatches(doc, matches, texSize, degenerateSurfaces, surfaces);
}
