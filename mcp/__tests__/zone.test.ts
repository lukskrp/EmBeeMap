// capture-zone: one-shot objective area (kit + hologram + ring + siege).
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { captureZoneOp } from "../src/ops/zone";
import { callTool } from "../src/tools";
import { mkdtempSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("capture-zone", () => {
  it("stamps trigger + links + hologram + ring and patches both siege blocks", () => {
    const p = fixture();
    const d = captureZoneOp(p, { at: [256, 256, 16], side: 1 }) as unknown as {
      stem: string; floorZ: number;
      trigger: { targetname: string; bbox: { min: number[]; max: number[] } };
      entities: { classname: string; targetname: string | null }[];
      ring: { bars: number; radius: number };
      light: null;
      siegePatched: string[];
      group: string;
    };
    expect(d.stem).toBe("cap");
    expect(d.floorZ).toBe(16);
    expect(d.trigger.targetname).toBe("cap_cap");
    expect(d.trigger.bbox.min).toEqual([128, 128, 16]);
    expect(d.trigger.bbox.max).toEqual([384, 384, 144]);
    const classes = d.entities.map((e) => e.classname).sort();
    expect(classes).toEqual(["info_siege_decomplete", "info_siege_objective", "misc_hologram", "target_counter", "trigger_capture"]);
    const holo = d.entities.find((e) => e.classname === "misc_hologram")!;
    expect(holo.targetname).toBe("cap_holo");
    expect(d.ring).toMatchObject({ bars: 8, radius: 112 });
    expect(d.light).toBe(null);
    expect(d.siegePatched.sort()).toEqual(["Alpha:Objective2", "Beta:Objective2"]);
    // Trigger carries the hologram link the stock kit lacks.
    const trig = p.file.mapDoc.entities.find((e) => e.fields?.["targetname"] === "cap_cap")!;
    expect(trig.fields["target2"]).toBe("cap_holo");
    expect(trig.fields["usetime"]).toBe("5000");
    expect(trig.fields["spawnflags"]).toBe("8");
  });

  it("auto-stems on collision and refuses without floor", async () => {
    const { placeBrickOp } = await import("../src/ops/place");
    const p = fixture();
    captureZoneOp(p, { at: [256, 256, 16], side: 1 });
    placeBrickOp(p, { brick: "floor", at: [2048, 2048, 0], allowOverlap: true });
    const d2 = captureZoneOp(p, { at: [2300, 2300, 16], side: 1 }) as unknown as { stem: string };
    expect(d2.stem).toBe("cap2");
    expect(() => captureZoneOp(p, { at: [5000, 5000, 16], side: 1 })).toThrow(/no walkable floor/);
  });

  it("honors size/radius/light overrides and dry-runs without writing", () => {
    const dir = mkdtempSync(join(tmpdir(), "zone-"));
    const proj = join(dir, "copy.embeemap.json");
    copyFileSync(join(here, "..", "testdata", "minimal-valid.embeemap.json"), proj);
    const before = readFileSync(proj, "utf8");
    const env = callTool("capture_zone", {
      project: proj, at: [256, 256, 16], side: 2,
      size: 128, height: 64, radius: 64, light: 400, dryRun: true,
    }) as unknown as {
      ok: boolean; data: {
        dryRun: boolean; stem: string; side: number; light: string | null;
        trigger: { bbox: { min: number[]; max: number[] } };
        ring: { bars: number; radius: number };
      };
    };
    expect(env.ok).toBe(true);
    expect(env.data.dryRun).toBe(true);
    expect(env.data.side).toBe(2);
    expect(env.data.trigger.bbox.min).toEqual([192, 192, 16]);
    expect(env.data.trigger.bbox.max).toEqual([320, 320, 80]);
    expect(env.data.ring.radius).toBe(64);
    expect(typeof env.data.light).toBe("string");
    expect(readFileSync(proj, "utf8")).toBe(before);
  });

  it("writes end to end and stays valid", () => {
    const dir = mkdtempSync(join(tmpdir(), "zone-"));
    const proj = join(dir, "copy.embeemap.json");
    copyFileSync(join(here, "..", "testdata", "minimal-valid.embeemap.json"), proj);
    const env = callTool("capture_zone", { project: proj, at: [256, 256, 16], side: 1, out: proj }) as unknown as { ok: boolean };
    expect(env.ok).toBe(true);
    const v = callTool("project_validate", { project: proj }) as unknown as {
      ok: boolean; validation: { errors: unknown[] };
    };
    expect(v.validation.errors).toEqual([]);
  });
});
