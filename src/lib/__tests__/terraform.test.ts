import { describe, expect, it } from "vitest";
import { createBoxBrush } from "../paint";
import { brushBBox } from "../gizmo";
import { rotateBrushYaw } from "../gizmo";
import { planTerraformStroke, setTopHeight, terraformEmptyReason, topCenter, topFaceIndex } from "../terraform";
import { useProject } from "../../store";
import type { Brush } from "../../types/entities";

const S = () => useProject.getState();

const slab = (x0: number, y0: number, h = 16): Brush =>
  createBoxBrush([x0, y0, 0], [x0 + 256, y0 + 256, h], "textures/kenney/orange_floor");

describe("terraform math", () => {
  it("finds the upward face of a slab", () => {
    const b = slab(0, 0);
    const idx = topFaceIndex(b);
    expect(idx).toBeGreaterThanOrEqual(0);
    const tc = topCenter(b)!;
    expect(tc.center[0]).toBeCloseTo(128, 5);
    expect(tc.center[1]).toBeCloseTo(128, 5);
    expect(tc.z).toBeCloseTo(16, 5);
  });

  it("raises a slab top by absolute height, keeping the footprint", () => {
    const raised = setTopHeight(slab(0, 0), 48);
    const bb = brushBBox(raised)!;
    expect(bb.min).toEqual([0, 0, 0]);
    expect(bb.max).toEqual([256, 256, 48]);
    expect(topCenter(raised)!.z).toBeCloseTo(48, 5);
  });

  it("works on yawed diamond tiles (yaw never tilts the top)", () => {
    const yawed = rotateBrushYaw(slab(0, 0), [128, 128, 0], 45);
    expect(topFaceIndex(yawed)).toBeGreaterThanOrEqual(0);
    const raised = setTopHeight(yawed, 32);
    expect(topCenter(raised)!.z).toBeCloseTo(32, 5);
  });

  it("raises only tiles inside the brush with falloff", () => {
    const brushes = [slab(0, 0), slab(512, 0)];
    const cells = planTerraformStroke(brushes, {
      center: [128, 128], radius: 256, mode: "raise", strength: 16, falloff: "linear",
    });
    expect(cells).toHaveLength(1);
    expect(cells[0].index).toBe(0);
    expect(cells[0].newZ).toBe(32);
  });

  it("lowers toward a pothole and clamps at the minimum thickness", () => {
    const brushes = [slab(0, 0)];
    const cells = planTerraformStroke(brushes, {
      center: [128, 128], radius: 128, mode: "lower", strength: 64, falloff: "linear",
    });
    // 16 - 64 would invert the slab: clamp to 0 + 8 min thickness.
    expect(cells).toHaveLength(1);
    expect(cells[0].newZ).toBe(8);
  });

  it("smooths toward the weighted mean, capped by strength", () => {
    const low = slab(0, 0);
    const high = setTopHeight(slab(512, 0), 48);
    const cells = planTerraformStroke([low, high], {
      center: [256, 128], radius: 512, mode: "smooth", strength: 8, falloff: "linear",
    });
    expect(cells).toHaveLength(2);
    // Weighted mean of 16 and 48 with linear falloff at this center.
    const byIndex = new Map(cells.map((c) => [c.index, c.newZ]));
    expect(byIndex.get(0)).toBeGreaterThan(16);
    expect(byIndex.get(1)).toBeLessThan(48);
    expect(Math.abs(byIndex.get(0)! - 16)).toBeLessThanOrEqual(8);
    expect(Math.abs(byIndex.get(1)! - 48)).toBeLessThanOrEqual(8);
  });

  it("flattens every tile in radius to the target height", () => {
    const brushes = [slab(0, 0), setTopHeight(slab(512, 0), 48), slab(1024, 0)];
    const cells = planTerraformStroke(brushes, {
      center: [256, 128], radius: 800, mode: "flatten", strength: 16,
      falloff: "linear", targetHeight: 24,
    });
    expect(cells).toHaveLength(2);
    for (const c of cells) expect(c.newZ).toBe(24);
  });

  it("skips walls via the slab-thickness cap", () => {
    const wall = createBoxBrush([0, 0, 0], [512, 16, 256], "textures/kenney/orange_wall");
    const cells = planTerraformStroke([wall], {
      center: [256, 8], radius: 256, mode: "raise", strength: 16, falloff: "linear",
    });
    expect(cells).toHaveLength(0);
  });

  it("leaves an isolated tile alone when sloping", () => {
    const cells = planTerraformStroke([slab(0, 0)], {
      center: [128, 128], radius: 512, mode: "slope", strength: 64, falloff: "smooth",
    });
    expect(cells).toEqual([]);
  });

  it("stitches a staircase into tilted ramps", () => {
    const low = slab(0, 0); // top 16
    const mid = setTopHeight(slab(256, 0), 48); // top 48
    const high = setTopHeight(slab(512, 0), 80); // top 80
    const brushes = [low, mid, high];
    const cells = planTerraformStroke(brushes, {
      center: [384, 128], radius: 640, mode: "slope", strength: 64, falloff: "smooth", maxSlab: 128,
    });
    expect(cells.length).toBe(3);
    const byIndex = new Map(cells.map((c) => [c.index, c]));
    // Middle tile tilts up toward the high neighbor.
    const midCell = byIndex.get(1)!;
    expect(midCell.top).toBeDefined();
    const xs = midCell.top!.map((p) => p[0]);
    const zs = midCell.top!.map((p) => p[2]);
    const east = Math.max(...zs.filter((_, i) => xs[i] === Math.max(...xs)));
    const west = Math.min(...zs.filter((_, i) => xs[i] === Math.min(...xs)));
    expect(east).toBeGreaterThan(west);
  });

  it("relaxes a lone spike toward its flat neighbors", () => {
    const flat = [slab(0, 256), slab(512, 256), slab(256, 0), slab(256, 512)];
    const spike = setTopHeight(slab(256, 256), 96);
    const brushes = [...flat, spike];
    const cells = planTerraformStroke(brushes, {
      center: [384, 384], radius: 640, mode: "slope", strength: 64, falloff: "smooth", maxSlab: 128,
    });
    const spikeCell = cells.find((c) => c.index === 4)!;
    expect(spikeCell).toBeDefined();
    expect(spikeCell.newZ).toBeLessThan(96);
    expect(spikeCell.newZ).toBeGreaterThan(16);
  });

  it("caps runaway gradients instead of writing slivers", () => {
    const low = slab(0, 0); // top 16
    const cliff = createBoxBrush([256, 0, 784], [512, 256, 800], "textures/kenney/orange_floor");
    const cells = planTerraformStroke([low, cliff], {
      center: [128, 128], radius: 640, mode: "slope", strength: 512, falloff: "linear",
    });
    const lowCell = cells.find((c) => c.index === 0)!;
    expect(lowCell.top).toBeDefined();
    // Gradient of the written plane stays within the cap (plus snap slack).
    const [a, b, c] = lowCell.top!;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz = Math.abs(nz / len);
    expect(Math.hypot(nx, ny) / nz).toBeLessThanOrEqual(2.1);
    // ...and it actually tilted toward the high neighbor.
    expect(Math.max(a[2], b[2], c[2])).toBeGreaterThan(16);
  });

  it("lifts (never inverts) a floating tile stitched down to the ground", () => {
    const floating = createBoxBrush([0, 0, 100], [256, 256, 116], "textures/kenney/orange_floor");
    const ground = slab(256, 0);
    const cells = planTerraformStroke([floating, ground], {
      center: [128, 128], radius: 640, mode: "slope", strength: 512, falloff: "linear",
    });
    // The fit wants to dive below the slab's own bottom to reach the ground;
    // the plan lifts it instead so the lowest corner rests on the base.
    const cell = cells.find((c) => c.index === 0);
    expect(cell).toBeDefined();
    expect(Math.min(...cell!.top!.map((p) => p[2]))).toBeGreaterThanOrEqual(100);
    // The ground slab itself still stitches up toward its neighbor.
    expect(cells.find((c) => c.index === 1)).toBeDefined();
  });
});

