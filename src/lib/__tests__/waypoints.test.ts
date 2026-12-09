// D2 waypoint graph ops: ids, auto-link, toggle, prune, load normalization.
import { describe, expect, it } from "vitest";
import {
  addWaypointNode,
  deleteWaypointNode,
  normalizeWaypoints,
  toggleWaypointLink,
  waypointOrphans,
} from "../waypoints";
import type { WaypointNode } from "../../types/entities";
import { useProject } from "../../store";
import { createEmptyMap } from "../newmap";
import type { ProjectFile } from "../projectFile";

const N = (id: string, pos: [number, number, number] = [0, 0, 0]): WaypointNode =>
  ({ id, pos, flags: 0, weight: 0, links: [] });

describe("waypoint graph", () => {
  it("hands out gap-tolerant ids", () => {
    const { nodes, id } = addWaypointNode([], [0, 0, 64]);
    expect(id).toBe("wp_1");
    expect(nodes).toHaveLength(1);
    expect(deleteWaypointNode(addWaypointNode(addWaypointNode([], [0, 0, 0]).nodes, [400, 0, 0]).nodes, "wp_1")).toHaveLength(1);
    // after deleting wp_1, the next id reuses the gap-safe max+1, not a dupe
    const after = deleteWaypointNode(nodes, "wp_1");
    expect(after).toHaveLength(0);
    expect(addWaypointNode([N("wp_1"), N("wp_3")], [8, 0, 0]).id).toBe("wp_4");
  });

  it("auto-links mutual edges to the nearest node within 400u", () => {
    let nodes: WaypointNode[] = [];
    let r = addWaypointNode(nodes, [0, 0, 64]);
    nodes = r.nodes;
    expect(nodes[0].links).toEqual([]);
    r = addWaypointNode(nodes, [100, 0, 64]);
    nodes = r.nodes;
    expect(nodes.find((n) => n.id === "wp_1")?.links).toEqual([{ to: "wp_2", forceJump: false }]);
    expect(nodes.find((n) => n.id === "wp_2")?.links).toEqual([{ to: "wp_1", forceJump: false }]);
    // beyond 400u: no link
    r = addWaypointNode(nodes, [5000, 0, 64]);
    expect(r.nodes.find((n) => n.id === r.id)?.links).toEqual([]);
    expect(waypointOrphans(r.nodes)).toContain(r.id);
    expect(waypointOrphans(r.nodes).has("wp_1")).toBe(false);
  });

  it("toggles mutual links on click-pairs, forceJump only forward", () => {
    let nodes = [N("wp_1"), N("wp_2")];
    nodes = toggleWaypointLink(nodes, "wp_1", "wp_2", true);
    expect(nodes.find((n) => n.id === "wp_1")?.links).toEqual([{ to: "wp_2", forceJump: true }]);
    expect(nodes.find((n) => n.id === "wp_2")?.links).toEqual([{ to: "wp_1", forceJump: false }]);
    // second click-pair removes both directions
    nodes = toggleWaypointLink(nodes, "wp_2", "wp_1");
    expect(nodes.find((n) => n.id === "wp_1")?.links).toEqual([]);
    expect(nodes.find((n) => n.id === "wp_2")?.links).toEqual([]);
    // self-links are no-ops
    expect(toggleWaypointLink(nodes, "wp_1", "wp_1")).toBe(nodes);
  });

  it("prunes dangling links on delete", () => {
    let nodes = [N("wp_1"), N("wp_2"), N("wp_3", [100, 0, 0])];
    nodes = toggleWaypointLink(toggleWaypointLink(nodes, "wp_1", "wp_2"), "wp_2", "wp_3");
    nodes = deleteWaypointNode(nodes, "wp_2");
    expect(nodes.map((n) => n.id)).toEqual(["wp_1", "wp_3"]);
    expect(nodes.every((n) => n.links.every((l) => l.to !== "wp_2"))).toBe(true);
  });

  it("normalizes loads: missing section, garbage, dangling links", () => {
    expect(normalizeWaypoints(undefined)).toEqual({ nodes: [] });
    expect(normalizeWaypoints({})).toEqual({ nodes: [] });
    expect(normalizeWaypoints({ nodes: "nope" })).toEqual({ nodes: [] });
    const good = normalizeWaypoints({
      nodes: [
        { id: "wp_1", pos: [0, 0, 64], flags: 16, weight: 0, links: [{ to: "wp_2", forceJump: true }, { to: "ghost" }] },
        { id: "wp_2", pos: [100, 0, 64] },
        { id: 7, pos: [0, 0, 0] },
      ],
    });
    expect(good.nodes).toHaveLength(2);
    expect(good.nodes[0].links).toEqual([{ to: "wp_2", forceJump: true }]); // ghost pruned
    expect(good.nodes[1].flags).toBe(0); // defaults filled
  });
});

