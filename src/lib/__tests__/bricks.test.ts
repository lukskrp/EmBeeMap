import { describe, expect, it } from "vitest";
import { BRICK_DEFS, brickDef, brickIdFromRef, buildBrickBrush, buildBrickBrushes, describeBrush, isBrickRef, brickRef, type V3 } from "../bricks";
import { brushBBox, brushHasVolume } from "../gizmo";

describe("lego bricks", () => {
  it("defines the 21-brick set in two place-tab groups, all on-grid", () => {
    expect(BRICK_DEFS.map((b) => b.id)).toEqual(["floor", "wall", "cube", "step", "doorway", "tallpillar", "partition", "windowwall", "corner", "dais", "stairs", "crate", "supply", "counter", "table", "stool", "booth", "bollard", "bridge", "barrel", "lantern"]);
    expect(BRICK_DEFS.filter((b) => b.group === "structures").map((b) => b.id)).toEqual(["floor", "wall", "cube", "step", "doorway", "tallpillar", "partition", "windowwall", "corner", "dais", "stairs"]);
    expect(BRICK_DEFS.filter((b) => b.group === "props").map((b) => b.id)).toEqual(["crate", "supply", "counter", "table", "stool", "booth", "bollard", "bridge", "barrel", "lantern"]);
    expect(BRICK_DEFS.find((b) => b.id === "floor")?.size).toEqual([512, 512, 16]);
    expect(BRICK_DEFS.find((b) => b.id === "wall")?.size).toEqual([512, 16, 256]);
    expect(BRICK_DEFS.find((b) => b.id === "cube")?.size).toEqual([128, 128, 128]);
    expect(BRICK_DEFS.find((b) => b.id === "step")?.size).toEqual([128, 128, 64]);
    for (const b of BRICK_DEFS) {
      expect(b.size.every((v) => v % 8 === 0)).toBe(true);
      for (const p of b.parts ?? [{ size: b.size, offset: [0, 0, 0] as const }]) {
        expect(p.size.every((v) => v % 8 === 0)).toBe(true);
        expect(p.offset.every((v) => v % 8 === 0)).toBe(true);
      }
      expect(b.texture).toBeTruthy();
    }
  });

  it("round-trips refs", () => {
    expect(isBrickRef(brickRef("floor"))).toBe(true);
    expect(isBrickRef("light")).toBe(false);
    expect(brickIdFromRef("brick:wall")).toBe("wall");
    expect(brickIdFromRef("light")).toBeNull();
    expect(brickIdFromRef(null)).toBeNull();
    expect(() => brickDef("nope")).toThrow();
  });

  it("lantern: diamond pole + teal mirror head, drops yawed 45°", () => {
    const def = brickDef("lantern");
    expect(def.size).toEqual([32, 32, 96]);
    expect(def.defaultYaw).toBe(45);
    const brushes = buildBrickBrushes([0, 0, 0], def, def.texture, 0);
    expect(brushes).toHaveLength(2);
    expect(brushBBox(brushes[0])).toEqual({ min: [-8, -8, 0], max: [8, 8, 64] });
    expect(brushBBox(brushes[1])).toEqual({ min: [-16, -16, 64], max: [16, 16, 96] });
    expect(new Set(brushes[0].planes.map((p) => p.texture))).toEqual(new Set(["textures/embeemap_starter/gold"]));
    expect(new Set(brushes[1].planes.map((p) => p.texture))).toEqual(new Set(["textures/embeemap_starter/teal"]));
    // 45° default yaw keeps the head footprint square and compact
    const yawed = buildBrickBrushes([0, 0, 0], def, def.texture, def.defaultYaw ?? 0);
    const bb = brushBBox(yawed[1]);
    expect(Math.abs((bb!.max[0] - bb!.min[0]) - (bb!.max[1] - bb!.min[1]))).toBeLessThan(0.01);
    expect(bb!.max[0] - bb!.min[0]).toBeLessThan(46);
  });

  it("centers the footprint on the drop, base at drop Z", () => {
    const b = buildBrickBrush([0, 0, 0], [512, 512, 16], "textures/yavin/floor01");
    expect(brushBBox(b)).toEqual({ min: [-256, -256, 0], max: [256, 256, 16] });
    const wall = buildBrickBrush([96, 200, 32], [512, 16, 256], "textures/yavin/wall01");
    expect(brushBBox(wall)).toEqual({ min: [-160, 192, 32], max: [352, 208, 288] });
  });

  it("stacks: dropping on a slab top starts the next slab there", () => {
    const b = buildBrickBrush([0, 0, 16], [512, 512, 16], "textures/yavin/floor01");
    expect(brushBBox(b)?.min[2]).toBe(16);
  });

  it("drops a blocky barrel as a 3-part tapered stack", () => {
    const parts = buildBrickBrushes([0, 0, 0], brickDef("barrel"), "x");
    expect(parts).toHaveLength(3);
    expect(parts.map((b) => brushBBox(b))).toEqual([
      { min: [-24, -24, 0], max: [24, 24, 32] },
      { min: [-32, -32, 32], max: [32, 32, 64] },
      { min: [-24, -24, 64], max: [24, 24, 96] }
    ]);
    for (const b of parts) expect(brushHasVolume(b)).toBe(true);
  });

  it("names the new props in plain language", () => {
    expect(describeBrush(buildBrickBrush([0, 0, 0], [64, 64, 64], "x"))).toBe("Crate");
    expect(describeBrush(buildBrickBrush([0, 0, 0], [128, 64, 64], "x"))).toBe("Supply box");
  });
  it("drops doorway frames as 3 convex parts with a walkable opening", () => {
    const parts = buildBrickBrushes([0, 0, 0], brickDef("doorway"), "textures/yavin/wall01");
    expect(parts).toHaveLength(3);
    const boxes = parts.map((b) => brushBBox(b)!);
    // jambs stand full height on both sides of a 128-wide gap
    expect(boxes[0]).toEqual({ min: [-256, -8, 0], max: [-64, 8, 256] });
    expect(boxes[1]).toEqual({ min: [64, -8, 0], max: [256, 8, 256] });
    // lintel spans the gap above a 192-tall opening
    expect(boxes[2]).toEqual({ min: [-64, -8, 192], max: [64, 8, 256] });
    // every part stays convex-valid
    for (const b of parts) expect(brushHasVolume(b)).toBe(true);
  });

  it("drops a window wall as jambs + sill + header with a real opening", () => {
    const boxes = buildBrickBrushes([0, 0, 0], brickDef("windowwall"), "x").map((b) => brushBBox(b)!);
    expect(boxes).toEqual([
      { min: [-256, -8, 0], max: [-64, 8, 256] },
      { min: [64, -8, 0], max: [256, 8, 256] },
      { min: [-64, -8, 0], max: [64, 8, 96] },
      { min: [-64, -8, 192], max: [64, 8, 256] },
    ]);
  });

  it("drops an L-corner as two touching (never overlapping) arms", () => {
    const boxes = buildBrickBrushes([0, 0, 0], brickDef("corner"), "x").map((b) => brushBBox(b)!);
    expect(boxes).toEqual([
      { min: [-128, 112, 0], max: [128, 128, 256] },
      { min: [112, -128, 0], max: [128, 112, 256] },
    ]);
  });

  it("drops a staircase as four ascending solid steps", () => {
    const boxes = buildBrickBrushes([0, 0, 0], brickDef("stairs"), "x").map((b) => brushBBox(b)!);
    expect(boxes).toEqual([
      { min: [-256, -64, 0], max: [-128, 64, 32] },
      { min: [-128, -64, 0], max: [0, 64, 64] },
      { min: [0, -64, 0], max: [128, 64, 96] },
      { min: [128, -64, 0], max: [256, 64, 128] },
    ]);
  });

  it("drops cantina furniture: table, booth bench, counter line", () => {
    const table = buildBrickBrushes([0, 0, 0], brickDef("table"), "x").map((b) => brushBBox(b)!);
    expect(table).toEqual([
      { min: [-64, -64, 64], max: [64, 64, 80] },
      { min: [-16, -16, 0], max: [16, 16, 64] },
    ]);
    const booth = buildBrickBrushes([0, 0, 0], brickDef("booth"), "x").map((b) => brushBBox(b)!);
    expect(booth).toEqual([
      { min: [-64, -32, 0], max: [64, 16, 48] },
      { min: [-64, 16, 0], max: [64, 32, 96] },
    ]);
    const counter = buildBrickBrushes([0, 0, 0], brickDef("counter"), "x");
    expect(brushBBox(counter[0])).toEqual({ min: [-128, -32, 0], max: [128, 32, 96] });
  });

  it("drops single-box solids with exact footprints", () => {
    const cases: Array<[string, { min: V3; max: V3 }]> = [
      ["tallpillar", { min: [-64, -64, 0], max: [64, 64, 512] }],
      ["partition", { min: [-256, -8, 0], max: [256, 8, 128] }],
      ["dais", { min: [-128, -128, 0], max: [128, 128, 32] }],
      ["stool", { min: [-24, -24, 0], max: [24, 24, 48] }],
      ["bollard", { min: [-16, -16, 0], max: [16, 16, 64] }],
      ["bridge", { min: [-128, -32, 0], max: [128, 32, 16] }],
    ];
    for (const [id, want] of cases) {
      const parts = buildBrickBrushes([0, 0, 0], brickDef(id), "x");
      expect(parts).toHaveLength(1);
      expect(brushBBox(parts[0])).toEqual(want);
      expect(brushHasVolume(parts[0])).toBe(true);
    }
  });

  it("yaws the whole set about the drop point (90° turns X into Y)", () => {
    const wall = buildBrickBrushes([0, 0, 0], brickDef("wall"), "x", 90);
    expect(wall).toHaveLength(1);
    expect(brushBBox(wall[0])?.min[0]).toBeCloseTo(-8, 9);
    expect(brushBBox(wall[0])?.max[0]).toBeCloseTo(8, 9);
    expect(brushBBox(wall[0])?.min[1]).toBe(-256);
    expect(brushBBox(wall[0])?.max[1]).toBe(256);
    // 30° stops stay valid volumes
    const tilted = buildBrickBrushes([0, 0, 0], brickDef("doorway"), "x", 30);
    expect(tilted).toHaveLength(3);
    for (const b of tilted) expect(brushHasVolume(b)).toBe(true);
    // yaw 0 is the unrotated set
    expect(buildBrickBrushes([0, 0, 0], brickDef("wall"), "x", 0).map(brushBBox))
      .toEqual(buildBrickBrushes([0, 0, 0], brickDef("wall"), "x").map(brushBBox));
  });

  it("rejects degenerate sizes", () => {
    expect(() => buildBrickBrush([0, 0, 0], [0, 0, 0], "x")).toThrow();
  });

  it("names brushes in plain language", () => {
    expect(describeBrush(buildBrickBrush([0, 0, 0], [512, 512, 16], "textures/yavin/floor01"))).toBe("Floor slab");
    expect(describeBrush(buildBrickBrush([0, 0, 0], [512, 16, 256], "textures/yavin/wall01"))).toBe("Wall");
    expect(describeBrush(buildBrickBrush([0, 0, 0], [128, 128, 128], "x"))).toBe("Cube / pillar");
    expect(describeBrush(buildBrickBrush([0, 0, 0], [200, 96, 48], "x"))).toBe("200×96×48 brush");
    // trigger-textured volumes report by purpose, not size
    const trig = buildBrickBrush([0, 0, 0], [128, 128, 128], "system/trigger");
    expect(describeBrush(trig)).toBe("trigger volume");
    expect(describeBrush({ planes: [] })).toBe("brush");
  });
});
