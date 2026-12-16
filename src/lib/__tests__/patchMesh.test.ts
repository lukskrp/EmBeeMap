// Patch tessellation + degeneracy + store move integration.
import { describe, expect, it } from "vitest";
import { tessellatePatch } from "../patchMesh";
import { patchDegeneracy, patchBBox, patchCentroid, translatePatch, rotatePatchYaw, movePatchControlVert as patchControl } from "../patch";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";
import { validateProject } from "../validation";
import { useProject } from "../../store";
import type { Patch } from "../../types/entities";

function arch(w: number, h: number): Patch {
  const verts: Patch["verts"] = [];
  for (let r = 0; r < w; r++) {
    for (let c = 0; c < h; c++) {
      const bulge = 24 * Math.sin((Math.PI * c) / (h - 1)) * Math.sin((Math.PI * r) / (w - 1));
      verts.push({
        xyz: [-64 + (128 * c) / (h - 1), 180 + bulge, 16 + (64 * r) / (w - 1)],
        uv: [c / (h - 1), r / (w - 1)],
      });
    }
  }
  return { width: w, height: h, shader: "embeemap/gray", verts };
}

describe("tessellatePatch", () => {
  it("bezier: corners interpolate control corners exactly", () => {
    const p = arch(5, 5);
    const t = tessellatePatch(p)!;
    expect(t).toBeTruthy();
    const at = (iu: number, iv: number) => {
      const o = (iu * (Math.sqrt(t.indices.length / 6) + 1) + iv) * 3;
      return [t.positions[o]!, t.positions[o + 1]!, t.positions[o + 2]!];
    };
    const nu = Math.sqrt(t.positions.length / 3 / (t.uvs.length / 2)) + 1;
    void nu;
    // Lattice is square here (cells equal both dims): first/last corners.
    const total = t.positions.length / 3;
    const side = Math.round(Math.sqrt(total));
    const corner = (i: number) => [t.positions[i * 3]!, t.positions[i * 3 + 1]!, t.positions[i * 3 + 2]!];
    expect(corner(0)).toEqual(p.verts[0]!.xyz);
    expect(corner(total - 1)).toEqual(p.verts[p.verts.length - 1]!.xyz);
    expect(corner(side - 1)[0]).toBeCloseTo(p.verts[4]!.xyz[0], 6);
    void at;
  });

  it("caps triangles at 16384 for huge grids", () => {
    const t = tessellatePatch(arch(33, 33))!;
    expect(t.indices.length / 3).toBeLessThanOrEqual(16384);
  });

  it("catmull-rom fallback passes through control points (even dims)", () => {
    const p = arch(4, 4);
    const t = tessellatePatch(p)!;
    expect(t).toBeTruthy();
    // Lattice corners are control corners on the fallback too.
    expect([t.positions[0], t.positions[1], t.positions[2]]).toEqual(p.verts[0]!.xyz);
    const last = t.positions.length - 3;
    expect([t.positions[last], t.positions[last + 1], t.positions[last + 2]]).toEqual(p.verts[p.verts.length - 1]!.xyz);
  });

  it("returns null for sub-2 grids", () => {
    expect(tessellatePatch({ width: 1, height: 5, shader: "x", verts: arch(1, 5).verts })).toBeNull();
  });
});

describe("patch helpers", () => {
  it("degeneracy: healthy arch passes; strip/collinear/duplicate flagged", () => {
    expect(patchDegeneracy(arch(5, 5))).toBeNull();
    const strip = arch(1, 5);
    expect(patchDegeneracy(strip)).toContain("2x2");
    const dup = arch(3, 3);
    dup.verts[4] = { ...dup.verts[4]!, xyz: [...dup.verts[3]!.xyz] as [number, number, number] };
    expect(patchDegeneracy(dup)).toContain("zero-area");
  });

  it("bbox/centroid/translate/rotate behave", () => {
    const p = arch(3, 3);
    const bb = patchBBox(p);
    expect(bb.min[1]).toBeCloseTo(180, 6);
    expect(bb.max[1]).toBeCloseTo(204, 6);
    expect(patchCentroid(p)[1]).toBeGreaterThan(180);
    const moved = translatePatch(p, [8, 0, 0]);
    expect(moved.verts[0]!.xyz[0]).toBe(p.verts[0]!.xyz[0] + 8);
    expect(p.verts[0]!.xyz[0]).not.toBe(moved.verts[0]!.xyz[0]); // original untouched
    const spun = rotatePatchYaw(p, [0, 180, 0], 90);
    expect(Number.isFinite(spun.verts[0]!.xyz[0])).toBe(true);
    expect(rotatePatchYaw(p, [0, 0, 0], 360)).toBe(p);
  });
});

