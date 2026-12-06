// light-scan: distance-heuristic coverage over walkable tops (no occlusion).
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { lightScanOp } from "../src/ops/light";
import type { EntityInstance } from "../../src/types/entities";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

function light(id: string, at: [number, number, number], intensity: string): EntityInstance {
  return {
    id,
    classname: "light",
    origin: at,
    fields: { classname: "light", origin: at.join(" "), light: intensity },
  } as EntityInstance;
}

describe("light-scan", () => {
  it("samples the slab on a grid and reports the distribution", () => {
    const p = fixture();
    const d = lightScanOp(p, {}) as unknown as {
      samples: number; lights: number; ambient: number;
      min: number; max: number; darkCells: number; threshold: number;
    };
    // 512x512 top at spacing 128: 5x5 grid, all inside the box polygon.
    expect(d.samples).toBe(25);
    expect(d.lights).toBe(0);
    expect(d.ambient).toBe(0);
    expect(d.min).toBe(0);
    expect(d.max).toBe(0);
    expect(d.threshold).toBe(60);
    expect(d.darkCells).toBe(25);
  });

  it("a nearby light lifts the center above the dark cutoff", () => {
    const p = fixture();
    p.file.mapDoc.entities.push(light("l1", [256, 256, 200], "1000"));
    const d = lightScanOp(p, {}) as unknown as {
      samples: number; darkCells: number; min: number; max: number; lights: number;
    };
    expect(d.lights).toBe(1);
    expect(d.max).toBeGreaterThan(d.min);
    expect(d.darkCells).toBe(0);
  });

  it("a custom dark cutoff and bad args behave", () => {
    const p = fixture();
    const d = lightScanOp(p, { dark: 10000 }) as unknown as { darkCells: number };
    expect(d.darkCells).toBe(25);
    expect(() => lightScanOp(p, { spacing: 4 })).toThrow();
    expect(() => lightScanOp(p, { limit: 0 })).toThrow();
    expect(() => lightScanOp(p, { eye: -1 })).toThrow();
  });
});
