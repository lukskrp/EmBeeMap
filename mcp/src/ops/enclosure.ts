// Read-only enclosure audit: skybox containment + kill-volume coverage.
// Skybox: every sky-textured world face ("/skies/") defines a half-space via
// its outward normal (inner faces point into the map); a sample is inside
// iff it satisfies all of them. Samples: world-brush centers, point-entity
// origins, brush-entity bbox centers. Kill: every walkable top (outward +z,
// area >= minArea) is sampled at its centroid; a kill brush (trigger_hurt)
// covering the XY column with its top at/below the surface counts as
// covered, a kill top above the surface pokes through, and no kill below
// within depth is a hole you fall through forever.
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import { orientedPlanes } from "../../../src/lib/paint";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";
import { walkTops } from "./support";

export interface EnclosureScanArgs {
  region?: { min: V3; max: V3 };
  depth?: number;
  minArea?: number;
  limit?: number;
}

export type EnclosureStatus = "outside-skybox" | "no-skybox" | "no-kill" | "no-kill-below" | "kill-pokes-through";

export interface EnclosureIssue {
  kind: "skybox" | "kill";
  id: string;
  at: V3;
  status: EnclosureStatus;
  detail: string;
}

function centroid(poly: [number, number][]): [number, number] {
  let x = 0, y = 0;
  for (const v of poly) {
    x += v[0] / poly.length;
    y += v[1] / poly.length;
  }
  return [x, y];
}

