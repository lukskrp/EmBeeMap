// D2 waypoint graph: MapDoc-native bot-route nodes, .wnt-shaped for a trivial
// D4 export (index flags weight (x y z) { neighbors } disttonext).
// Pure + headless-safe: graph ops used by the store, the viewport, and tests.
// Flag bits + letter mapping verified against OpenJK codemp/game/ai_main.h
// and the in-game bot_wp_addflagged parser (letters j d c f s x y g n m).
import type { Brush, WaypointGraph, WaypointNode } from "../types/entities";
import { brushBBox } from "./gizmo";
import { pointInBrush } from "./sim";

/** JKA waypoint flags (subset the editor exposes; calculated bits stay game-side). */
export const WPFLAG_JUMP = 0x00000010;
export const WPFLAG_DUCK = 0x00000020;
export const WPFLAG_NOVIS = 0x00000400;
export const WPFLAG_SNIPEORCAMPSTAND = 0x00000800;
export const WPFLAG_WAITFORFUNC = 0x00001000;
export const WPFLAG_SNIPEORCAMP = 0x00002000;
export const WPFLAG_ONEWAY_FWD = 0x00004000;
export const WPFLAG_ONEWAY_BACK = 0x00008000;
export const WPFLAG_GOALPOINT = 0x00010000;
export const WPFLAG_NOMOVEFUNC = 0x00200000;

/** Editor flag checkboxes (label + bit), in addflagged-letter order. */
export const WAYPOINT_FLAGS: Array<{ bit: number; label: string; hint: string }> = [
  { bit: WPFLAG_JUMP, label: "jump", hint: "bot jumps toward this point (j)" },
  { bit: WPFLAG_DUCK, label: "duck", hint: "bot crouches toward this point (d)" },
  { bit: WPFLAG_SNIPEORCAMPSTAND, label: "camp", hint: "camping/sniping spot, standing (c)" },
  { bit: WPFLAG_SNIPEORCAMP, label: "camp↓", hint: "camping spot, crouching (s)" },
  { bit: WPFLAG_WAITFORFUNC, label: "waitfunc", hint: "wait for a func brush under this point (f)" },
  { bit: WPFLAG_NOMOVEFUNC, label: "nomovefunc", hint: "only move here with NO func under it (m)" },
  { bit: WPFLAG_ONEWAY_FWD, label: "one→", hint: "one-way forward (x)" },
  { bit: WPFLAG_ONEWAY_BACK, label: "←one", hint: "one-way backward (y)" },
  { bit: WPFLAG_GOALPOINT, label: "goal", hint: "mission goal point (g, uses weight)" },
  { bit: WPFLAG_NOVIS, label: "novis", hint: "skip visibility checks getting here (n)" },
];

/** Auto-link radius on drop (mirrors the game's bot_wp_distconnect default). */
export const WAYPOINT_AUTOLINK_DIST = 400;

export function emptyWaypointGraph(): WaypointGraph {
  return { nodes: [] };
}

const NUM_SUFFIX = /^wp_(\d+)$/;

/** Next free editor id ("wp_N"), gap-tolerant so delete+add never collides. */
export function nextWaypointId(nodes: WaypointNode[]): string {
  let n = 0;
  for (const nd of nodes) {
    const m = NUM_SUFFIX.exec(nd.id);
    if (m) n = Math.max(n, parseInt(m[1], 10));
  }
  return `wp_${n + 1}`;
}

/** Nodes with no links in either direction (rendered orange, listed first). */
export function waypointOrphans(nodes: WaypointNode[]): Set<string> {
  const linked = new Set<string>();
  for (const n of nodes) for (const l of n.links) { linked.add(n.id); linked.add(l.to); }
  return new Set(nodes.map((n) => n.id).filter((id) => !linked.has(id)));
}

