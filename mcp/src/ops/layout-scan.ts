import { facePolygon, orientedPlanes, type V3 } from "../../../src/lib/paint";
import { unionBBox } from "../../../src/lib/gizmo";
import type { Brush, EntityInstance, MapDoc } from "../../../src/types/entities";
import { checkSections } from "./section-check";

export type LayoutGraph = NonNullable<MapDoc["layoutGraph"]>;

const RADIUS = 16, HEIGHT = 64, STEP = 16, EPS = 1e-5;
const spawnClass = /^(info_player_(siegeteam\d+|start|deathmatch)|team_ctf_(red|blue)(player|spawn))$/i;
const moverClass = /^func_(door|plat|train|elevator)$/;
const axes = [0, 1, 2];
type Plane = { n: V3; d: number };
type Volume = {
  min: V3; max: V3; planes: Plane[]; expanded: Plane[];
  label: string; kind: "solid" | "hazard" | "mover"; liftHeight?: number;
};

// Expand a convex brush by the square footprint. Face normals alone can
// overestimate corners: include edge bevels (eliminate each coordinate
// between opposite-facing planes) and the box axes via the bounds.
function expand(planes: Plane[]): Plane[] {
  const out = planes.slice();
  for (const i of axes) for (const a of planes) for (const b of planes) {
    if (a.n[i] < EPS || b.n[i] > -EPS) continue;
    const n = axes.map(j => a.n[i] * b.n[j] - b.n[i] * a.n[j]) as V3;
    if (n.filter(v => Math.abs(v) > EPS).length !== 2) continue;
    out.push({ n, d: a.n[i] * b.d - b.n[i] * a.d });
  }
  return out.map(({ n, d }) => ({ n, d: d + RADIUS * (Math.abs(n[0]) + Math.abs(n[1])) }));
}

function volume(brush: Brush, label: string, kind: Volume["kind"]): Volume | undefined {
  const planes = orientedPlanes(brush);
  const min: V3 = [-Infinity, -Infinity, -Infinity], max: V3 = [Infinity, Infinity, Infinity];
  const box = planes.every(({ n }) => n.filter(v => Math.abs(v) > EPS).length === 1);
  if (box) {
    for (const { n, d } of planes) for (const i of axes) {
      if (n[i] > EPS) max[i] = Math.min(max[i], d / n[i]);
      if (n[i] < -EPS) min[i] = Math.max(min[i], d / n[i]);
    }
  } else {
    const vertices = planes.flatMap((_, i) => facePolygon(brush, i) ?? []);
    for (const i of axes) {
      min[i] = Math.min(...vertices.map(v => v[i]));
      max[i] = Math.max(...vertices.map(v => v[i]));
    }
  }
  if (axes.some(i => !Number.isFinite(max[i] - min[i]) || max[i] <= min[i])) return;
  return { min, max, label, kind, planes: box ? [] : planes, expanded: box ? [] : expand(planes) };
}

// Vertical ray through either the actual hull (floor under the centre)
// or its expansion (full body clearance). Mere face contact is allowed.
function column(v: Volume, x: number, y: number, body: boolean) {
  const r = body ? RADIUS - EPS : EPS;
  if (x < v.min[0] - r || x > v.max[0] + r || y < v.min[1] - r || y > v.max[1] + r) return;
  let low = v.min[2], high = v.max[2], walkable = true;
  for (const { n, d } of body ? v.expanded : v.planes) {
    const rest = d - x * n[0] - y * n[1];
    if (Math.abs(n[2]) < EPS) {
      if (rest < (body ? EPS : -EPS)) return;
    } else if (n[2] < 0) low = Math.max(low, rest / n[2]);
    else if (rest / n[2] < high) {
      high = rest / n[2];
      walkable = n[2] >= 0.7;
    }
    if (low > high + EPS) return;
  }
  return { low, high, walkable };
}

