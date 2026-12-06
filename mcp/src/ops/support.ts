// Read-only support scan: which gameplay-relevant things float over a hole.
// Three categories, same physics: sample a point, look straight down for the
// highest world top face (+z outward) containing the XY. Statuses: ok (drop
// within allowance), far (supported but beyond it), unsupported (no surface
// below at all), buried (a surface sits above the point — embedded base).
//   stands: spawns (info_player_siegeteam/start/deathmatch) + NPC_* markers.
//     Intermission cameras, lights, objectives, holograms float by design.
//   volumes: trigger_* brush entities, sampled at bottom center + corners.
//   brushes: world-brush bottom centers above the dominant walkable plane.
//     Ground slabs, foundations, and embedded bases are exempt by
//     construction. Known limitation: spanning structures (ceilings, lintels)
//     rest on edges rather than bottoms and may read as far.
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import { orientedPlanes, facePolygon } from "../../../src/lib/paint";
import type { Brush } from "../../../src/types/entities";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";

export interface SupportScanArgs {
  drop?: number;
  region?: { min: V3; max: V3 };
  limit?: number;
}

interface TopFace {
  poly: [number, number][];
  z: number;
  brush: number;
}

interface Support {
  z: number;
  brush: number;
}

function pointInPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    // On-edge (either orientation) counts as inside — check before the
    // horizontal-edge skip below so boundary points are never missed.
    const d = (y - yi) * (xj - xi) - (x - xi) * (yj - yi);
    if (Math.abs(d) < 1e-9 &&
      x >= Math.min(xi, xj) - 1e-9 && x <= Math.max(xi, xj) + 1e-9 &&
      y >= Math.min(yi, yj) - 1e-9 && y <= Math.max(yi, yj) + 1e-9) {
      return true;
    }
    if (yi === yj) continue;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface WalkTop {
  poly: [number, number][];
  z: number;
  brush: number;
  area: number;
}

function polyArea2(poly: [number, number][]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  }
  return Math.abs(s) / 2;
}

/** Walkable top faces: outward +z, non-system, with 2D polygon + area. */
export function walkTops(brushes: Brush[]): WalkTop[] {
  const tops: WalkTop[] = [];
  brushes.forEach((b, bi) => {
    const planes = orientedPlanes(b) as { n: V3; d: number }[];
    b.planes.forEach((p, pi) => {
      if (planes[pi].n[2] < 0.999) return;
      if (p.texture.startsWith("system/")) return;
      const poly3 = facePolygon(b, pi);
      if (!poly3 || poly3.length < 3) return;
      const poly = poly3.map((v) => [v[0], v[1]] as [number, number]);
      tops.push({ poly, z: poly3[0][2], brush: bi, area: polyArea2(poly) });
    });
  });
  return tops;
}

export { pointInPoly as inPoly2D };

function collectTops(brushes: Brush[]): TopFace[] {
  return walkTops(brushes).map((t) => ({ poly: t.poly, z: t.z, brush: t.brush }));
}

function findSupport(tops: TopFace[], x: number, y: number, maxZ: number): Support | null {
  let best: Support | null = null;
  for (const t of tops) {
    if (t.z > maxZ + 1) continue;
    if (!pointInPoly(x, y, t.poly)) continue;
    if (!best || t.z > best.z) best = { z: t.z, brush: t.brush };
  }
  return best;
}

function topAbove(tops: TopFace[], x: number, y: number, minZ: number): boolean {
  return tops.some((t) => t.z > minZ + 1 && pointInPoly(x, y, t.poly));
}

export type SupportStatus = "far" | "unsupported" | "buried";

export interface SupportIssue {
  kind: "stand" | "volume" | "brush";
  id: string;
  classname: string;
  at: V3;
  supportZ: number | null;
  drop: number | null;
  supportBrush: number | null;
  status: SupportStatus;
  detail: string;
}

const STAND_CLASS = /^(info_player_siegeteam\d|info_player_start|info_player_deathmatch|NPC_)/;

