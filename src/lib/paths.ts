// Patrol-chain helpers (Phase 5): trace path_corner chains, find segments.
// Pure — the viewport renders these; writes go through the normal store actions
// (target/targetname links + origins, the same data the engine already parses).
import type { EntityInstance } from "../types/entities";

export type V3 = [number, number, number];

function originOf(e: EntityInstance): V3 | null {
  if (e.origin) return e.origin;
  const f = e.fields["origin"];
  if (typeof f === "string") {
    const p = f.trim().split(/\s+/).map(Number);
    if (p.length === 3 && p.every(Number.isFinite)) return [p[0], p[1], p[2]];
  }
  return null;
}

/** Forward walk from a targetname following `target` links (loop-guarded). */
export function chainFrom(entities: EntityInstance[], startTargetname: string): EntityInstance[] {
  const byName = new Map<string, EntityInstance>();
  for (const e of entities) {
    const tn = e.fields["targetname"];
    if (tn && !byName.has(tn)) byName.set(tn, e);
  }
  const out: EntityInstance[] = [];
  const seen = new Set<string>();
  let cur = byName.get(startTargetname) ?? null;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.push(cur);
    const next = cur.fields["target"];
    cur = (next ? byName.get(next) : undefined) ?? null;
  }
  return out;
}

/**
 * Full chain containing the given entity id: walk backwards to the head
 * (via reverse `target` lookup), then forward. Loop-guarded both ways.
 */
export function traceChain(entities: EntityInstance[], id: string): EntityInstance[] {
  const me = entities.find((e) => e.id === id);
  if (!me) return [];
  // walk back to the head
  let head = me;
  const seenBack = new Set<string>([me.id]);
  for (;;) {
    const tn = head.fields["targetname"];
    const pred = tn ? entities.find((e) => e.fields["target"] === tn && !seenBack.has(e.id)) : undefined;
    if (!pred) break;
    seenBack.add(pred.id);
    head = pred;
    if (seenBack.size > entities.length + 1) break; // paranoia
  }
  const start = head.fields["targetname"];
  if (!start) return [head];
  return chainFrom(entities, start);
}

/** Every corner chain in the map (heads first, then loop stragglers). For dbl-click insert. */
export function allChains(entities: EntityInstance[]): EntityInstance[][] {
  const corners = entities.filter((e) => e.classname === "path_corner");
  const targeted = new Set(corners.map((e) => e.fields["target"]).filter(Boolean) as string[]);
  const covered = new Set<string>();
  const out: EntityInstance[][] = [];
  for (const h of corners) {
    if (covered.has(h.id)) continue;
    const tn = h.fields["targetname"];
    if (tn && targeted.has(tn)) continue; // not a head — reached from its head
    const ch = tn ? chainFrom(entities, tn) : [h];
    if (ch.length) {
      for (const c of ch) covered.add(c.id);
      out.push(ch);
    } else {
      covered.add(h.id);
    }
  }
  for (const c of corners) {
    if (covered.has(c.id)) continue;
    const ch = traceChain(entities, c.id);
    for (const m of ch) covered.add(m.id);
    if (ch.length) out.push(ch);
  }
  return out;
}

/** Origins of a chain (anchorless entities become nulls — callers filter). */
export function chainPoints(chain: EntityInstance[]): (V3 | null)[] {
  return chain.map((e) => originOf(e));
}

export interface SegmentHit {
  index: number; // segment start index: points[index] -> points[index + 1]
  point: V3; // closest point on the segment
  dist: number;
}

function distToSegment(p: V3, a: V3, b: V3): { point: V3; dist: number } {
  const ab: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  let t = 0;
  if (len2 > 1e-9) {
    t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / len2;
    t = Math.max(0, Math.min(1, t));
  }
  const point: V3 = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
  return { point, dist: Math.hypot(p[0] - point[0], p[1] - point[1], p[2] - point[2]) };
}

/** Nearest chain segment to a point (skips anchorless nodes). Null when no segment. */
export function nearestSegment(points: (V3 | null)[], p: V3): SegmentHit | null {
  let best: SegmentHit | null = null;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    if (!a || !b) continue;
    const { point, dist } = distToSegment(p, a, b);
    if (!best || dist < best.dist) best = { index: i, point, dist };
  }
  return best;
}
