// Cordon/region compile: AABB clipping + entity selection rules.
import { describe, expect, it } from "vitest";
import { clipBrushToBox } from "../clip";
import { buildCordonDoc } from "../cordon";
import { createBoxBrush } from "../paint";
import type { MapDoc } from "../../types/entities";

const box = (x: number, y: number, z: number, s = 64) =>
  createBoxBrush([x, y, z], [x + s, y + s, z + 32], "textures/embeemap_starter/rock");

function doc(): MapDoc {
  return {
    mapName: "cordon",
    worldspawn: { classname: "worldspawn" },
    worldBrushes: [box(0, 0, 0), box(1000, 1000, 0)],
    entities: [
      { id: "in1", classname: "light", origin: [100, 100, 100], fields: { classname: "light", origin: "100 100 100" } },
      { id: "out1", classname: "light", origin: [2000, 2000, 100], fields: { classname: "light", origin: "2000 2000 100" } },
    ],
    waypoints: { nodes: [] },
  };
}

describe("clipBrushToBox", () => {
  it("crops crossing brushes with per-face textures kept", () => {
    const out = clipBrushToBox(box(0, 0, 0), [32, 32, 0], [200, 200, 64])!;
    expect(out).not.toBeNull();
    const xs = out!.planes.flatMap((p) => [p.p1[0], p.p2[0], p.p3[0]]);
    expect(Math.min(...xs)).toBe(32);
    expect(Math.max(...xs)).toBe(64);
    expect(new Set(out!.planes.map((p) => p.texture))).toEqual(new Set(["textures/embeemap_starter/rock"]));
  });

  it("rejects misses, slivers, and non-axis-aligned input", () => {
    expect(clipBrushToBox(box(0, 0, 0), [500, 500, 0], [600, 600, 64])).toBeNull();
    expect(clipBrushToBox(box(0, 0, 0), [60, 0, 0], [200, 200, 64])).toBeNull(); // 4u sliver
  });
});

describe("buildCordonDoc", () => {
  it("keeps inside geometry, clips crossers, drops outsiders, selects entities", () => {
    const r = buildCordonDoc(doc(), { min: [-100, -100, -100], max: [500, 500, 200] });
    expect(r.worldKept).toBe(1);
    expect(r.worldClipped).toBe(0);
    expect(r.worldDropped).toBe(1);
    expect(r.entities).toBe(1);
    expect(r.mapDoc.entities.map((e) => e.id)).toEqual(["in1"]);
    expect(r.mapDoc.worldspawn).toEqual(doc().worldspawn);
    // crossing brush gets clipped to the region
    const r2 = buildCordonDoc(
      { mapName: "c", worldspawn: {}, worldBrushes: [box(400, 0, 0, 200)], entities: [], waypoints: { nodes: [] } },
      { min: [0, 0, 0], max: [500, 500, 200] }
    );
    expect(r2.worldClipped).toBe(1);
    const xs = r2.mapDoc.worldBrushes[0].planes.flatMap((p) => [p.p1[0], p.p2[0], p.p3[0]]);
    expect(Math.max(...xs)).toBe(500);
  });

  it("empty regions report zero brushes", () => {
    const r = buildCordonDoc(doc(), { min: [5000, 5000, 5000], max: [5100, 5100, 5100] });
    expect(r.worldKept + r.worldClipped).toBe(0);
    expect(r.mapDoc.worldBrushes).toHaveLength(0);
  });
});