function dist3(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Add a node; auto-links mutual edges to the nearest node within 400u
 * (the game's own distconnect behavior, opt-out by deleting the link).
 * Returns the new node list + the created id.
 */
export function addWaypointNode(
  nodes: WaypointNode[],
  pos: [number, number, number],
  flags = 0,
): { nodes: WaypointNode[]; id: string } {
  const id = nextWaypointId(nodes);
  let best: string | null = null;
  let bd = WAYPOINT_AUTOLINK_DIST;
  for (const n of nodes) {
    const d = dist3(n.pos, pos);
    if (d < bd) { bd = d; best = n.id; }
  }
  const node: WaypointNode = {
    id, pos: [...pos] as [number, number, number], flags, weight: 0,
    links: best ? [{ to: best, forceJump: false }] : [],
  };
  const out = [...nodes, node];
  if (best) {
    return {
      nodes: out.map((n) =>
        n.id === best ? { ...n, links: [...n.links, { to: id, forceJump: false }] } : n),
      id,
    };
  }
  return { nodes: out, id };
}

/** Toggle mutual links between two nodes (link mode click-pair semantics). */
export function toggleWaypointLink(
  nodes: WaypointNode[],
  a: string,
  b: string,
  forceJump = false,
): WaypointNode[] {
  if (a === b) return nodes;
  const ab = nodes.find((n) => n.id === a)?.links.some((l) => l.to === b) ?? false;
  const ba = nodes.find((n) => n.id === b)?.links.some((l) => l.to === a) ?? false;
  if (ab || ba) {
    return nodes.map((n) => {
      if (n.id !== a && n.id !== b) return n;
      const drop = n.id === a ? b : a;
      return { ...n, links: n.links.filter((l) => l.to !== drop) };
    });
  }
  return nodes.map((n) => {
    if (n.id === a) return { ...n, links: [...n.links, { to: b, forceJump }] };
    if (n.id === b) return { ...n, links: [...n.links, { to: a, forceJump: false }] };
    return n;
  });
}

/** Delete a node + prune every link pointing at it (graph stays integral). */
export function deleteWaypointNode(nodes: WaypointNode[], id: string): WaypointNode[] {
  return nodes
    .filter((n) => n.id !== id)
    .map((n) => (n.links.some((l) => l.to === id) ? { ...n, links: n.links.filter((l) => l.to !== id) } : n));
}

/** Lenient shape check for project loads (old saves predate waypoints). */
export function normalizeWaypoints(raw: unknown): WaypointGraph {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { nodes?: unknown }).nodes)) {
    return emptyWaypointGraph();
  }
  const v3 = (v: unknown): v is [number, number, number] =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
  const nodes: WaypointNode[] = [];
  for (const e of (raw as { nodes: unknown[] }).nodes) {
    const n = e as Record<string, unknown>;
    if (!n || typeof n !== "object" || typeof n["id"] !== "string" || !v3(n["pos"])) continue;
    const links = Array.isArray(n["links"])
      ? (n["links"] as unknown[]).filter(
          (l): l is { to: string; forceJump: boolean } =>
            !!l && typeof l === "object" &&
            typeof (l as Record<string, unknown>)["to"] === "string"
        ).map((l) => ({ to: (l as { to: string }).to, forceJump: (l as { forceJump?: unknown }).forceJump === true }))
      : [];
    nodes.push({
      id: n["id"] as string,
      pos: [...(n["pos"] as [number, number, number])] as [number, number, number],
      flags: typeof n["flags"] === "number" && Number.isFinite(n["flags"]) ? Math.floor(n["flags"]) : 0,
      weight: typeof n["weight"] === "number" && Number.isFinite(n["weight"]) ? n["weight"] : 0,
      links,
    });
  }
  // Drop links to missing nodes (hand-edited files stay loadable).
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) n.links = n.links.filter((l) => ids.has(l.to));
  return { nodes };
}

/** D3 walkability: capsule-walk an edge at feet height, sampled every 8u.
 * Per sample: (1) a headroom column (feet+8/+40/+68) must be clear of solid —
 * exact boundary counts as blocked (conservative: bots rub walls otherwise);
 * (2) floor must exist within 24 below. Unsupported runs longer than 64u
 * (pits, voids) fail; stairs and ledges pass. Trigger volumes are not solid.
 * Sub-grid poles (<8u off the sample lattice) may read clear — documented. */
const WP_STEP = 8;
const WP_HEIGHTS = [8, 40, 68];
const WP_SUPPORT_DROPS = [0, 8, 16, 24];
const WP_MAX_AIR_RUN = 64;

function brushContains(b: Brush, p: [number, number, number], skin: number): boolean {
  const bb = brushBBox(b);
  if (!bb) return false;
  if (p[0] < bb.min[0] + skin || p[0] > bb.max[0] - skin) return false;
  if (p[1] < bb.min[1] + skin || p[1] > bb.max[1] - skin) return false;
  if (p[2] < bb.min[2] + skin || p[2] > bb.max[2] - skin) return false;
  return pointInBrush(p, b, skin);
}