describe("waypoint store wiring", () => {
  const blank = (name: string): ProjectFile => ({
    app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
    mapDoc: createEmptyMap(name, "empty"),
    siege: { mapName: name, teams: { team1: "A", team2: "B" }, blocks: {} },
    teamConfigs: {}, icarusScripts: [], presets: [],
  } as unknown as ProjectFile);
  it("adds, selects, links, flags, and undoes one step at a time", () => {
    const st = () => useProject.getState();
    st().loadProject(blank("wptest"));
    expect(st().mapDoc.waypoints.nodes).toEqual([]);
    const a = st().addWaypoint([0, 0, 64]);
    const b = st().addWaypoint([300, 0, 64]);
    expect(a).toBe("wp_1");
    expect(st().mapDoc.waypoints.nodes).toHaveLength(2);
    expect(st().selectedWaypoints).toEqual([b]); // latest drop selects
    // auto-link: within 400u, mutual + plain
    expect(st().mapDoc.waypoints.nodes[0].links).toEqual([{ to: "wp_2", forceJump: false }]);
    st().toggleWaypointLink(a!, b!, true); // auto-link exists → removed
    expect(st().mapDoc.waypoints.nodes[0].links).toEqual([]);
    st().toggleWaypointLink(a!, b!, true); // gone → re-added with forceJump
    expect(st().mapDoc.waypoints.nodes[0].links).toEqual([{ to: "wp_2", forceJump: true }]);
    expect(st().mapDoc.waypoints.nodes[1].links).toEqual([{ to: "wp_1", forceJump: false }]);
    st().setWaypointFlags(a!, 16);
    expect(st().mapDoc.waypoints.nodes[0].flags).toBe(16);
    st().undo(); // flags
    expect(st().mapDoc.waypoints.nodes[0].flags).toBe(0);
    st().undo(); // forceJump re-add
    expect(st().mapDoc.waypoints.nodes[0].links).toEqual([]);
    st().undo(); // link removal
    expect(st().mapDoc.waypoints.nodes[0].links).toEqual([{ to: "wp_2", forceJump: false }]);
    st().undo(); // second drop (link rides with it)
    expect(st().mapDoc.waypoints.nodes.map((n) => n.id)).toEqual(["wp_1"]);
    expect(st().mapDoc.waypoints.nodes[0].links).toEqual([]);
    st().undo(); // first drop
    expect(st().mapDoc.waypoints.nodes).toEqual([]);
    st().loadProject(blank("wptest2"));
  });

  it("bulk-deletes the selection in one undo step", () => {
    const st = () => useProject.getState();
    st().loadProject(blank("wpdel"));
    const a = st().addWaypoint([0, 0, 64]);
    st().addWaypoint([100, 0, 64]); // auto-links to a
    st().toggleWaypoint(a!, false);
    st().toggleWaypoint("wp_2", true);
    expect(st().selectedWaypoints).toEqual([a, "wp_2"]);
    st().deleteSelectedWaypoints();
    expect(st().mapDoc.waypoints.nodes).toEqual([]);
    expect(st().selectedWaypoints).toEqual([]);
    st().undo();
    expect(st().mapDoc.waypoints.nodes.map((n) => n.id)).toEqual(["wp_1", "wp_2"]);
    st().loadProject(blank("wpdel2"));
  });

  it("backfills waypoints on old saves", () => {
    const st = () => useProject.getState();
    const doc = createEmptyMap("old", "empty") as unknown as Record<string, unknown>;
    delete doc["waypoints"];
    st().loadProject({ ...blank("old"), mapDoc: doc } as never);
    expect(st().mapDoc.waypoints).toEqual({ nodes: [] });
    expect(() => st().addWaypoint([8, 0, 64])).not.toThrow();
    expect(st().mapDoc.waypoints.nodes).toHaveLength(1);
    st().loadProject(blank("old2"));
  });
});
