// Read-only project diff: what changed between two project files, for
// reviewing agent iterations without rereading whole maps.
// Brushes have no stable ids (indices shift on edit), so they are matched by
// content: exact plane-set signature first (unchanged), then normalized
// geometry (position-independent) to tell moved / repainted / moved+
// repainted apart from true creates and deletes. Entities carry stable ids
// and diff by id, including field-level changes. Siege blocks and worldspawn
// diff shallowly by key.
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import type { Brush, BrushPlane } from "../../../src/types/entities";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";

export interface DiffArgs {
  limit?: number;
}

interface BrushRec {
  brush: Brush;
  bb: { min: V3; max: V3 } | null;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

function planeSig(p: BrushPlane, origin: V3 | null): string {
  const pt = (v: [number, number, number]): [number, number, number] =>
    origin ? [r3(v[0] - origin[0]), r3(v[1] - origin[1]), r3(v[2] - origin[2])] : [r3(v[0]), r3(v[1]), r3(v[2])];
  return JSON.stringify([
    pt(p.p1), pt(p.p2), pt(p.p3),
    origin ? "-" : p.texture,
    p.xOff, p.yOff, p.rotation, p.xScale, p.yScale,
  ]);
}

function sigFull(b: Brush): string {
  return b.planes.map((p) => planeSig(p, null)).sort().join("|");
}

function sigGeo(b: Brush, bb: { min: V3; max: V3 } | null): string {
  const o = bb ? bb.min : null;
  return b.planes.map((p) => planeSig(p, o)).sort().join("|");
}

function sameBBox(x: { min: V3; max: V3 } | null, y: { min: V3; max: V3 } | null): boolean {
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(x.min[i] - y.min[i]) > 1e-4 || Math.abs(x.max[i] - y.max[i]) > 1e-4) return false;
  }
  return true;
}