export function enclosureScanOp(proj: LoadedProject, a: EnclosureScanArgs): Record<string, unknown> {
  const depth = a.depth ?? 2048;
  if (!Number.isFinite(depth) || depth < 0 || depth > 32768) {
    throw new CodedError("USAGE", `--depth must be 0..32768 (got ${a.depth})`);
  }
  const minArea = a.minArea ?? 256;
  if (!Number.isFinite(minArea) || minArea < 0) {
    throw new CodedError("USAGE", `--min-area must be >= 0 (got ${a.minArea})`);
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
  const inRegion = (p: V3): boolean => {
    if (!a.region) return true;
    const { min, max } = a.region;
    return p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1] && p[2] >= min[2] && p[2] <= max[2];
  };

  // Sky half-spaces from world faces. Shell brushes never sample themselves
  // (a wall's own center sits behind its sky face), and centers embedded in
  // solid are structural, not leaks.
  const skyContributors = new Set<number>();
  const allBB: ({ min: V3; max: V3 } | null)[] = brushes.map((b) => {
    if (b.planes.every((p) => p.texture.startsWith("system/"))) return null;
    return brushBBox(b);
  });
  let minBottom = Infinity;
  for (const bb of allBB) {
    if (bb && bb.min[2] < minBottom) minBottom = bb.min[2];
  }
  const sky: { n: V3; d: number }[] = [];
  brushes.forEach((b, bi) => {
    const planes = orientedPlanes(b) as { n: V3; d: number }[];
    b.planes.forEach((p, pi) => {
      if (p.texture.includes("/skies/")) {
        sky.push({ ...planes[pi] });
        skyContributors.add(bi);
      }
    });
  });
  const insideSky = (p: V3): { ok: boolean; wall: number } => {
    for (let i = 0; i < sky.length; i++) {
      if (sky[i].n[0] * p[0] + sky[i].n[1] * p[1] + sky[i].n[2] * p[2] - sky[i].d < -1.0) {
        return { ok: false, wall: i };
      }
    }
    return { ok: true, wall: -1 };
  };

  const issues: EnclosureIssue[] = [];
  const counts = { outside: 0, poking: 0, uncovered: 0 };
  let checkedSky = 0, checkedTops = 0, covered = 0;
  const push = (issue: EnclosureIssue, key: keyof typeof counts) => {
    counts[key]++;
    if (issues.length < limit) issues.push(issue);
  };
  const r1 = (v: number): number => Math.round(v * 10) / 10;

  if (sky.length === 0) {
    push({
      kind: "skybox", id: "worldspawn", at: [0, 0, 0],
      status: "no-skybox", detail: "no sky-textured faces — the map renders void outside geometry",
    }, "outside");
  } else {
    // World-brush centers (shell contributors and embedded centers skipped).
    brushes.forEach((_b, bi) => {
      if (skyContributors.has(bi)) return;
      const bb = allBB[bi];
      if (!bb) return;
      const p: V3 = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
      if (!inRegion(p)) return;
      const embedded = allBB.some((o, oi) =>
        oi !== bi && o !== null &&
        p[0] > o.min[0] + 1 && p[0] < o.max[0] - 1 &&
        p[1] > o.min[1] + 1 && p[1] < o.max[1] - 1 &&
        p[2] > o.min[2] + 1 && p[2] < o.max[2] - 1);
      if (embedded) return;
      checkedSky++;
      const r = insideSky(p);
      if (!r.ok) {
        push({
          kind: "skybox", id: `#${bi}`, at: [r1(p[0]), r1(p[1]), r1(p[2])] as V3,
          status: "outside-skybox", detail: `brush center outside sky half-space ${r.wall} (leak/void flicker)`,
        }, "outside");
      }
    });
    // Point entities by origin; brush entities by bbox center.
    for (const e of proj.file.mapDoc.entities) {
      if (e.classname === "light") continue; // lights live anywhere
      let p: V3 | null = e.origin ? [...e.origin] as V3 : null;
      if (e.brushes?.length) {
        let lo: V3 | null = null, hi: V3 | null = null;
        for (const b of e.brushes) {
          const bb = brushBBox(b);
          if (!bb) continue;
          lo = lo ? [Math.min(lo[0], bb.min[0]), Math.min(lo[1], bb.min[1]), Math.min(lo[2], bb.min[2])] : [...bb.min] as V3;
          hi = hi ? [Math.max(hi[0], bb.max[0]), Math.max(hi[1], bb.max[1]), Math.max(hi[2], bb.max[2])] : [...bb.max] as V3;
        }
        if (lo && hi) p = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      }
      if (!p || !inRegion(p)) continue;
      checkedSky++;
      const r = insideSky(p);
      if (!r.ok) {
        push({
          kind: "skybox", id: e.id, at: [r1(p[0]), r1(p[1]), r1(p[2])] as V3,
          status: "outside-skybox", detail: `${e.classname} outside sky half-space ${r.wall} (leak/void flicker)`,
        }, "outside");
      }
    }
  }

  // Kill coverage under walkable tops. Foundation-shell tops are skipped —
  // the shell is never gameplay, and sampling it reports the shell's own
  // kill design back as findings — unless the shell holds the only tops
  // (single-slab fixture), in which case everything is sampled.
  const kills = proj.file.mapDoc.entities.filter(
    (e) => e.classname === "trigger_hurt" && e.brushes?.length
  );
  const walkable = walkTops(brushes).filter((t) => t.area >= minArea);
  const nonShell = walkable.filter((t) => {
    const bb = allBB[t.brush];
    return !(bb && bb.min[2] <= minBottom + 1e-4);
  });
  const tops = nonShell.length > 0 ? nonShell : walkable;
  if (kills.length === 0) {
    push({
      kind: "kill", id: "worldspawn", at: [0, 0, 0],
      status: "no-kill", detail: "no trigger_hurt volumes — falls never terminate",
    }, "uncovered");
  } else {
    for (const t of tops) {
      const [cx, cy] = centroid(t.poly);
      const p: V3 = [cx, cy, t.z];
      if (!inRegion(p)) continue;
      checkedTops++;
      let cover: { top: number; brush: string } | null = null;
      for (const k of kills) {
        for (const b of k.brushes!) {
          const bb = brushBBox(b);
          if (!bb) continue;
          // Column test: XY inside the kill bbox and the kill within reach below.
          // Kills above the surface stay candidates so they report as poking.
          if (cx >= bb.min[0] && cx <= bb.max[0] && cy >= bb.min[1] && cy <= bb.max[1] && bb.max[2] >= t.z - depth) {
            if (!cover || bb.max[2] > cover.top) cover = { top: bb.max[2], brush: k.id };
          }
        }
      }
      if (!cover) {
        push({
          kind: "kill", id: `#${t.brush}`, at: [r1(cx), r1(cy), r1(t.z)] as V3,
          status: "no-kill-below", detail: `walkable top has no kill volume below within ${depth}u (fall = void trip)`,
        }, "uncovered");
      } else if (cover.top > t.z + 1) {
        push({
          kind: "kill", id: `#${t.brush}`, at: [r1(cx), r1(cy), r1(t.z)] as V3,
          status: "kill-pokes-through", detail: `kill volume top ${r1(cover.top)} sits above walkable ${r1(t.z)} (touch = death)`,
        }, "poking");
      } else {
        covered++;
      }
    }
  }

  const totalIssues = counts.outside + counts.poking + counts.uncovered;
  return {
    kind: "enclosure-scan",
    depth,
    minArea,
    checked: { skySamples: checkedSky, tops: checkedTops },
    covered,
    issues: totalIssues,
    counts,
    truncated: issues.length < totalIssues,
    findings: issues,
  };
}
