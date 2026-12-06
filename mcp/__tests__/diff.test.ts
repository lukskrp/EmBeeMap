// project-diff: review iterations without rereading whole maps.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { projectDiffOp } from "../src/ops/diff";
import { placeBrickOp, placeEntityOp } from "../src/ops/place";
import { moveBrushOp } from "../src/ops/modify";
import { paintFacesOp } from "../src/ops/paint";
import { worldspawnSetOp, siegeBlockSetOp } from "../src/ops/world";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("project-diff", () => {
  it("reports no changes for identical files", () => {
    const d = projectDiffOp(fixture(), fixture(), {}) as unknown as {
      brushes: { unchanged: number; moved: number; repainted: number; created: number; deleted: number };
      entities: { added: string[]; removed: string[]; changedTotal: number };
      textures: unknown[];
      worldspawn: { added: string[]; removed: string[]; changed: unknown[] };
      siege: { changedBlocks: string[]; missionChanged: boolean };
    };
    expect(d.brushes).toMatchObject({ unchanged: 1, moved: 0, repainted: 0, created: 0, deleted: 0 });
    expect(d.entities.added).toEqual([]);
    expect(d.entities.removed).toEqual([]);
    expect(d.entities.changedTotal).toBe(0);
    expect(d.textures).toEqual([]);
    expect(d.worldspawn).toEqual({ added: [], removed: [], changed: [] });
    expect(d.siege.changedBlocks).toEqual([]);
    expect(d.siege.missionChanged).toBe(false);
  });

  it("tells created / moved / repainted brushes apart", () => {
    const before = fixture();
    const after = fixture();
    placeBrickOp(after, { brick: "crate", at: [2048, 2048, 0], allowOverlap: true });
    moveBrushOp(after, { at: [10, 10, 10], by: [64, 0, 0] });
    const d = projectDiffOp(before, after, {}) as unknown as {
      brushes: { unchanged: number; moved: number; repainted: number; created: number; deleted: number; details: { moved: { by: number[] }[] } };
    };
    // Fixture slab translated; crate is new geometry (not "moved").
    expect(d.brushes).toMatchObject({ unchanged: 0, moved: 1, repainted: 0, created: 1, deleted: 0 });
    expect(d.brushes.details.moved[0].by).toEqual([64, 0, 0]);

    const after2 = fixture();
    paintFacesOp(after2, { index: 0, to: "textures/embeemap_starter/sand", normal: [0, 0, 1], from: "textures/kenney/orange_floor" });
    const d2 = projectDiffOp(before, after2, {}) as unknown as {
      brushes: { moved: number; repainted: number; created: number; deleted: number; details: { repainted: { from: string[]; to: string[] }[] } };
    };
    expect(d2.brushes).toMatchObject({ moved: 0, repainted: 1, created: 0, deleted: 0 });
    expect(d2.brushes.details.repainted[0]).toMatchObject({
      from: ["textures/kenney/orange_floor"],
      to: ["textures/embeemap_starter/sand", "textures/kenney/orange_floor"],
    });
  });

  it("diffs entities by stable id, worldspawn keys, and siege blocks", () => {
    const before = fixture();
    const after = fixture();
    placeEntityOp(after, { classname: "info_notnull", at: [0, 0, 0], set: { targetname: "probe" }, side: 1, npcBehavior: "guard" });
    worldspawnSetOp(after, { key: "message", value: "changed fixture" });
    siegeBlockSetOp(after, { team: "team1", Timed: 300 });
    const d = projectDiffOp(before, after, {}) as unknown as {
      entities: { added: string[]; removed: string[]; changedTotal: number };
      worldspawn: { changed: { key: string; before: string; after: string }[] };
      siege: { changedBlocks: string[] };
    };
    expect(d.entities.added).toHaveLength(1);
    expect(d.entities.removed).toEqual([]);
    expect(d.worldspawn.changed).toMatchObject([{ key: "message" }]);
    expect(d.siege.changedBlocks).toEqual(["Alpha"]);
  });
});