describe("validation W111", () => {
  it("flags degenerate world patches once, healthy ones never", () => {
    const doc = createEmptyMap("t", "empty");
    doc.worldPatches = [arch(5, 5), arch(1, 5)];
    const issues = validateProject(doc, createEmptySiege("t", "T1", "T2")).filter((i) => i.code === "W111");
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe("warn");
  });
});

describe("movePatchControlVert", () => {
  it("moves one vertex; joint drag falls off to neighbours; uv unchanged", () => {
    const p = arch(5, 5);
    const one = patchControl(p, 12, [8, 0, 0], false);
    expect(one.verts[12]!.xyz[0]).toBe(p.verts[12]!.xyz[0] + 8);
    expect(one.verts[11]!.xyz[0]).toBe(p.verts[11]!.xyz[0]);
    const joint = patchControl(p, 12, [8, 0, 0], true);
    expect(joint.verts[12]!.xyz[0]).toBe(p.verts[12]!.xyz[0] + 8);
    expect(joint.verts[11]!.xyz[0]).toBe(p.verts[11]!.xyz[0] + 4);
    expect(joint.verts[0]!.xyz[0]).toBe(p.verts[0]!.xyz[0]);
    expect(joint.verts[12]!.uv).toEqual(p.verts[12]!.uv);
    expect(patchControl(p, -1, [8, 0, 0], false)).toBe(p);
  });
});

describe("store control-point editing", () => {
  it("movePatchControl + focused selection + undo", () => {
    const st = useProject.getState();
    st.loadProject({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: { ...createEmptyMap("c", "empty"), worldPatches: [arch(3, 3)] },
      siege: createEmptySiege("c", "T1", "T2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
    } as never);
    const S = useProject.getState;
    S().toggleWorldPatch(0, false);
    S().setFocusedPatchControl({ patchRef: { kind: "worldPatch", index: 0 }, vert: 4 });
    expect(S().focusedPatchControl?.vert).toBe(4);
    const before = S().mapDoc.worldPatches![0]!.verts[4]!.xyz[1];
    S().movePatchControl({ kind: "worldPatch", index: 0 }, 4, [0, 16, 0], false);
    expect(S().mapDoc.worldPatches![0]!.verts[4]!.xyz[1]).toBe(before + 16);
    S().undo();
    expect(S().mapDoc.worldPatches![0]!.verts[4]!.xyz[1]).toBe(before);
    S().deleteWorldPatch(0);
    expect(S().focusedPatchControl).toBeNull();
  });
});

describe("store patch selection/move", () => {
  it("toggle + moveSelected translates world patches; delete remaps", () => {
    const st = useProject.getState();
    st.loadProject({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: { ...createEmptyMap("p", "empty"), worldPatches: [arch(3, 3), arch(3, 3)] },
      siege: createEmptySiege("p", "T1", "T2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
    } as never);
    const S = useProject.getState;
    S().toggleWorldPatch(1, false);
    expect(S().selectedPatches).toEqual([1]);
    const before = S().mapDoc.worldPatches![1]!.verts[0]!.xyz[0];
    S().moveSelected([16, 0, 0]);
    expect(S().mapDoc.worldPatches![1]!.verts[0]!.xyz[0]).toBe(before + 16);
    expect(S().mapDoc.worldPatches![0]!.verts[0]!.xyz[0]).toBe(before); // untouched
    S().deleteWorldPatch(0);
    expect(S().mapDoc.worldPatches).toHaveLength(1);
    expect(S().selectedPatches).toEqual([0]); // remapped from 1
  });
});
