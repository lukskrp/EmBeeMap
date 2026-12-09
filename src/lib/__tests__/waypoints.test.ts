// D2 waypoint graph ops: ids, auto-link, toggle, prune, load normalization.
import { describe, expect, it } from "vitest";
import {
  addWaypointNode,
  checkWaypointEdge,
  deleteWaypointNode,
  normalizeWaypoints,
  serializeWaypointNetwork,
  toggleWaypointLink,
  waypointNodeInsideSolid,
  waypointNodeSupported,
  waypointOrphans,
  waypointSolids,
} from "../waypoints";
import type { WaypointNode } from "../../types/entities";
import { useProject } from "../../store";
import { createEmptyMap } from "../newmap";
import type { ProjectFile } from "../projectFile";
import { boxBrush } from "../sample";
import { validateProject } from "../validation";
import { applyValidationFix } from "../validationFixes";
import { createEmptySiege } from "../../types/siege";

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

describe("waypoint walkability (capsule edges + node placement)", () => {
  const T = "textures/x";
  const TRIG = "system/trigger";
  const floorAt = (x0: number, x1: number) => boxBrush([x0, -256, -16], [x1, 256, 0], T);
  const wallAt = (x: number) => boxBrush([x - 8, -256, 0], [x + 8, 256, 256], T);
  const solids = (extra: ReturnType<typeof boxBrush>[] = []) =>
    waypointSolids([floorAt(-512, 512), ...extra], []);

  it("walks open floor and tolerates ledges", () => {
    expect(checkWaypointEdge(solids(), [0, 0, 0], [400, 0, 0])).toEqual({ ok: true });
    // 16u step down stays supported (stairs/ledges pass)
    expect(checkWaypointEdge(solids(), [0, 0, 16], [64, 0, 0])).toEqual({ ok: true });
  });

  it("flags a wall in the capsule and reports where", () => {
    const r = checkWaypointEdge(solids([wallAt(200)]), [0, 0, 0], [400, 0, 0]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("blocked");
      expect(Math.round(r.t * 100)).toBeGreaterThan(30);
      expect(Math.round(r.t * 100)).toBeLessThan(70);
    }
  });

  it("flags voids after a >64u unsupported run", () => {
    // floor with a 256-wide pit: edge across it loses support mid-way
    const s = waypointSolids([floorAt(-512, -128), floorAt(128, 512)], []);
    const r = checkWaypointEdge(s, [-256, 0, 0], [256, 0, 0]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("gap");
  });

  it("ignores trigger volumes (they are not solid)", () => {
    // Trigger box standing on the floor: walking through it is fine.
    const trig = boxBrush([-64, -64, 0], [64, 64, 128], TRIG);
    expect(checkWaypointEdge(solids([trig]), [-256, 0, 0], [256, 0, 0])).toEqual({ ok: true });
  });

  it("rates node placement: inside-solid vs floating vs grounded", () => {
    const s = solids([wallAt(200)]);
    expect(waypointNodeInsideSolid(s, [200, 0, 64])).toBe(true);
    expect(waypointNodeInsideSolid(s, [0, 0, 64])).toBe(false);
    expect(waypointNodeSupported(s, [0, 0, 0])).toBe(true);
    expect(waypointNodeSupported(s, [0, 0, 500])).toBe(false);
  });
});

describe("waypoint load normalization", () => {
  it("handles missing sections, garbage, dangling links", () => {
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

describe("waypoint E-codes", () => {
  const T = "textures/x";
  const siege = () => createEmptySiege("w", "Team1", "Team2");
  const docOf = (boxes: Array<[[number, number, number], [number, number, number]]>, nodes: WaypointNode[]) => ({
    ...createEmptyMap("w", "empty"),
    worldBrushes: boxes.map(([mn, mx]) => boxBrush(mn, mx, T)),
    waypoints: { nodes },
  });
  const N = (id: string, pos: [number, number, number], links: WaypointNode["links"] = []): WaypointNode =>
    ({ id, pos, flags: 0, weight: 0, links });

  it("stays silent with no waypoints", () => {
    expect(validateProject(docOf([], []), siege()).filter((i) => /^E2[1-4]$/.test(i.code))).toEqual([]);
  });

  it("E21 orphans with a link-nearest fix", () => {
    const doc = docOf(
      [[[-512, -512, -16], [512, 512, 0]]],
      [N("wp_1", [0, 0, 0]), N("wp_2", [500, 0, 0])]
    );
    const e21 = validateProject(doc, siege()).filter((i) => i.code === "E21");
    expect(e21).toHaveLength(2);
    expect(e21[0].fix).toMatchObject({ kind: "waypoint-link-nearest" });
    const snap = { mapDoc: doc, presets: [] };
    const r = applyValidationFix(snap, e21[0].fix!);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.applied).toContain("wp_1 ↔ wp_2");
      const again = validateProject(r.snapshot.mapDoc, siege()).filter((i) => i.code === "E21");
      expect(again).toHaveLength(0); // linked both ways now
    }
  });

  it("E22 blocked edge with a split fix", () => {
    const doc = docOf(
      [
        [[-512, -512, -16], [512, 512, 0]],
        [[192, -512, 0], [208, 512, 256]], // 16-thick wall across the trail
      ],
      [N("wp_1", [0, 0, 0], [{ to: "wp_2", forceJump: false }]), N("wp_2", [400, 0, 0], [{ to: "wp_1", forceJump: false }])]
    );
    const e22 = validateProject(doc, siege()).filter((i) => i.code === "E22");
    expect(e22).toHaveLength(1);
    expect(e22[0].message).toContain("blocked");
    expect(e22[0].fix).toMatchObject({ kind: "waypoint-split-edge" });
    const r = applyValidationFix({ mapDoc: doc, presets: [] }, e22[0].fix!);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const names = r.snapshot.mapDoc.waypoints.nodes.map((n) => n.id);
      expect(names).toEqual(["wp_1", "wp_2", "wp_3"]);
      expect(r.snapshot.mapDoc.waypoints.nodes[0].links).toEqual([{ to: "wp_3", forceJump: false }]);
      // splitting twice is a no-op error, not a mess
      const r2 = applyValidationFix(r.snapshot, e22[0].fix!);
      expect(r2.ok).toBe(false);
    }
  });

  it("E22 void gaps get no auto-fix (mark forceJump or reroute by hand)", () => {
    const doc = docOf(
      [
        [[-512, -512, -16], [-128, 512, 0]],
        [[128, -512, -16], [512, 512, 0]],
      ],
      [N("wp_1", [-256, 0, 0], [{ to: "wp_2", forceJump: false }]), N("wp_2", [256, 0, 0], [{ to: "wp_1", forceJump: false }])]
    );
    const e22 = validateProject(doc, siege()).filter((i) => i.code === "E22");
    expect(e22).toHaveLength(1);
    expect(e22[0].message).toContain("void");
    expect(e22[0].fix).toBeUndefined();
  });

  it("E23 flags >400u gaps without one-way flags, then converges via splits", () => {
    const doc = docOf(
      [[[-512, -512, -16], [512, 512, 0]]],
      [N("wp_1", [-400, 0, 0], [{ to: "wp_2", forceJump: false }]), N("wp_2", [400, 0, 0], [{ to: "wp_1", forceJump: false }])]
    );
    let cur = doc;
    const e23 = validateProject(cur, siege()).filter((i) => i.code === "E23");
    expect(e23).toHaveLength(1);
    expect(e23[0].message).toContain("800u");
    const r = applyValidationFix({ mapDoc: cur, presets: [] }, e23[0].fix!);
    expect(r.ok).toBe(true);
    if (r.ok) {
      cur = r.snapshot.mapDoc;
      // 800 -> 2x400: at the threshold, quiet (only strictly-greater warns)
      expect(validateProject(cur, siege()).filter((i) => i.code === "E23")).toHaveLength(0);
    }
  });

  it("E23 stays quiet for one-way and forceJump edges", () => {
    const oneWay = (flags: number): WaypointNode => ({ id: "wp_1", pos: [-400, 0, 0] as [number, number, number], flags, weight: 0, links: [{ to: "wp_2", forceJump: false }] });
    const far = (flags = 0): WaypointNode => ({ id: "wp_2", pos: [400, 0, 0] as [number, number, number], flags, weight: 0, links: [{ to: "wp_1", forceJump: false }] });
    const doc = docOf([[[-512, -512, -16], [512, 512, 0]]], [oneWay(0x4000), far()]);
    expect(validateProject(doc, siege()).filter((i) => i.code === "E23")).toHaveLength(0);
    const fjump = docOf(
      [[[-512, -512, -16], [512, 512, 0]]],
      [{ ...oneWay(0), links: [{ to: "wp_2", forceJump: true }] }, far()]
    );
    const codes = validateProject(fjump, siege()).map((i) => i.code);
    expect(codes).not.toContain("E23");
    expect(codes).not.toContain("E22");
  });

  it("E24 flags inside-solid and floating nodes with a delete fix", () => {
    const doc = docOf(
      [
        [[-512, -512, -16], [512, 512, 0]],
        [[192, -64, 0], [208, 64, 256]],
      ],
      [
        N("wp_1", [200, 0, 64]),
        N("wp_2", [0, 0, 500]),
        N("wp_3", [0, 0, 0]),
      ]
    );
    const e24 = validateProject(doc, siege()).filter((i) => i.code === "E24");
    expect(e24.map((i) => i.message)).toEqual([
      expect.stringContaining("wp_1") && expect.stringContaining("inside solid"),
      expect.stringContaining("wp_2") && expect.stringContaining("no floor"),
    ]);
    const r = applyValidationFix({ mapDoc: doc, presets: [] }, e24[0].fix!);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.snapshot.mapDoc.waypoints.nodes.map((n) => n.id)).toEqual(["wp_2", "wp_3"]);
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
});

describe("waypoint .wnt export (D4)", () => {
  it("serializes dense indices, neighbors, forceJump suffixes, and disttonext", () => {
    const text = serializeWaypointNetwork({ nodes: [
      { id: "wp_1", pos: [0, 0, 0], flags: 16, weight: 0, links: [{ to: "wp_2", forceJump: false }] },
      { id: "wp_2", pos: [300, 0, 0], flags: 0, weight: 5, links: [{ to: "wp_1", forceJump: false }, { to: "wp_3", forceJump: true }] },
      { id: "wp_3", pos: [300, 400, 0], flags: 0, weight: 0, links: [] },
    ] });
    const lines = text.trim().split("\n");
    expect(lines).toHaveLength(3);
    // index flags weight (x y z) { neighbors } disttonext, %f floats
    expect(lines[0]).toBe("0 16 0.000000 (0.000000 0.000000 0.000000) { 1 } 300.000000");
    expect(lines[1]).toBe("1 0 5.000000 (300.000000 0.000000 0.000000) { 0 2-999 } 400.000000");
    expect(lines[2]).toBe("2 0 0.000000 (300.000000 400.000000 0.000000) { } 0.000000");
  });

  it("returns empty text for an empty graph (pack skips the sidecar)", () => {
    expect(serializeWaypointNetwork({ nodes: [] })).toBe("");
  });

  it("drops links to missing nodes from the neighbor list", () => {
    const text = serializeWaypointNetwork({ nodes: [
      { id: "wp_1", pos: [0, 0, 0], flags: 0, weight: 0, links: [{ to: "ghost", forceJump: false }] },
    ] });
    expect(text.trim()).toBe("0 0 0.000000 (0.000000 0.000000 0.000000) { } 0.000000");
  });
});
