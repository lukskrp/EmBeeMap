// enclosure-scan: sky containment + kill coverage under walkable tops.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { enclosureScanOp } from "../src/ops/enclosure";
import { skyboxPlaceOp } from "../src/ops/skybox";
import { createBoxBrush } from "../../src/lib/paint";
import type { EntityInstance } from "../../src/types/entities";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

function kill(id: string, min: [number, number, number], max: [number, number, number]): EntityInstance {
  return {
    id,
    classname: "trigger_hurt",
    origin: [0, 0, 0],
    fields: { classname: "trigger_hurt", origin: "0 0 0", targetname: id },
    brushes: [createBoxBrush(min, max, "system/trigger")],
  } as EntityInstance;
}

describe("enclosure-scan", () => {
  it("reports a missing skybox and missing kill volume", () => {
    const p = fixture();
    const d = enclosureScanOp(p, {}) as unknown as {
      issues: number; counts: { outside: number; uncovered: number };
      findings: { status: string }[];
    };
    expect(d.issues).toBe(2);
    expect(d.counts).toMatchObject({ outside: 1, uncovered: 1 });
    expect(d.findings.map((f) => f.status).sort()).toEqual(["no-kill", "no-skybox"]);
  });

  it("flags entities outside the sky shell but not the enclosed brush", () => {
    const p = fixture();
    skyboxPlaceOp(p, { min: [-100, -100, -100], max: [600, 600, 100], lid: 64 });
    const d = enclosureScanOp(p, {}) as unknown as {
      findings: { id: string; status: string }[];
    };
    const ids = d.findings.filter((f) => f.status === "outside-skybox").map((f) => f.id);
    expect(ids).toContain("t1a"); // spawn far outside the shell
    expect(ids).not.toContain("#0"); // fixture slab center is inside
    for (const w of ["#1", "#2", "#3", "#4", "#5"]) {
      expect(ids).not.toContain(w); // shell walls never sample themselves
    }
  });

  it("covers walkable tops under a kill volume and flags poking kills", () => {
    const p = fixture();
    p.file.mapDoc.entities.push(kill("kill1", [-64, -64, -100], [576, 576, -16]));
    const d = enclosureScanOp(p, {}) as unknown as {
      covered: number; counts: { poking: number; uncovered: number };
    };
    expect(d.covered).toBe(1); // the single slab top
    expect(d.counts).toMatchObject({ poking: 0, uncovered: 0 });

    p.file.mapDoc.entities.push(kill("kill2", [-64, -64, 0], [576, 576, 64]));
    const d2 = enclosureScanOp(p, { region: { min: [-64, -64, 0], max: [576, 576, 200] } }) as unknown as {
      counts: { poking: number };
      findings: { status: string }[];
    };
    expect(d2.counts.poking).toBe(1);
    expect(d2.findings.some((f) => f.status === "kill-pokes-through")).toBe(true);
  });

  it("rejects bad thresholds", () => {
    const p = fixture();
    expect(() => enclosureScanOp(p, { depth: -1 })).toThrow();
    expect(() => enclosureScanOp(p, { limit: 0 })).toThrow();
    expect(() => enclosureScanOp(p, { minArea: -5 })).toThrow();
  });
});
