import { describe, expect, it } from "vitest";
import { boxBrush } from "../sample";
import { findCoplanarPairs } from "../overlap";

describe("coplanar face audit (W108)", () => {
  it("flags same-facing coplanar overlap (classic z-fight)", () => {
    // B sits inside A's x-slab but sticks out in y/z: B's +x/-x faces land
    // exactly on A's +x/-x faces with big area overlap (double-stamped wall).
    const a = boxBrush([0, 0, 0], [128, 256, 256], "textures/kenney/orange_wall");
    const b = boxBrush([0, 64, 64], [128, 320, 320], "textures/kenney/orange_wall");
    const pairs = findCoplanarPairs([a, b]);
    expect(pairs).toHaveLength(2);
    expect(pairs.map((p) => p.at[0]).sort((m, z) => m - z)).toEqual([0, 128]);
    for (const p of pairs) expect(p.area).toBeGreaterThan(1000);
  });

  it("stays quiet for stacked slabs (opposite normals)", () => {
    const a = boxBrush([0, 0, 0], [512, 512, 16], "textures/kenney/orange_floor");
    const b = boxBrush([0, 0, 16], [512, 512, 32], "textures/kenney/orange_floor");
    expect(findCoplanarPairs([a, b])).toHaveLength(0);
  });

  it("stays quiet for merely touching and separated brushes", () => {
    const a = boxBrush([0, 0, 0], [128, 128, 128], "textures/kenney/orange_wall");
    const edge = boxBrush([128, 0, 0], [256, 128, 128], "textures/kenney/orange_wall");
    expect(findCoplanarPairs([a, edge])).toHaveLength(0);
    const far = boxBrush([1024, 0, 0], [1152, 128, 128], "textures/kenney/orange_wall");
    expect(findCoplanarPairs([a, far])).toHaveLength(0);
  });

  it("ignores trigger volumes and nodraw/caulk faces", () => {
    const solid = boxBrush([0, 0, 0], [128, 256, 256], "textures/kenney/orange_wall");
    const trig = boxBrush([128, 64, 64], [256, 320, 320], "system/trigger");
    expect(findCoplanarPairs([solid, trig])).toHaveLength(0);
    const caulk = boxBrush([128, 64, 64], [256, 320, 320], "system/caulk");
    expect(findCoplanarPairs([solid, caulk])).toHaveLength(0);
  });

  it("ignores edge-only grazes (no area)", () => {
    // Shares only the x=128 edge line (zero area).
    const a = boxBrush([0, 0, 0], [128, 128, 128], "textures/kenney/orange_wall");
    const b = boxBrush([128, 128, 0], [256, 256, 128], "textures/kenney/orange_wall");
    expect(findCoplanarPairs([a, b])).toHaveLength(0);
  });

  it("detects identical duplicates", () => {
    const a = boxBrush([0, 0, 0], [128, 128, 128], "textures/kenney/orange_wall");
    const dup = JSON.parse(JSON.stringify(a)) as typeof a;
    expect(findCoplanarPairs([a, dup]).length).toBeGreaterThan(0);
  });
});
