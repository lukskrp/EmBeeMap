// faces-query: census + factory-paint search over world faces.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { facesQueryOp, GLOBAL_PLACEHOLDERS } from "../src/ops/faces";
import { paintFacesOp } from "../src/ops/paint";
import { placeBrickOp } from "../src/ops/place";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("faces-query", () => {
  it("censuses every world face by texture", () => {
    const p = fixture();
    const d = facesQueryOp(p, {}) as unknown as {
      totalFaces: number; matchingFaces: number; census: Record<string, number>; matches: unknown[];
    };
    expect(d.totalFaces).toBe(6);
    expect(d.matchingFaces).toBe(6);
    expect(d.census).toEqual({ "textures/kenney/orange_floor": 6 });
    expect(d.matches).toHaveLength(6);
  });

  it("flags src-less placeholder faces as unpainted (global fallback)", () => {
    expect(GLOBAL_PLACEHOLDERS).toContain("textures/kenney/orange_floor");
    const p = fixture();
    const d = facesQueryOp(p, { unpainted: true }) as unknown as { matchingFaces: number };
    expect(d.matchingFaces).toBe(6);
  });

  it("unpainted count drops to zero after a full repaint", () => {
    const p = fixture();
    paintFacesOp(p, { index: 0, to: "textures/embeemap_starter/sand" });
    const d = facesQueryOp(p, { unpainted: true }) as unknown as {
      matchingFaces: number; census: Record<string, number>;
    };
    expect(d.matchingFaces).toBe(0);
    expect(d.census).toEqual({ "textures/embeemap_starter/sand": 6 });
  });

  it("tracks origin bricks: stamped drops report their brick, repainted faces drop out", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [1024, 1024, 0], allowOverlap: true });
    const before = facesQueryOp(p, { unpainted: true, normal: [0, 0, 1] }) as unknown as {
      matchingFaces: number; matches: { originBrick: string | null; placeholder: string | null }[];
    };
    expect(before.matchingFaces).toBe(2); // fixture top + new slab top
    expect(before.matches.every((m) => m.placeholder === "textures/kenney/orange_floor")).toBe(true);
    const stamped = before.matches.filter((m) => m.originBrick === "floor");
    expect(stamped.length).toBe(1);
    // Repaint just the new slab's top: unpainted tops drop to the fixture one.
    paintFacesOp(p, { index: 1, to: "textures/embeemap_starter/sand", normal: [0, 0, 1], from: "textures/kenney/orange_floor" });
    const after = facesQueryOp(p, { unpainted: true, normal: [0, 0, 1] }) as unknown as { matchingFaces: number };
    expect(after.matchingFaces).toBe(1);
  });

  it("filters by texture and caps matches with limit (counts stay full)", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [1024, 1024, 0], allowOverlap: true });
    const d = facesQueryOp(p, { from: "textures/kenney/orange_floor", limit: 3 }) as unknown as {
      matchingFaces: number; matches: unknown[]; truncated: boolean;
    };
    expect(d.matchingFaces).toBe(12);
    expect(d.matches).toHaveLength(3);
    expect(d.truncated).toBe(true);
  });

  it("rolls matches up per brush with group-by", () => {
    const p = fixture();
    paintFacesOp(p, { index: 0, to: "textures/embeemap_starter/sand", normal: [0, 0, 1], from: "textures/kenney/orange_floor" });
    const d = facesQueryOp(p, { groupBy: "brush" }) as unknown as {
      matchingFaces: number; matchingGroups: number; truncated: boolean;
      groups: { brush: number; faces: number; factoryFaces: number; paintedFaces: number; textures: string[]; at: number[]; originBrick: null }[];
    };
    expect(d.matchingFaces).toBe(6);
    expect(d.matchingGroups).toBe(1);
    expect(d.groups).toHaveLength(1);
    const g = d.groups[0];
    expect(g.brush).toBe(0);
    expect(g.faces).toBe(6);
    expect(g.factoryFaces).toBe(5);
    expect(g.paintedFaces).toBe(1);
    expect(g.textures.sort()).toEqual(["textures/embeemap_starter/sand", "textures/kenney/orange_floor"]);
    expect(g.at).toHaveLength(3);
    expect(d.truncated).toBe(false);
  });

  it("filters by face region overlap", () => {
    const p = fixture();
    // Fixture brush spans [0,0,0]→[512,512,16]: a far-away region matches nothing.
    const empty = facesQueryOp(p, { region: { min: [10000, 10000, 10000], max: [10001, 10001, 10001] } }) as unknown as { matchingFaces: number };
    expect(empty.matchingFaces).toBe(0);
    // A box around the top face interior keeps the top; sides/bottoms drop out.
    const tops = facesQueryOp(p, { region: { min: [100, 100, 15], max: [200, 200, 17] } }) as unknown as { matchingFaces: number };
    expect(tops.matchingFaces).toBe(1);
    expect(() => facesQueryOp(p, { region: { min: [5, 0, 0], max: [0, 0, 0] } })).toThrow();
  });
});