export function supportScanOp(proj: LoadedProject, a: SupportScanArgs): Record<string, unknown> {
  const maxDrop = a.drop ?? 64;
  if (!Number.isFinite(maxDrop) || maxDrop < 0 || maxDrop > 100000) {
    throw new CodedError("USAGE", `--drop must be 0..100000 (got ${a.drop})`);
  }
  if (a.region) {
    const { min, max } = a.region;
    if (!(min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2])) {
      throw new CodedError("USAGE", "--region min must be below max in every axis");
    }
    for (const v of [...min, ...max]) {
      if (!Number.isFinite(v)) throw new CodedError("USAGE", "--region must be six finite numbers");
    }
  }
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  normalizeEditorArrays(proj.file);
  const brushes = proj.file.mapDoc.worldBrushes;
  const tops = collectTops(brushes);
  const inRegion = (p: V3): boolean => {
    if (!a.region) return true;
    const { min, max } = a.region;
    return p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1] && p[2] >= min[2] && p[2] <= max[2];
  };

  const issues: SupportIssue[] = [];
  let stands = 0, volumes = 0, brushSamples = 0, ok = 0;
  const counts = { far: 0, unsupported: 0, buried: 0 };
  const push = (issue: SupportIssue) => {
    counts[issue.status]++;
    if (issues.length < limit) issues.push(issue);
  };

  // Stands: spawns + NPC markers.
  for (const e of proj.file.mapDoc.entities) {
    if (!STAND_CLASS.test(e.classname)) continue;
    const o: V3 = e.origin ?? [0, 0, 0];
    if (!inRegion(o)) continue;
    stands++;
    const sup = findSupport(tops, o[0], o[1], o[2]);
    if (sup) {
      const drop = Math.round((o[2] - sup.z) * 10) / 10;
      if (drop <= maxDrop) {
        ok++;
      } else {
        push({
          kind: "stand", id: e.id, classname: e.classname, at: [...o] as V3,
          supportZ: Math.round(sup.z * 10) / 10, drop, supportBrush: sup.brush,
          status: "far", detail: `floats ${drop}u above brush #${sup.brush} (allowance ${maxDrop}u)`,
        });
      }
    } else if (topAbove(tops, o[0], o[1], o[2])) {
      push({
        kind: "stand", id: e.id, classname: e.classname, at: [...o] as V3,
        supportZ: null, drop: null, supportBrush: null,
        status: "buried", detail: "origin inside or below solid geometry",
      });
    } else {
      push({
        kind: "stand", id: e.id, classname: e.classname, at: [...o] as V3,
        supportZ: null, drop: null, supportBrush: null,
        status: "unsupported", detail: "no walkable surface below (hole?)",
      });
    }
  }

  // Volumes: trigger_* brush entities, bottom center + corners.
  for (const e of proj.file.mapDoc.entities) {
    if (!/^trigger_/.test(e.classname) || !e.brushes?.length) continue;
    const bb = (() => {
      let lo: V3 | null = null, hi: V3 | null = null;
      for (const b of e.brushes!) {
        const q = brushBBox(b);
        if (!q) continue;
        lo = lo ? [Math.min(lo[0], q.min[0]), Math.min(lo[1], q.min[1]), Math.min(lo[2], q.min[2])] : [...q.min] as V3;
        hi = hi ? [Math.max(hi[0], q.max[0]), Math.max(hi[1], q.max[1]), Math.max(hi[2], q.max[2])] : [...q.max] as V3;
      }
      return lo && hi ? { min: lo, max: hi } : null;
    })();
    if (!bb) continue;
    const pts: V3[] = [
      [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, bb.min[2]],
      [bb.min[0], bb.min[1], bb.min[2]],
      [bb.min[0], bb.max[1], bb.min[2]],
      [bb.max[0], bb.min[1], bb.min[2]],
      [bb.max[0], bb.max[1], bb.min[2]],
    ];
    if (!pts.some(inRegion)) continue;
    volumes++;
    let worst: { p: V3; sup: Support | null; buried: boolean } | null = null;
    let rank = 0; // ok=0 far=1 buried=2 unsupported=3
    for (const p of pts) {
      const sup = findSupport(tops, p[0], p[1], p[2]);
      const buried = !sup && topAbove(tops, p[0], p[1], p[2]);
      const r = sup ? (p[2] - sup.z <= maxDrop ? 0 : 1) : buried ? 2 : 3;
      if (r > rank || worst === null) {
        rank = r;
        worst = { p, sup, buried };
      }
    }
    if (rank === 0) {
      ok++;
    } else if (worst && worst.sup) {
      const drop = Math.round((worst.p[2] - worst.sup.z) * 10) / 10;
      push({
        kind: "volume", id: e.id, classname: e.classname, at: [Math.round(worst.p[0] * 10) / 10, Math.round(worst.p[1] * 10) / 10, Math.round(worst.p[2] * 10) / 10] as V3,
        supportZ: Math.round(worst.sup.z * 10) / 10, drop, supportBrush: worst.sup.brush,
        status: "far", detail: `lowest sample floats ${drop}u above brush #${worst.sup.brush} (allowance ${maxDrop}u)`,
      });
    } else if (worst && worst.buried) {
      push({
        kind: "volume", id: e.id, classname: e.classname, at: [...worst.p] as V3,
        supportZ: null, drop: null, supportBrush: null,
        status: "buried", detail: "volume bottom inside solid geometry",
      });
    } else if (worst) {
      push({
        kind: "volume", id: e.id, classname: e.classname, at: [...worst.p] as V3,
        supportZ: null, drop: null, supportBrush: null,
        status: "unsupported", detail: "no walkable surface below part of the volume (hole?)",
      });
    }
  }

  // World brushes: bottom-center sample. Ground-plane slabs are exempt: the
  // dominant walkable level G (top-face z with the most total area, ignoring
  // the foundation shell itself — otherwise a giant pit floor would set G)
  // defines the floor you stand on — anything at or below it is
  // ground/foundation or an embedded base, not a floating structure. Only
  // bottoms above G are checked (crates on crates, trim, pillars...). Known
  // limitation: spanning structures (ceilings, lintels) rest on edges, not
  // bottoms, and may read as far — reviewable, edge-support reasoning is
  // future work.
  // Foundation first (global lowest bottom): excluded from the G vote, since
  // the map has to end somewhere and the shell is never walkable ground.
  const foundationBrushes = new Set<number>();
  {
    let minBottom = Infinity;
    const seen: { bi: number; z: number }[] = [];
    brushes.forEach((b, bi) => {
      if (b.planes.every((pl) => pl.texture.startsWith("system/"))) return;
      const bb = brushBBox(b);
      if (!bb) return;
      seen.push({ bi, z: bb.min[2] });
      if (bb.min[2] < minBottom) minBottom = bb.min[2];
    });
    for (const { bi, z } of seen) {
      if (z <= minBottom + 1e-4) foundationBrushes.add(bi);
    }
  }
  const areaFor = (skipFoundation: boolean): Map<number, number> => {
    const m = new Map<number, number>();
    for (const [bi, b] of brushes.entries()) {
      if (skipFoundation && foundationBrushes.has(bi)) continue;
      const planes = orientedPlanes(b) as { n: V3; d: number }[];
      b.planes.forEach((p, pi) => {
        if (planes[pi].n[2] < 0.999 || p.texture.startsWith("system/")) return;
        const poly = facePolygon(b, pi);
        if (!poly || poly.length < 3) return;
        let nx = 0, ny = 0, nz = 0;
        for (let i = 0; i < poly.length; i++) {
          const u = poly[i], v = poly[(i + 1) % poly.length];
          nx += (u[1] - v[1]) * (u[2] + v[2]);
          ny += (u[2] - v[2]) * (u[0] + v[0]);
          nz += (u[0] - v[0]) * (u[1] + v[1]);
        }
        m.set(poly[0][2], (m.get(poly[0][2]) ?? 0) + Math.hypot(nx, ny, nz) / 2);
      });
    }
    return m;
  };
  const dominantZ = (m: Map<number, number>): number => {
    let z = -Infinity, best = -1;
    for (const [zz, area] of m) {
      if (area > best) {
        best = area;
        z = zz;
      }
    }
    return z;
  };
  // Shell never votes for ground; fall back to all tops only when the shell
  // holds the only tops (e.g. the single-slab fixture).
  const openVote = areaFor(true);
  const groundZ = openVote.size > 0 ? dominantZ(openVote) : dominantZ(areaFor(false));
  // World brushes: bottom-center sample for bottoms above the dominant
  // walkable plane. Two exemptions, both structural, both silent:
  //  - at/below G: ground slabs, foundations, embedded bases;
  //  - in contact with any other world brush (touching counts): stacked,
  //    spanning, and hanging structures rest on their neighbors, so bottom
  //    support is the wrong question (ceilings, lintels, skybox lids,
  //    ceiling-hung lanterns). What remains is genuinely isolated floaters.
  const allBB: ({ min: V3; max: V3 } | null)[] = brushes.map((b) => {
    if (b.planes.every((pl) => pl.texture.startsWith("system/"))) return null;
    return brushBBox(b);
  });
  const bottoms: { bi: number; p: V3 }[] = [];
  {
    const EPS = 1e-4;
    const touches = (x: { min: V3; max: V3 }, y: { min: V3; max: V3 }): boolean =>
      x.min[0] <= y.max[0] + EPS && x.max[0] + EPS >= y.min[0] &&
      x.min[1] <= y.max[1] + EPS && x.max[1] + EPS >= y.min[1] &&
      x.min[2] <= y.max[2] + EPS && x.max[2] + EPS >= y.min[2];
    brushes.forEach((_b, bi) => {
      const bb = allBB[bi];
      if (!bb) return;
      if (bb.min[2] <= groundZ + 1) return; // ground plane / embedded base
      if (allBB.some((o, oi) => oi !== bi && o !== null && touches(bb, o))) return; // connected structure
      bottoms.push({ bi, p: [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, bb.min[2]] });
    });
  }
  for (const { bi, p } of bottoms) {
    if (!inRegion(p)) continue;
    brushSamples++;
    const sup = findSupport(tops, p[0], p[1], p[2]);
    if (sup) {
      const drop = Math.round((p[2] - sup.z) * 10) / 10;
      if (drop <= maxDrop) {
        ok++;
      } else {
        push({
          kind: "brush", id: `#${bi}`, classname: "world brush",
          at: [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(p[2] * 10) / 10] as V3,
          supportZ: Math.round(sup.z * 10) / 10, drop, supportBrush: sup.brush,
          status: "far", detail: `bottom floats ${drop}u above brush #${sup.brush} (allowance ${maxDrop}u)`,
        });
      }
    } else {
      push({
        kind: "brush", id: `#${bi}`, classname: "world brush",
        at: [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(p[2] * 10) / 10] as V3,
        supportZ: null, drop: null, supportBrush: null,
        status: "unsupported", detail: "bottom over void (floating structure?)",
      });
    }
  }

  const totalIssues = counts.far + counts.unsupported + counts.buried;
  return {
    kind: "support-scan",
    drop: maxDrop,
    checked: { stands, volumes, brushes: brushSamples },
    ok,
    issues: totalIssues,
    counts,
    truncated: issues.length < totalIssues,
    findings: issues,
  };
}
