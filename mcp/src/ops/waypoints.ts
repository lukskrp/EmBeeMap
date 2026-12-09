// D4 waypoint ops: agent-addressable bot-route graph (add/list/link/delete/
// validate). Mutations write through the standard validate-delta gate; the
// .wnt export itself happens at pack time (pack.ts, additive sidecar).
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { validateNow } from "./common";
import {
  addWaypointNode,
  deleteWaypointNode,
  normalizeWaypoints,
  toggleWaypointLink,
  waypointOrphans,
} from "../../../src/lib/waypoints";
import type { WaypointNode } from "../../../src/types/entities";

type V3 = [number, number, number];

function graphOf(proj: LoadedProject): WaypointNode[] {
  return normalizeWaypoints(proj.file.mapDoc.waypoints).nodes;
}

function writeGraph(proj: LoadedProject, nodes: WaypointNode[]): void {
  proj.file.mapDoc = { ...proj.file.mapDoc, waypoints: { nodes } };
}

export function waypointAddOp(
  proj: LoadedProject,
  a: { at: V3; flags?: number; weight?: number },
): Record<string, unknown> {
  const flags = a.flags === undefined ? 0 : a.flags;
  const weight = a.weight === undefined ? 0 : a.weight;
  if (!Number.isInteger(flags) || flags < 0) throw new CodedError("USAGE", "flags must be a non-negative integer bitmask");
  if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0) throw new CodedError("USAGE", "weight must be a non-negative number");
  const { nodes, id } = addWaypointNode(graphOf(proj), [...a.at] as V3, flags);
  const node = nodes.find((n) => n.id === id)!;
  node.weight = weight;
  writeGraph(proj, nodes);
  return { kind: "waypoint-add", id, at: node.pos, flags, weight, linkedTo: node.links.map((l) => l.to) };
}

export function waypointListOp(proj: LoadedProject): Record<string, unknown> {
  const nodes = graphOf(proj);
  const orphans = waypointOrphans(nodes);
  return {
    kind: "waypoint-list",
    count: nodes.length,
    nodes: nodes.map((n) => ({
      id: n.id, pos: n.pos, flags: n.flags, weight: n.weight,
      links: n.links.map((l) => ({ to: l.to, forceJump: l.forceJump })),
      orphan: orphans.has(n.id),
    })),
  };
}

export function waypointLinkOp(
  proj: LoadedProject,
  a: { a: string; b: string; forceJump?: boolean },
): Record<string, unknown> {
  const known = new Set(graphOf(proj).map((n) => n.id));
  for (const id of [a.a, a.b]) {
    if (!known.has(id)) {
      throw new CodedError("USAGE", `no waypoint "${id}" in this project${known.size ? ` (have: ${[...known].slice(0, 12).join(", ")}${known.size > 12 ? ", …" : ""})` : ""}`);
    }
  }
  if (a.a === a.b) throw new CodedError("USAGE", "cannot link a waypoint to itself");
  const nodes = toggleWaypointLink(graphOf(proj), a.a, a.b, a.forceJump === true);
  writeGraph(proj, nodes);
  const left = nodes.find((n) => n.id === a.a)!;
  const linked = left.links.some((l) => l.to === a.b);
  return { kind: "waypoint-link", a: a.a, b: a.b, linked, forceJump: a.forceJump === true };
}

export function waypointDeleteOp(proj: LoadedProject, a: { id: string }): Record<string, unknown> {
  const nodes = graphOf(proj);
  if (!nodes.some((n) => n.id === a.id)) {
    throw new CodedError("USAGE", `no waypoint "${a.id}" in this project${nodes.length ? ` (have: ${nodes.map((n) => n.id).slice(0, 12).join(", ")}${nodes.length > 12 ? ", …" : ""})` : ""}`);
  }
  const next = deleteWaypointNode(nodes, a.id);
  writeGraph(proj, next);
  return { kind: "waypoint-delete", id: a.id, remaining: next.length };
}

export function waypointValidateOp(proj: LoadedProject): Record<string, unknown> {
  const rep = validateNow(proj.file);
  const all = [...rep.errors, ...rep.warnings];
  const issues = all.filter((i) => /^E2[1-4]$/.test(i.code)).map((i) => ({ code: i.code, message: i.message }));
  return { kind: "waypoint-validate", count: issues.length, issues };
}