/** Non-trigger solid brushes (world + entities); triggers are volumes, not walls. */
export function waypointSolids(worldBrushes: Brush[], entityBrushes: Brush[][]): Brush[] {
  const all = [...worldBrushes, ...entityBrushes.flat()];
  return all.filter((b) => b.planes.length > 0 && !b.planes.every((p) => p.texture === "system/trigger"));
}

export type WalkFail =
  | { ok: false; reason: "blocked"; t: number; at: [number, number, number] }
  | { ok: false; reason: "gap"; t: number; at: [number, number, number] };
export type WalkResult = { ok: true } | WalkFail;

/**
 * Capsule-walk an edge at feet height. Returns the first failure (blocked =
 * solid in the capsule; gap = no floor under a >64u stretch).
 */
export function checkWaypointEdge(solids: Brush[], a: [number, number, number], b: [number, number, number]): WalkResult {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(1, Math.ceil(dist / WP_STEP));
  let airRun = 0;
  for (let i = 0; i <= n; i++) {
    const t = n === 0 ? 0 : i / n;
    const p: [number, number, number] = [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    for (const h of WP_HEIGHTS) {
      const q: [number, number, number] = [p[0], p[1], p[2] + h];
      for (let bi = 0; bi < solids.length; bi++) {
        if (brushContains(solids[bi], q, 0)) {
          return { ok: false, reason: "blocked", t, at: [...q] as [number, number, number] };
        }
      }
    }
    let supported = false;
    for (const d of WP_SUPPORT_DROPS) {
      for (let bi = 0; bi < solids.length && !supported; bi++) {
        if (brushContains(solids[bi], [p[0], p[1], p[2] - d], 0)) supported = true;
      }
    }
    airRun = supported ? 0 : airRun + dist / n;
    if (airRun > WP_MAX_AIR_RUN) {
      return { ok: false, reason: "gap", t, at: [...p] as [number, number, number] };
    }
  }
  return { ok: true };
}

/** Node sits inside solid geometry (feet 8u-deep test). */
export function waypointNodeInsideSolid(solids: Brush[], pos: [number, number, number]): boolean {
  for (const b of solids) {
    if (brushContains(b, [pos[0], pos[1], pos[2] + 8], 0)) return true;
  }
  return false;
}

/** Node has walkable floor within step-down reach (64u column test). */
export function waypointNodeSupported(solids: Brush[], pos: [number, number, number]): boolean {
  for (let d = 0; d <= 64; d += 8) {
    for (const b of solids) {
      if (brushContains(b, [pos[0], pos[1], pos[2] - d], 0)) return true;
    }
  }
  return false;
}

/** D4 export: the game reads at most this many bytes of botroutes/<map>.wnt. */
export const WAYPOINT_EXPORT_LIMIT = 524288;

/**
 * Serialize a waypoint graph to the JKA .wnt text format, byte-compatible in
 * spirit with in-game bot_wp_save output (index flags weight (x y z)
 * { neighbors } disttonext, %f floats, `-999` force-jump suffixes).
 * Indices are dense 0..N-1 in creation order; disttonext is the distance to
 * the next node (0 for the last). Returns "" for an empty graph (pack skips it).
 */
export function serializeWaypointNetwork(graph: WaypointGraph): string {
  const nodes = graph.nodes;
  if (!nodes.length) return "";
  const f6 = (n: number): string => {
    if (!Number.isFinite(n)) return "0.000000";
    const s = n.toFixed(6);
    return s === "-0.000000" ? "0.000000" : s;
  };
  const lines = nodes.map((nd, i) => {
    const nbrs = nd.links
      .map((l) => {
        const j = nodes.findIndex((m) => m.id === l.to);
        return j < 0 ? null : l.forceJump ? `${j}-999` : `${j}`;
      })
      .filter((x): x is string => x !== null);
    const next = nodes[i + 1];
    const dist = next
      ? Math.hypot(next.pos[0] - nd.pos[0], next.pos[1] - nd.pos[1], next.pos[2] - nd.pos[2])
      : 0;
    return `${i} ${Math.floor(nd.flags)} ${f6(nd.weight)} (${f6(nd.pos[0])} ${f6(nd.pos[1])} ${f6(nd.pos[2])}) {${nbrs.length ? ` ${nbrs.join(" ")} ` : " "}} ${f6(dist)}`;
  });
  return lines.join("\n") + "\n";
}
