import { describe, expect, it } from "vitest";
import { boxBrush } from "../../src/lib/sample";
import type { Brush, EntityInstance, MapDoc } from "../../src/types/entities";
import { scanLayout, type LayoutGraph } from "../src/ops/layout-scan";

type Point = [number, number, number];
const box = (a: Point, b: Point, texture = "stone") => boxBrush(a, b, texture);
const slab = () => box([-64, -128, -16], [256, 128, 0]);
const map = (worldBrushes: Brush[], entities: EntityInstance[] = []): MapDoc => ({
  mapName: "scan", worldspawn: {}, worldBrushes, entities, waypoints: { nodes: [] },
});
const route = (end: Point = [192, 0, 0], via?: Point[], kind?: string): LayoutGraph => ({
  nodes: [{ id: "a", at: [0, 0, 0] }, { id: "b", at: end }],
  edges: [{ from: "a", to: "b", via, kind }],
});
const spawn = (id: string, origin: Point): EntityInstance => ({
  id, origin, classname: "info_player_siegeteam1", fields: {},
});

describe("static layout scan", () => {
  it("uses the full player width, follows bends and excludes blocked edges from reachability", () => {
    const doc = map([slab(), box([95, 14, 0], [96, 65, 80])]);
    const result = scanLayout(doc, route());
    expect(result.errors.join()).toMatch(/blocked.*world\[1\].*unreachable/);
    doc.layoutGraph = route();
    expect(scanLayout(doc)).toEqual(result);
    const bend = route([192, 0, 0], [[0, -64, 0], [192, -64, 0]]);
    expect(scanLayout(doc, bend)).toMatchObject({ errors: [], reachableNodes: 2 });
    bend.nodes.push({ id: "island", at: [0, 80, 0] });
    expect(scanLayout(doc, bend).errors).toEqual(["unreachable layout node island"]);
  });

  it("follows convex slopes, including the low end inside the ramp's bounding box", () => {
    const ramp = box([0, -64, -16], [192, 64, 96]);
    for (const p of ramp.planes) for (const v of [p.p1, p.p2, p.p3])
      if (v[2] === 96) v[2] = v[0] / 2;
    expect(scanLayout(map([ramp]), route([192, 0, 96])).errors).toEqual([]);
    const ceiling = box([80, -64, 104], [96, 64, 120]);
    expect(scanLayout(map([ramp, ceiling]), route([192, 0, 96])).errors.join()).toContain("headroom");
  });

  it("walks 16-unit stairs but rejects high risers and missing treads", () => {
    const stairs = (h: number) => Array.from({ length: 6 }, (_, i) =>
      box([32 * i, -64, -16], [32 * i + 32, 64, (i + 1) * h]));
    expect(scanLayout(map(stairs(16)), route([192, 0, 96])).errors).toEqual([]);
    expect(scanLayout(map(stairs(20)), route([192, 0, 120])).errors.length).toBeGreaterThan(0);
    expect(scanLayout(map(stairs(16).filter((_, i) => i !== 2 && i !== 3)), route([192, 0, 96])).errors.join())
      .toContain("unsupported");
  });

  it("ignores water and trigger brushes but identifies hazard overlap at a spawn and on a lane", () => {
    const trigger = box([-16, -24, 0], [128, 24, 64], "system/trigger");
    const doc = map([slab(), box([48, -32, 0], [72, 32, 88], "textures/embeemap_gameplay/water")],
      [spawn("red", [0, 0, 32]), { classname: "trigger_multiple", id: "t", fields: {}, brushes: [trigger] }]);
    expect(scanLayout(doc, route()).errors).toEqual([]);
    doc.entities[1].classname = "trigger_hurt";
    expect(scanLayout(doc, route()).errors.join()).toMatch(/spawn red.*hazard.*route.*hazard/);
  });

  it("checks lift approaches, stops, shaft clearance and link resolution", () => {
    const doc = map([box([-64, -64, -16], [64, 64, 0]), box([128, -64, 112], [256, 64, 128])], [
      { id: "lift", classname: "func_plat", fields: { height: "128", targetname: "lift1" },
        brushes: [box([64, -64, 112], [128, 64, 128])] },
      { id: "call", classname: "trigger_multiple", fields: { target: "lift1" } },
    ]);
    const graph = route([192, 0, 128], [[96, 0, 0], [96, 0, 128]], "lift");
    expect(scanLayout(doc, graph)).toMatchObject({ errors: [], movers: 1, links: 1 });
    doc.worldBrushes.push(box([80, -32, 80], [112, 32, 88]));
    doc.entities[1].fields.target = "missing";
    expect(scanLayout(doc, graph).errors.join()).toMatch(/missing target.*blocked/);
    doc.worldBrushes = [];
    expect(scanLayout(doc, graph).errors.join()).toContain("unsupported");
  });

  it("diagnoses zero door travel and missing controls without treating opening leaves as fixed walls", () => {
    const door = { id: "gate", classname: "func_door", fields: { targetname: "open", angle: "90", lip: "96" },
      brushes: [box([80, -48, 0], [96, 48, 120])] };
    const doc = map([slab()], [door]);
    expect(scanLayout(doc, route()).errors.join()).toContain("travel");
    door.fields.lip = "0";
    const result = scanLayout(doc, route());
    expect(result.errors).toEqual([]);
    expect(result.warnings.join()).toContain("incoming link");
  });

  it("reports straight lane obstructions as uncertain without a graph, but flags unsafe spawns", () => {
    const doc = map([slab(), box([48, -32, 0], [64, 32, 96])],
      [spawn("red", [0, 0, 32]), spawn("blue", [192, 0, 32])]);
    const result = scanLayout(doc);
    expect(result.errors).toEqual([]);
    expect(result.warnings.join()).toContain("straight lane red -> blue: blocked");
    expect(scanLayout(doc)).toEqual(result);
    doc.worldBrushes.push(box([-32, -32, 60], [32, 32, 72]));
    expect(scanLayout(doc).errors.join()).toContain("spawn red");
  });
});