function center(bb: { min: V3; max: V3 }): V3 {
  return [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
}

function texSet(b: Brush): string[] {
  return [...new Set(b.planes.map((p) => p.texture))].sort();
}

function census(brushes: Brush[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const b of brushes) for (const p of b.planes) c[p.texture] = (c[p.texture] ?? 0) + 1;
  return c;
}

export function projectDiffOp(before: LoadedProject, after: LoadedProject, a: DiffArgs): Record<string, unknown> {
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  const bb = (b: Brush): BrushRec => ({ brush: b, bb: brushBBox(b) });
  const bbA = before.file.mapDoc.worldBrushes.map(bb);
  const bbB = after.file.mapDoc.worldBrushes.map(bb);

  // Exact multiset match → unchanged.
  const countA = new Map<string, number[]>();
  bbA.forEach((r, i) => {
    const k = sigFull(r.brush);
    const l = countA.get(k) ?? [];
    l.push(i);
    countA.set(k, l);
  });
  const remA: number[] = [];
  const remB: number[] = [];
  {
    const countB = new Map<string, number[]>();
    bbB.forEach((r, i) => {
      const k = sigFull(r.brush);
      const l = countB.get(k) ?? [];
      l.push(i);
      countB.set(k, l);
    });
    for (const [k, la] of countA) {
      const lb = countB.get(k) ?? [];
      const n = Math.min(la.length, lb.length);
      for (let i = n; i < la.length; i++) remA.push(la[i]);
      const rest = lb.slice(n);
      if (rest.length) countB.set(k, rest);
      else countB.delete(k);
    }
    for (const lb of countB.values()) remB.push(...lb);
  }
  const unchanged = before.file.mapDoc.worldBrushes.length - remA.length;

  // Pair leftovers by position-independent geometry.
  const geoB = new Map<string, number[]>();
  for (const i of remB) {
    const k = sigGeo(bbB[i].brush, bbB[i].bb);
    const l = geoB.get(k) ?? [];
    l.push(i);
    geoB.set(k, l);
  }
  const moved: { fromBBox: { min: V3; max: V3 } | null; toBBox: { min: V3; max: V3 } | null; by: V3; texturesChanged: { from: string[]; to: string[] } | null }[] = [];
  const repainted: { brush: { min: V3; max: V3 } | null; from: string[]; to: string[] }[] = [];
  const created: ({ min: V3; max: V3 } | null)[] = [];
  const deleted: ({ min: V3; max: V3 } | null)[] = [];
  const usedB = new Set<number>();
  for (const i of remA) {
    const k = sigGeo(bbA[i].brush, bbA[i].bb);
    const cands = (geoB.get(k) ?? []).filter((j) => !usedB.has(j));
    if (cands.length === 0) {
      deleted.push(bbA[i].bb ? { ...bbA[i].bb } : null);
      continue;
    }
    // Prefer the candidate at the same spot (pure repaint) over a move.
    let j = cands.find((jj) => sameBBox(bbA[i].bb, bbB[jj].bb)) ?? cands[0];
    usedB.add(j);
    const tA = texSet(bbA[i].brush);
    const tB = texSet(bbB[j].brush);
    const texChanged = JSON.stringify(tA) !== JSON.stringify(tB);
    if (sameBBox(bbA[i].bb, bbB[j].bb)) {
      if (texChanged) repainted.push({ brush: bbA[i].bb, from: tA, to: tB });
      // Identical geometry+position but different non-texture plane fields is
      // already excluded (exact sig would have matched); treat as repainted
      // only when textures actually changed, else ignore the pair.
    } else {
      const cb = bbB[j].bb ? center(bbB[j].bb) : null;
      const ca = bbA[i].bb ? center(bbA[i].bb) : null;
      moved.push({
        fromBBox: bbA[i].bb,
        toBBox: bbB[j].bb,
        by: ca && cb ? [Math.round((cb[0] - ca[0]) * 10) / 10, Math.round((cb[1] - ca[1]) * 10) / 10, Math.round((cb[2] - ca[2]) * 10) / 10] as V3 : [0, 0, 0],
        texturesChanged: texChanged ? { from: tA, to: tB } : null,
      });
    }
  }
  for (const j of remB) {
    if (!usedB.has(j)) created.push(bbB[j].bb ? { ...bbB[j].bb } : null);
  }

  // Entities by stable id.
  const entsA = new Map(before.file.mapDoc.entities.map((e) => [e.id, e]));
  const entsB = new Map(after.file.mapDoc.entities.map((e) => [e.id, e]));
  const addedEnt: string[] = [];
  const removedEnt: string[] = [];
  const changedEnt: { id: string; classnameChanged: boolean; originChanged: boolean; fields: { added: string[]; removed: string[]; changed: string[] }; brushesChanged: boolean }[] = [];
  for (const [id, e] of entsB) {
    const o = entsA.get(id);
    if (!o) {
      addedEnt.push(id);
      continue;
    }
    const fA = o.fields ?? {};
    const fB = e.fields ?? {};
    const added = Object.keys(fB).filter((k) => !(k in fA));
    const removed = Object.keys(fA).filter((k) => !(k in fB));
    const changed = Object.keys(fB).filter((k) => k in fA && fA[k] !== fB[k]);
    const originChanged = JSON.stringify(o.origin ?? null) !== JSON.stringify(e.origin ?? null);
    const classnameChanged = o.classname !== e.classname;
    const brushesChanged =
      (o.brushes?.length ?? 0) !== (e.brushes?.length ?? 0) ||
      JSON.stringify((o.brushes ?? []).flatMap((b) => b.planes.map((p) => p.texture)).sort()) !==
      JSON.stringify((e.brushes ?? []).flatMap((b) => b.planes.map((p) => p.texture)).sort());
    if (added.length || removed.length || changed.length || originChanged || classnameChanged || brushesChanged) {
      changedEnt.push({ id, classnameChanged, originChanged, fields: { added, removed, changed }, brushesChanged });
    }
  }
  for (const id of entsA.keys()) {
    if (!entsB.has(id)) removedEnt.push(id);
  }

  // Texture census delta (world brushes only — entity-brush faces ride along
  // with their entity entries above).
  const cA = census(before.file.mapDoc.worldBrushes);
  const cB = census(after.file.mapDoc.worldBrushes);
  const texDelta = [...new Set([...Object.keys(cA), ...Object.keys(cB)])]
    .map((t) => ({ texture: t, before: cA[t] ?? 0, after: cB[t] ?? 0 }))
    .filter((d) => d.before !== d.after)
    .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before) || (x.texture < y.texture ? -1 : 1));

  // Worldspawn key diff.
  const wA = before.file.mapDoc.worldspawn ?? {};
  const wB = after.file.mapDoc.worldspawn ?? {};
  const wsAdded = Object.keys(wB).filter((k) => !(k in wA));
  const wsRemoved = Object.keys(wA).filter((k) => !(k in wB));
  const wsChanged = Object.keys(wB).filter((k) => k in wA && wA[k] !== wB[k]).map((k) => ({ key: k, before: wA[k], after: wB[k] }));

  // Siege block diff (shallow, per side block + mission name).
  const sA = before.file.siege as unknown as { missionname?: string; blocks?: Record<string, unknown> };
  const sB = after.file.siege as unknown as { missionname?: string; blocks?: Record<string, unknown> };
  const changedBlocks = [...new Set([...Object.keys(sA.blocks ?? {}), ...Object.keys(sB.blocks ?? {})])]
    .filter((k) => JSON.stringify((sA.blocks ?? {})[k] ?? null) !== JSON.stringify((sB.blocks ?? {})[k] ?? null));
  const missionChanged = (sA.missionname ?? null) !== (sB.missionname ?? null);

  const cap = <T>(l: T[]): T[] => l.slice(0, limit);
  const truncated =
    moved.length > limit || repainted.length > limit || created.length > limit || deleted.length > limit ||
    changedEnt.length > limit || texDelta.length > limit;
  return {
    kind: "project-diff",
    brushes: {
      before: bbA.length,
      after: bbB.length,
      unchanged,
      moved: moved.length,
      repainted: repainted.length,
      created: created.length,
      deleted: deleted.length,
      details: { moved: cap(moved), repainted: cap(repainted), created: cap(created), deleted: cap(deleted) },
    },
    entities: {
      before: entsA.size,
      after: entsB.size,
      added: addedEnt,
      removed: removedEnt,
      changed: cap(changedEnt),
      changedTotal: changedEnt.length,
    },
    textures: cap(texDelta),
    worldspawn: { added: wsAdded, removed: wsRemoved, changed: wsChanged },
    siege: { changedBlocks, missionChanged },
    truncated,
  };
}