function checkPoint(volumes: Volume[], [x, y, z]: V3, mode: "walk" | "ride" | "spawn", previous?: number) {
  type Span = NonNullable<ReturnType<typeof column>>;
  const hits: { v: Volume; body: Span; centre?: Span }[] = [];
  let floor = -Infinity, rim = -Infinity;
  for (const v of volumes) {
    if (v.min[2] - (v.liftHeight ?? 0) > z + HEIGHT + 2 * STEP || v.max[2] < z - STEP) continue;
    const body = column(v, x, y, true);
    if (!body) continue;
    if (v.kind === "mover" && mode !== "spawn") {
      if (mode === "walk" && v.liftHeight) {
        for (const stop of [body.high, body.high - v.liftHeight]) {
          if (Math.abs(stop - z) > STEP + EPS) continue;
          if (column(v, x, y, false)) floor = Math.max(floor, stop);
          else rim = Math.max(rim, stop);
        }
      }
      continue;
    }
    const centre = v.kind === "solid" ? column(v, x, y, false) : undefined;
    if (centre?.walkable && Math.abs(centre.high - z) <= STEP + EPS) floor = Math.max(floor, centre.high);
    if (v.kind === "solid" && body.walkable && Math.abs(body.high - z) <= STEP + EPS)
      rim = Math.max(rim, body.high);
    hits.push({ v, body, centre });
  }
  const walking = mode === "walk";
  // The footprint may bridge a small seam between a lift and its landing.
  if (walking && !Number.isFinite(floor)) floor = rim;
  const supported = Number.isFinite(floor);
  let feet = walking && supported ? floor : z;
  // Follow treads under the leading edge, and stand on the high side of
  // a ramp. Check headroom at the resulting height, not the ideal line.
  if (walking && supported) for (const { v, body, centre } of hits) {
    if (v.kind !== "solid") continue;
    if (body.high <= floor + STEP + EPS || (centre?.walkable && Math.abs(centre.high - floor) < EPS))
      feet = Math.max(feet, body.high);
  }
  const overlaps = (h: typeof hits[number]) => h.body.high > feet + EPS && h.body.low < feet + HEIGHT - EPS;
  const hazard = hits.find(h => h.v.kind === "hazard" && overlaps(h));
  if (hazard) return { error: `hazard ${hazard.v.label}` };
  const block = hits.find(overlaps);
  if (block) return { error: `blocked clearance/headroom by ${block.v.label}` };
  if (mode !== "ride" && !supported) return { error: "unsupported floor" };
  if (walking && previous !== undefined && Math.abs(previous - floor) > STEP + EPS)
    return { error: `step exceeds ${STEP}` };
  return { floor };
}

function inspectMover(e: EntityInstance, solids: Volume[], errors: string[], warnings: string[]) {
  const label = `${e.classname} ${e.id}`, f = e.fields;
  const bounds = unionBBox(e.brushes ?? []);
  if (!bounds) {
    errors.push(`${label}: missing mover brush`);
    return;
  }
  if (f.speed !== undefined && !(Number(f.speed) > 0)) warnings.push(`${label}: check speed ${f.speed}`);
  if (e.classname === "func_train") {
    if (!f.target) errors.push(`${label}: missing initial path target`);
    return;
  }
  const { min, max } = bounds;
  const door = e.classname === "func_door";
  const angle = Number(f.angle ?? 0);
  const yaw = angle * Math.PI / 180;
  const dir: V3 = !door || angle === -2 ? [0, 0, -1] : angle === -1 ? [0, 0, 1] :
    [Math.cos(yaw), Math.sin(yaw), 0];
  const span = axes.reduce((s, i) => s + Math.abs(dir[i]) * (max[i] - min[i]), 0);
  const travel = !door && f.height !== undefined ? Number(f.height) : span - Number(f.lip ?? 8);
  if (!Number.isFinite(travel) || Math.abs(travel) < EPS) {
    errors.push(`${label}: invalid or zero travel`);
    return;
  }
  // Swept bounds are only a broad phase: pockets and intentional embedding
  // in trim are common, and the engine does not clip doors like a player.
  const hit = solids.find(v => v.kind === "solid" && axes.every(i =>
    min[i] + Math.min(0, dir[i] * travel) < v.max[i] - EPS &&
    max[i] + Math.max(0, dir[i] * travel) > v.min[i] + EPS));
  if (hit) return { mover: label, obstacle: hit.label };
}