describe("terraform store", () => {
  function reset() {
    S().clearHistory();
    S().clearSelection();
    S().setTool("select");
  }

  it("raises a slab top through the store and undoes it", () => {
    reset();
    const base = S().mapDoc.worldBrushes.length;
    S().addWorldBrush(createBoxBrush([5000, 5000, 0], [5256, 5000 + 256, 16], "textures/kenney/orange_floor"));
    const r = S().terraformStroke([{ index: base, newZ: 48 }]);
    expect(r).toEqual({ applied: 1, skipped: 0 });
    expect(brushBBox(S().mapDoc.worldBrushes[base])!.max[2]).toBe(48);
    expect(S().undoDepth).toBe(2); // add + one terraform step
    S().undo();
    expect(brushBBox(S().mapDoc.worldBrushes[base])!.max[2]).toBe(16);
    S().undo();
    expect(S().mapDoc.worldBrushes.length).toBe(base);
    reset();
  });

  it("skips strokes that would interpenetrate solids", () => {
    reset();
    const base = S().mapDoc.worldBrushes.length;
    // Two stacked slabs: growing the lower one into the upper one is blocked.
    S().addWorldBrush(createBoxBrush([5200, 5200, 0], [5456, 5456, 16], "textures/kenney/orange_floor"));
    S().addWorldBrush(createBoxBrush([5200, 5200, 16], [5456, 5456, 32], "textures/kenney/orange_floor"));
    const r = S().terraformStroke([
      { index: base, newZ: 64 },
      { index: base + 1, newZ: 48 },
    ]);
    expect(r.applied).toBe(1);
    expect(r.skipped).toBe(1);
    expect(brushBBox(S().mapDoc.worldBrushes[base + 1])!.max[2]).toBe(48);
    S().undo(); // terraform
    S().undo(); // upper slab
    S().undo(); // lower slab
    expect(S().mapDoc.worldBrushes.length).toBe(base);
    reset();
  });

  it("commits fitted slope planes and undoes them", () => {
    reset();
    const base = S().mapDoc.worldBrushes.length;
    S().addWorldBrush(createBoxBrush([7000, 7000, 0], [7256, 7000 + 256, 16], "textures/kenney/orange_floor"));
    S().addWorldBrush(createBoxBrush([7256, 7000, 0], [7512, 7000 + 256, 48], "textures/kenney/orange_floor"));
    const plan = planTerraformStroke(S().mapDoc.worldBrushes, {
      center: [7150, 7128], radius: 640, mode: "slope", strength: 64, falloff: "smooth", maxSlab: 128,
    });
    expect(plan.length).toBe(2);
    expect(plan.every((c) => c.top !== undefined)).toBe(true);
    const r = S().terraformStroke(plan.map((c) => ({ index: c.index, newZ: c.newZ, top: c.top })));
    expect(r).toEqual({ applied: 2, skipped: 0 });
    // The low tile now tilts up toward its raised neighbor.
    const tilted = S().mapDoc.worldBrushes[base];
    const idx = topFaceIndex(tilted);
    expect(idx).toBeGreaterThanOrEqual(0);
    const zs = [tilted.planes[idx].p1[2], tilted.planes[idx].p2[2], tilted.planes[idx].p3[2]];
    expect(Math.max(...zs)).toBeGreaterThan(Math.min(...zs));
    S().undo();
    expect(brushBBox(S().mapDoc.worldBrushes[base])!.max[2]).toBe(16);
    S().undo();
    S().undo();
    expect(S().mapDoc.worldBrushes.length).toBe(base);
    reset();
  });

  it("lays a patch in one undo step and skips overlapping tiles", () => {
    reset();
    const base = S().mapDoc.worldBrushes.length;
    const r = S().terrainPatch({ cx: 6000, cy: 6000, tilesX: 3, tilesY: 2, tile: 64, baseZ: 0, texture: "textures/kenney/orange_floor" });
    expect(r).toEqual({ placed: 6, skipped: 0 });
    expect(S().mapDoc.worldBrushes.length).toBe(base + 6);
    expect(S().selectedWorld).toHaveLength(6);
    expect(S().undoDepth).toBe(1);
    S().undo();
    expect(S().mapDoc.worldBrushes.length).toBe(base);
    reset();
  });

  it("wide slabs sculpt when the tall cap is lifted", () => {
    // A 128u "big block": skipped by default, sculptable with a lifted cap —
    // the Tall solids toolbar toggle passes Infinity for exactly this.
    const brushes = [slab(0, 0, 128)];
    expect(planTerraformStroke(brushes, {
      center: [128, 128], radius: 256, mode: "raise", strength: 16, falloff: "linear", maxSlab: 64,
    })).toHaveLength(0);
    const tall = planTerraformStroke(brushes, {
      center: [128, 128], radius: 256, mode: "raise", strength: 16, falloff: "linear", maxSlab: Infinity,
    });
    expect(tall).toHaveLength(1);
    expect(tall[0].newZ).toBe(144);
  });

  it("explains empty stamps instead of staying silent", () => {
    const brushes = [slab(0, 0, 128)];
    const base = { brushes, center: [128, 128] as [number, number], radius: 256, maxSlab: 64, mode: "raise" as const };
    // no hit at all
    expect(terraformEmptyReason({ ...base, hitWorld: null, hitEntity: false })).toContain("no solid under the cursor");
    // entity brushes can't be sculpted
    expect(terraformEmptyReason({ ...base, hitWorld: null, hitEntity: true })).toContain("entity brushes");
    // too tall for the cap, with numbers
    const tall = terraformEmptyReason({ ...base, hitWorld: 0, hitEntity: false });
    expect(tall).toContain("128u tall");
    expect(tall).toContain("Max slab H is 64");
    // within reach once the cap lifts
    expect(terraformEmptyReason({ ...base, maxSlab: Infinity, hitWorld: 0, hitEntity: false })).not.toContain("tall");
    // mode-specific dead ends
    const flat = [slab(0, 0)];
    expect(terraformEmptyReason({
      brushes: flat, center: [128, 128], radius: 256, maxSlab: 64, mode: "smooth", hitWorld: 0, hitEntity: false,
    })).toContain("local mean");
    expect(terraformEmptyReason({
      brushes: flat, center: [5000, 5000], radius: 64, maxSlab: 64, mode: "raise", hitWorld: 0, hitEntity: false,
    })).toContain("outside the stamp radius");
  });
});
