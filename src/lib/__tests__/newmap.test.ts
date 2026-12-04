import { describe, expect, it } from "vitest";
import { NEW_MAP_PRESETS, createEmptyMap } from "../newmap";
import { validateProject } from "../validation";
import { createEmptySiege } from "../../types/siege";

describe("starter scenes", () => {
  it("offers the four agreed presets", () => {
    expect(NEW_MAP_PRESETS.map((p) => p.id)).toEqual(["empty", "room", "duel", "outpost"]);
  });

  it("empty is a bare worldspawn (E1/E2 guide what to add)", () => {
    const doc = createEmptyMap("e", "empty");
    expect(doc.worldBrushes).toHaveLength(0);
    expect(doc.entities).toHaveLength(0);
    const codes = validateProject(doc, createEmptySiege("e", "T1", "T2")).map((i) => i.code);
    expect(codes).toContain("E1");
    expect(codes).toContain("E2");
  });

  it("room is the 2048 sandbox with light + intermission, no spawns", () => {
    const doc = createEmptyMap("e", "room");
    expect(doc.worldBrushes).toHaveLength(6);
    expect(doc.entities.some((e) => e.classname === "light")).toBe(true);
    expect(doc.entities.some((e) => e.classname === "info_player_siegeteam1")).toBe(false);
  });

  it("duel is a smaller room with both spawns — playable in one click", () => {
    const doc = createEmptyMap("e", "duel");
    expect(doc.worldBrushes).toHaveLength(6);
    expect(doc.entities.some((e) => e.classname === "info_player_siegeteam1")).toBe(true);
    expect(doc.entities.some((e) => e.classname === "info_player_siegeteam2")).toBe(true);
    // smaller than the room sandbox
    const xs = doc.worldBrushes.flatMap((b) => b.planes.flatMap((p) => [p.p1[0], p.p2[0], p.p3[0]]));
    expect(Math.max(...xs)).toBeLessThanOrEqual(528);
  });

  it("outpost showcases bricks and is playable", () => {
    const doc = createEmptyMap("e", "outpost");
    expect(doc.worldBrushes.length).toBeGreaterThan(6);
    expect(doc.entities.some((e) => e.classname === "info_player_siegeteam1")).toBe(true);
    expect(doc.entities.some((e) => e.classname === "info_player_siegeteam2")).toBe(true);
    expect(doc.entities.some((e) => e.classname === "light")).toBe(true);
    // every brush stays valid (doorframe parts included)
    for (const b of doc.worldBrushes) {
      expect(b.planes.length).toBeGreaterThanOrEqual(6);
    }
  });
});
