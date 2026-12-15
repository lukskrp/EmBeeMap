// W109 interpenetration validation: project-wide audit for world-brush
// volumes crossing each other (the compiler performs no CSG split — lab
// W2 App. M — so these sort purely by BSP order and shimmer in-game).
// Placement already blocks new interpenetrations; W109 flags pre-existing
// pairs (edits, moves, imports). Mirrors the placement scope exactly:
// worldBrushes only, touching faces quiet, triggers excluded.
import { describe, expect, it } from "vitest";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";
import { validateProject } from "../validation";
import { createBoxBrush } from "../paint";
import type { MapDoc } from "../../types/entities";

function docWith(mins: [number, number, number][], maxs: [number, number, number][], tex = "x"): MapDoc {
  const doc = createEmptyMap("w109", "empty");
  doc.worldBrushes = mins.map((mn, i) => createBoxBrush(mn, maxs[i], tex));
  return doc;
}
const siege = () => createEmptySiege("w", "T1", "T2");
const w109 = (doc: MapDoc) => validateProject(doc, siege()).filter((i) => i.code === "W109");

describe("W109 interpenetration audit", () => {
  it("flags a weldplus-like crossing pair exactly once", () => {
    // X-bar pierced by a Y-bar (lab weldplus shape): volumes cross.
    const doc = docWith(
      [[-96, -16, 0], [-16, -96, 0]],
      [[96, 16, 48], [16, 96, 48]],
    );
    const hits = w109(doc);
    expect(hits).toHaveLength(1);
    expect(hits[0].severity).toBe("warn");
    expect(hits[0].message).toContain("#0 + #1");
    expect(hits[0].message).toContain("interpenetrate");
    expect(hits[0].fix).toBeUndefined();
  });

  it("stays quiet for weldseek-like touching pairs (shared exact face)", () => {
    // Adjacent boxes sharing the x=64 face: touching, zero penetration.
    const doc = docWith(
      [[0, 0, 0], [64, 0, 0]],
      [[64, 32, 32], [128, 32, 32]],
    );
    expect(w109(doc)).toHaveLength(0);
  });

  it("stays quiet for stacked slabs (z-touch only)", () => {
    const doc = docWith(
      [[0, 0, 0], [0, 0, 32]],
      [[512, 512, 32], [512, 512, 64]],
    );
    expect(w109(doc)).toHaveLength(0);
  });

  it("ignores trigger volumes on either side", () => {
    const doc = docWith(
      [[0, 0, 0], [32, 32, 0]],
      [[64, 64, 64], [96, 96, 64]],
      "x",
    );
    doc.worldBrushes[1] = createBoxBrush([32, 32, 0], [96, 96, 64], "system/trigger");
    expect(w109(doc)).toHaveLength(0);
  });

  it("coexists with W108 on identical boxes (both fire, different messages)", () => {
    const doc = docWith(
      [[0, 0, 0], [0, 0, 0]],
      [[64, 64, 64], [64, 64, 64]],
    );
    const codes = validateProject(doc, siege()).map((i) => i.code);
    expect(codes).toContain("W109");
    expect(codes).toContain("W108");
  });

  it("stays quiet on a clean separated doc", () => {
    const doc = docWith(
      [[0, 0, 0], [200, 200, 0]],
      [[64, 64, 64], [264, 264, 64]],
    );
    expect(w109(doc)).toHaveLength(0);
  });
});