export function scanLayout(doc: MapDoc, graph: LayoutGraph | undefined = doc.layoutGraph): {
  errors: string[]; warnings: string[]; [k: string]: unknown;
} {
  const errors: string[] = [], warnings: string[] = [];
  const volumes: Volume[] = [];
  function add(b: Brush, label: string, owner?: EntityInstance) {
    const cls = owner?.classname ?? "";
    const hazard = cls === "trigger_hurt" || b.planes.some(p => /(?:^|\/)(lava|slime)(?:[_/\d]|$)/i.test(p.texture));
    if (!hazard && (cls.startsWith("trigger_") || cls === "func_water" ||
      b.planes.some(p => /(?:^|\/)(water|trigger|areaportal|origin)(?:[_/\d]|$)/i.test(p.texture) ||
        ((p.contents ?? 0) & 0x404) !== 0))) return;
    const v = volume(b, label, hazard ? "hazard" : moverClass.test(cls) ? "mover" : "solid");
    if (v && cls === "func_plat") {
      const height = Number(owner?.fields.height ?? v.max[2] - v.min[2] - Number(owner?.fields.lip ?? 8));
      if (height > 0) v.liftHeight = height;
    }
    if (v) volumes.push(v);
    else warnings.push(`${label}: could not resolve convex brush`);
  }
  doc.worldBrushes.forEach((b, i) => add(b, `world[${i}]`));
  const names = new Set<string>(), targets = new Set<string>();
  const links: { id: string; name: string }[] = [];
  for (const e of doc.entities) {
    e.brushes?.forEach((b, i) => add(b, `${e.classname} ${e.id}[${i}]`, e));
    if (e.fields.targetname) names.add(e.fields.targetname.toLowerCase());
    for (const [key, name] of Object.entries(e.fields)) {
      if (!/^(target\d*|killtarget)$/i.test(key) || !name) continue;
      targets.add(name.toLowerCase());
      links.push({ id: e.id, name });
    }
    if (e.classname === "trigger_hurt" && !e.brushes?.length) errors.push(`${e.id}: hazard has no trigger brush`);
  }
  for (const { id, name } of links) if (!names.has(name.toLowerCase())) errors.push(`${id}: missing target "${name}"`);
  const movers = doc.entities.filter(e => moverClass.test(e.classname));
  const travelOverlaps = [];
  for (const e of movers) {
    if (e.fields.targetname && !targets.has(e.fields.targetname.toLowerCase()))
      warnings.push(`${e.classname} ${e.id}: no incoming link to ${e.fields.targetname}; verify activation`);
    const overlap = inspectMover(e, volumes, errors, warnings);
    if (overlap) travelOverlaps.push(overlap);
  }
  if (travelOverlaps.length) warnings.push(`${travelOverlaps.length} mover travel bounds intersect solids; verify pockets and recesses (see travelOverlaps).`);
  if (movers.length) warnings.push("Routes assume movers operate; verify door opening, lift ride and retrigger in game.");
  if (doc.worldPatches?.length || doc.entities.some(e => e.patches?.length))
    warnings.push("Patch collision is not included in brush sampling.");

  const spawns: { id: string; at: V3 }[] = [];
  for (const e of doc.entities.filter(e => spawnClass.test(e.classname))) {
    if (!e.origin) {
      errors.push(`spawn ${e.id}: missing origin`);
      continue;
    }
    const [x, y, z] = e.origin;
    const at: V3 = [x, y, z - 32];
    const result = checkPoint(volumes, at, "spawn");
    if (result.error) errors.push(`spawn ${e.id} at ${at}: ${result.error}`);
    else if (Math.abs(result.floor! - at[2]) > EPS) warnings.push(`spawn ${e.id}: expected floor + 32`);
    if (spawns.some(s => Math.abs(s.at[0] - x) < 2 * RADIUS && Math.abs(s.at[1] - y) < 2 * RADIUS &&
      Math.abs(s.at[2] - at[2]) < HEIGHT)) warnings.push(`spawn ${e.id}: overlaps another spawn`);
    spawns.push({ id: e.id, at });
  }
  if (!spawns.length) warnings.push("No player spawns found.");

  let checked = 0, clear = 0;
  function lane(points: V3[], lift: boolean) {
    checked++;
    let previous: number | undefined;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const delta = axes.map(j => b[j] - a[j]);
      const ride = lift && Math.hypot(delta[0], delta[1]) < EPS && Math.abs(delta[2]) > EPS;
      const steps = Math.max(1, Math.ceil(Math.hypot(...delta) / 8));
      if (!Number.isFinite(steps) || steps > 65536) return "invalid or out-of-range segment";
      const candidates = volumes.filter(v => axes.every(j => v.min[j] - (j === 2 ? v.liftHeight ?? 0 : 0) <= Math.max(a[j], b[j]) +
        (j === 2 ? HEIGHT + 2 * STEP : RADIUS) && v.max[j] >= Math.min(a[j], b[j]) - STEP));
      if (ride && !candidates.some(v => v.liftHeight && column(v, a[0], a[1], false) &&
        Math.abs(v.max[2] - Math.max(a[2], b[2])) <= STEP &&
        Math.abs(v.max[2] - v.liftHeight - Math.min(a[2], b[2])) <= STEP))
        warnings.push(`lift at ${a}: no matching platform stops found`);
      for (let k = 0; k <= steps; k++) {
        const at = axes.map(j => a[j] + delta[j] * k / steps) as V3;
        const result = checkPoint(candidates, at, ride ? "ride" : "walk", previous);
        if (result.error) return `${result.error} at ${at.map(Math.round)}`;
        previous = ride ? undefined : result.floor;
      }
    }
    clear++;
  }

  const reached = new Set<string>();
  if (graph) {
    const point = (p: unknown) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
    if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges) ||
      graph.nodes.some(n => typeof n?.id !== "string" || !point(n.at)) ||
      graph.edges.some(e => !e || (e.via !== undefined && (!Array.isArray(e.via) || !e.via.every(point))))) {
      return { errors: [...errors, "Malformed layout graph"], warnings };
    }
    const nodes = new Map(graph.nodes.map(n => [n.id, n.at]));
    const adj = new Map(graph.nodes.map(n => [n.id, new Set<string>()]));
    if (nodes.size !== graph.nodes.length) errors.push("Duplicate layout node id");
    for (const { from, to, via = [], kind } of graph.edges) {
      const a = nodes.get(from), b = nodes.get(to);
      if (!a || !b) {
        errors.push(`route ${from} -> ${to}: missing node`);
        continue;
      }
      const issue = lane([a, ...via, b], kind === "lift");
      if (issue) errors.push(`route ${from} -> ${to}: ${issue}`);
      else {
        adj.get(from)!.add(to);
        adj.get(to)!.add(from);
      }
    }
    if (graph.nodes.length) reached.add(graph.nodes[0].id);
    for (const id of reached) for (const next of adj.get(id)!) reached.add(next);
    for (const id of nodes.keys()) if (!reached.has(id)) errors.push(`unreachable layout node ${id}`);
  } else {
    warnings.push("No layout graph: straight spawn lanes only; alternate routes and reachability unknown.");
    for (const s of spawns.slice(1, 65)) {
      const issue = lane([spawns[0].at, s.at], false);
      if (issue) warnings.push(`straight lane ${spawns[0].id} -> ${s.id}: ${issue}`);
    }
  }
  const corridors = graph?.corridors;
  const clearance = corridors ? checkSections(doc, corridors) : null;
  if (clearance) errors.push(...clearance.errors);
  return {
    errors, warnings, mode: graph ? "static-graph" : "static-spawn-lanes",
    ...(clearance ? { sections: clearance.measurements } : {}),
    spawns: spawns.length, movers: movers.length, hazards: volumes.filter(v => v.kind === "hazard").length,
    links: links.length, routesChecked: checked, routesClear: clear, travelOverlaps,
    reachableNodes: graph ? reached.size : null, sampleSpacing: 8,
  };
}
