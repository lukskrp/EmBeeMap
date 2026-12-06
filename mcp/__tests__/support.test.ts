// support-scan: stands/volumes/brush bottoms vs walkable surface below.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { supportScanOp } from "../src/ops/support";
import { placeBrickOp } from "../src/ops/place";
import { createBoxBrush } from "../../src/lib/paint";
import type { EntityInstance } from "../../src/types/entities";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

function point(id: string, classname: string, origin: [number, number, number], fields: Record<string, string> = {}): EntityInstance {
  return { id, classname, origin, fields: { classname, origin: origin.join(" "), ...fields } } as EntityInstance;
}

describe("support-scan", () => {
  it("flags the fixture's off-slab spawns and buried spawn", () => {
    const p = fixture();
    const d = supportScanOp(p, {}) as unknown as {
      checked: { stands: number; volumes: number; brushes: number };
      ok: number; issues: number; counts: { far: number; unsupported: number; buried: number };
      findings: { id: string; status: string }[];
    };
    expect(d.checked).toEqual({ stands: 4, volumes: 0, brushes: 0 });
    expect(d.issues).toBe(4);
    expect(d.counts).toEqual({ far: 0, unsupported: 3, buried: 1 });
    expect(d.findings.find((f) => f.id === "t2b")?.status).toBe("buried");
  });

  it("passes a spawn standing on a slab top", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [2048, 2048, 0], allowOverlap: true });
    p.file.mapDoc.entities.push(point("s1", "info_player_siegeteam1", [2100, 2100, 16]));
    const d = supportScanOp(p, { region: { min: [2000, 2000, 0], max: [2200, 2200, 64] } }) as unknown as {
      checked: { stands: number }; ok: number; issues: number;
    };
    expect(d.checked.stands).toBe(1);
    expect(d.ok).toBe(1);
    expect(d.issues).toBe(0);
  });

  it("reports far floats beyond the allowance with the distance", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [2048, 2048, 0], allowOverlap: true });
    p.file.mapDoc.entities.push(point("s2", "info_player_siegeteam1", [2100, 2100, 116]));
    const d = supportScanOp(p, { region: { min: [2000, 2000, 0], max: [2200, 2200, 200] } }) as unknown as {
      issues: number; counts: { far: number };
      findings: { status: string; drop: number; supportBrush: number }[];
    };
    expect(d.issues).toBe(1);
    expect(d.counts.far).toBe(1);
    expect(d.findings[0].status).toBe("far");
    expect(d.findings[0].drop).toBe(100);
  });

  it("checks trigger volumes at bottom center + corners", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [2048, 2048, 0], allowOverlap: true });
    p.file.mapDoc.entities.push({
      ...point("trig1", "trigger_multiple", [0, 0, 0], { targetname: "trig1" }),
      brushes: [createBoxBrush([2000, 2000, 16], [2064, 2064, 80], "system/trigger")],
    });
    const d = supportScanOp(p, { region: { min: [1900, 1900, 0], max: [2200, 2200, 200] } }) as unknown as {
      checked: { volumes: number }; ok: number; issues: number;
    };
    expect(d.checked.volumes).toBe(1);
    expect(d.ok).toBe(1);
    expect(d.issues).toBe(0);
  });

  it("checks stacked crates as ok and floating crates as far", async () => {
    const { brushBoxOp } = await import("../src/ops/box");
    const p = fixture();
    // Pit-style shell far below: foundation, never a walkable-plane candidate.
    brushBoxOp(p, { min: [1500, 1500, -100], max: [3000, 3000, -84], texture: "textures/embeemap_starter/rock" });
    placeBrickOp(p, { brick: "floor", at: [2048, 2048, 0], allowOverlap: true });
    placeBrickOp(p, { brick: "crate", at: [2048, 2048, 80], allowOverlap: true });
    placeBrickOp(p, { brick: "crate", at: [2200, 2200, 200], allowOverlap: true });
    const d = supportScanOp(p, { region: { min: [1400, 1400, -200], max: [3100, 3100, 300] } }) as unknown as {
      checked: { brushes: number }; ok: number; issues: number;
      counts: { far: number };
      findings: { id: string; status: string; drop: number }[];
    };
    // Shell (foundation) + floor slab (ground plane) exempt; stacked ok, floating far.
    expect(d.checked.brushes).toBe(2);
    expect(d.ok).toBe(1);
    expect(d.issues).toBe(1);
    expect(d.counts.far).toBe(1);
    expect(d.findings[0].drop).toBe(184);
  });

  it("ignores a giant foundation shell when voting for the walkable plane", async () => {
    const { brushBoxOp } = await import("../src/ops/box");
    const p = fixture();
    // Pit-style shell: 1500x1500 top at z=-84, far more area than the slab.
    brushBoxOp(p, { min: [1500, 1500, -100], max: [3000, 3000, -84], texture: "textures/embeemap_starter/rock" });
    placeBrickOp(p, { brick: "floor", at: [2048, 2048, 0], allowOverlap: true });
    const d = supportScanOp(p, { region: { min: [1400, 1400, -200], max: [3100, 3100, 100] } }) as unknown as {
      checked: { brushes: number }; ok: number; issues: number;
    };
    // Both slabs sit at/below the true walkable plane (z=16): exempt, silent.
    expect(d.checked.brushes).toBe(0);
    expect(d.issues).toBe(0);
  });

  it("rejects bad thresholds", () => {
    const p = fixture();
    expect(() => supportScanOp(p, { drop: -1 })).toThrow();
    expect(() => supportScanOp(p, { limit: 0 })).toThrow();
    expect(() => supportScanOp(p, { region: { min: [5, 0, 0], max: [0, 0, 0] } })).toThrow();
  });
});
