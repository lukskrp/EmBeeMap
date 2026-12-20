// Patch tessellation + degeneracy + store move integration.
import { describe, expect, it } from "vitest";
import { tessellatePatch } from "../patchMesh";
import { patchDegeneracy, patchBBox, patchCentroid, clonePatch, translatePatch, rotatePatchYaw, movePatchControlVert as patchControl } from "../patch";
import { createEmptyMap } from "../newmap";
import { boxBrush } from "../sample";
import { findPatchBrushPenetrations, W112_DEPTH_EPS, W112_DEPTH_THRESHOLD, W112_RING_STEPS, W112_SUBDIVISION } from "../patchBrush";
import { createEmptySiege } from "../../types/siege";
import { validateProject } from "../validation";
import { useProject } from "../../store";
import type { Brush, EntityInstance, MapDoc, Patch } from "../../types/entities";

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

  it("subdivision option: defaults unchanged, explicit density clamped by TRI_CAP", () => {
    const tris = (p: Patch, subdivision?: number) =>
      tessellatePatch(p, subdivision === undefined ? undefined : { subdivision })!.indices.length / 3;
    // Historical defaults (byte-identical behaviour).
    expect(tris(arch(5, 5))).toBe(512); // bezier S=8: 17x17 lattice
    expect(tris(arch(33, 33))).toBe(12800); // bezier capS=5: 81x81 lattice
    expect(tris(arch(5, 5))).toBe(tris(arch(5, 5), undefined));
    // Explicit subdivision.
    expect(tris(arch(9, 9), 2)).toBe(128); // S=2: 9x9 lattice
    expect(tris(arch(9, 9), 1)).toBe(32); // S=1: 5x5 lattice
    expect(tris(arch(4, 4), 2)).toBe(72); // Catmull-Rom div=2: 7x7 lattice
    expect(tris(arch(33, 33), 8)).toBe(12800); // clamped to capS=5
    // Invalid subdivision is treated as absent (= default).
    expect(tris(arch(5, 5), 0)).toBe(512);
    expect(tris(arch(5, 5), NaN)).toBe(512);
    expect(tris(arch(5, 5), -3)).toBe(512);
    expect(tris(arch(5, 5), Infinity)).toBe(512);
    expect(tris(arch(4, 4), 0)).toBe(tessellatePatch(arch(4, 4))!.indices.length / 3);
  });

  it("reports lattice nu/nv: Bezier 5x5@S2, 9x9@S2; Catmull-Rom 4x4@S2", () => {
    const t5 = tessellatePatch(arch(5, 5), { subdivision: 2 })!;
    expect(t5.nu).toBe(5);
    expect(t5.nv).toBe(5);
    const t9 = tessellatePatch(arch(9, 9), { subdivision: 2 })!;
    expect(t9.nu).toBe(9);
    expect(t9.nv).toBe(9);
    const tCR = tessellatePatch(arch(4, 4), { subdivision: 2 })!;
    expect(tCR.nu).toBe(7);
    expect(tCR.nv).toBe(7);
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

// ---------- W112: patch surface through solid brush interior ----------
describe("findPatchBrushPenetrations (W112)", () => {
  const TEX = "textures/test/wall01";
  // Flat 5x5 Bezier patch (x,y in [-64,64]) at constant z. The W112 audit
  // tessellates at S=4: x,y on a 16u lattice (verts) plus 8u-shifted midpoints.
  function flatPatch(z: number): Patch {
    const verts: Patch["verts"] = [];
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 5; c++)
        verts.push({ xyz: [-64 + 32 * c, -64 + 32 * r, z], uv: [c / 4, r / 4] });
    return { width: 5, height: 5, shader: TEX, verts };
  }
  // Vertical 5x5 patch in the y=0 plane (x,z in [-64,64]).
  function verticalPatch(): Patch {
    const verts: Patch["verts"] = [];
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 5; c++)
        verts.push({ xyz: [-64 + 32 * c, 0, -64 + 32 * r], uv: [c / 4, r / 4] });
    return { width: 5, height: 5, shader: TEX, verts };
  }
  const wall = (): Brush => boxBrush([-64, -64, 0], [64, 64, 32], TEX);
  function docWith(patch: Patch, brush: Brush): MapDoc {
    const doc = createEmptyMap("w112", "empty");
    doc.worldPatches = [patch];
    doc.worldBrushes = [brush];
    return doc;
  }
  const ent = (e: Partial<EntityInstance> & { id: string; classname: string }): EntityInstance =>
    ({ fields: { classname: e.classname }, ...e });

  it("threshold constants are the chosen 0.5u margin / strict 2u warn", () => {
    expect(W112_DEPTH_EPS).toBe(0.5);
    expect(W112_DEPTH_THRESHOLD).toBe(2);
    expect(W112_SUBDIVISION).toBe(4);
    expect(W112_RING_STEPS).toBe(2);
  });

  it("flush seal (patch coplanar on the brush top face) is quiet", () => {
    expect(findPatchBrushPenetrations(docWith(flatPatch(32), wall()))).toEqual([]);
  });

  it("3u penetration fires once with depth/at/owner refs; not saturated", () => {
    const patch = flatPatch(29);
    const brush = wall();
    const hits = findPatchBrushPenetrations(docWith(patch, brush));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.depth).toBeCloseTo(3, 6);
    expect(hits[0]!.at[2]).toBeCloseTo(29, 6);
    expect(hits[0]!.at[0]).toBeGreaterThanOrEqual(-64);
    expect(hits[0]!.at[0]).toBeLessThanOrEqual(64);
    expect(hits[0]!.saturated).toBe(false); // 3 < half of 32u thickness
    expect(hits[0]!.patch).toMatchObject({ ownerId: null, label: "World", index: 0 });
    expect(hits[0]!.patch.patch).toBe(patch);
    expect(hits[0]!.brush).toMatchObject({ ownerId: null, label: "World", index: 0 });
    expect(hits[0]!.brush.brush).toBe(brush);
  });

  it("mid-thickness penetration reports saturated depth (capped by brush thickness)", () => {
    const hits = findPatchBrushPenetrations(docWith(flatPatch(16), wall()));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.depth).toBeCloseTo(16, 6);
    expect(hits[0]!.saturated).toBe(true);
  });

  it("0.3u graze (inside the 0.5u margin, well under threshold) is quiet", () => {
    expect(findPatchBrushPenetrations(docWith(flatPatch(31.7), wall()))).toEqual([]);
    expect(findPatchBrushPenetrations(docWith(flatPatch(31), wall()))).toEqual([]); // 1u < 2u
    expect(findPatchBrushPenetrations(docWith(flatPatch(30), wall()))).toEqual([]); // exactly 2u: strict >
  });

  it("thin-slab segment fallback catches a through-crossing every sample misses", () => {
    // Slab x[5,9]: at S=4 samples land inside (edge midpoints at x=8) but
    // only at depth <=1, under the 2u threshold — while the x=0 -> 16 edges
    // pass straight through the slab and the segment fallback fires.
    const thin = boxBrush([5, -64, -64], [9, 64, 64], TEX);
    const hits = findPatchBrushPenetrations(docWith(verticalPatch(), thin));
    expect(hits).toHaveLength(1);
    // Entry into the margin-shrunk slab (x=5.5 from -x, x=8.5 from +x; the
    // winning diagonal edge is stored +x -> -x, so its entry is 8.5).
    expect(hits[0]!.at[0]).toBeCloseTo(8.5, 3);
    expect(hits[0]!.depth).toBeCloseTo(2, 3); // interval midpoint depth (slab centre)
  });

  it("trigger brushes and all-non-drawn brushes are quiet; one drawn face fires", () => {
    expect(findPatchBrushPenetrations(docWith(flatPatch(29), boxBrush([-64, -64, 0], [64, 64, 32], "system/trigger")))).toEqual([]);
    expect(findPatchBrushPenetrations(docWith(flatPatch(29), boxBrush([-64, -64, 0], [64, 64, 32], "common/caulk")))).toEqual([]);
    const mixed = wall();
    mixed.planes.forEach((p, i) => { if (i > 0) p.texture = "common/caulk"; });
    expect(findPatchBrushPenetrations(docWith(flatPatch(29), mixed))).toHaveLength(1);
  });

  it("degenerate patch inside a brush is quiet (W111's job)", () => {
    const point: Patch = {
      width: 5, height: 5, shader: TEX,
      verts: Array.from({ length: 25 }, (_, i) => ({ xyz: [0, 0, 16] as [number, number, number], uv: [(i % 5) / 4, Math.floor(i / 5) / 4] })),
    };
    expect(patchDegeneracy(point)).not.toBeNull();
    expect(findPatchBrushPenetrations(docWith(point, wall()))).toEqual([]);
  });

  it("same-entity attached geometry is exempt; world/other-entity pairs fire", () => {
    const docOf = (entities: EntityInstance[]): MapDoc => { const d = createEmptyMap("w112", "empty"); d.entities = entities; return d; };
    // Same entity owns patch + brush: exempt.
    const same = docOf([ent({ id: "e1", classname: "func_static", patches: [flatPatch(29)], brushes: [wall()] })]);
    expect(findPatchBrushPenetrations(same)).toEqual([]);
    // Patch entity vs a different entity's brush: fires.
    const other = docOf([
      ent({ id: "e1", classname: "func_static", patches: [flatPatch(29)] }),
      ent({ id: "e2", classname: "func_static", brushes: [wall()] }),
    ]);
    const hits = findPatchBrushPenetrations(other);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.patch).toMatchObject({ ownerId: "e1", label: "func_static e1", index: 0 });
    expect(hits[0]!.brush).toMatchObject({ ownerId: "e2", label: "func_static e2", index: 0 });
    // World patch vs world brush (ownerId null on both): NOT exempt.
    expect(findPatchBrushPenetrations(docWith(flatPatch(29), wall()))).toHaveLength(1);
    // World patch vs entity brush, and entity patch vs world brush: fire.
    const wpEb = docOf([ent({ id: "e2", classname: "func_static", brushes: [wall()] })]);
    wpEb.worldPatches = [flatPatch(29)];
    expect(findPatchBrushPenetrations(wpEb)).toHaveLength(1);
    const epWb = docWith(flatPatch(0), wall()); // placeholder brush replaced below
    epWb.worldPatches = [];
    epWb.entities = [ent({ id: "e1", classname: "func_static", patches: [flatPatch(29)] })];
    expect(findPatchBrushPenetrations(epWb)).toHaveLength(1);
  });

  it("maxIssues caps hits deterministically in patch-major order (default 50)", () => {
    const doc = createEmptyMap("w112", "empty");
    doc.worldPatches = [flatPatch(29), flatPatch(29), flatPatch(29)];
    doc.worldBrushes = [wall(), wall()]; // 3 patches x 2 brushes = 6 pairs
    expect(findPatchBrushPenetrations(doc)).toHaveLength(6);
    const capped = findPatchBrushPenetrations(doc, { maxIssues: 2 });
    expect(capped).toHaveLength(2);
    expect(capped[0]).toMatchObject({ patch: { index: 0 }, brush: { index: 0 } });
    expect(capped[1]).toMatchObject({ patch: { index: 0 }, brush: { index: 1 } });
    expect(findPatchBrushPenetrations(doc, { maxIssues: 0 })).toEqual([]);
  });

  it("WeakMap identity cache: translatePatch (new object) re-tests; clonePatch stays correct", () => {
    const base = flatPatch(29);
    expect(findPatchBrushPenetrations(docWith(base, wall()))).toHaveLength(1);
    const moved = translatePatch(base, [0, 0, 100]); // fresh Patch identity, now above the brush
    expect(moved).not.toBe(base);
    expect(findPatchBrushPenetrations(docWith(moved, wall()))).toEqual([]);
    const cloned = clonePatch(base); // same geometry, fresh identity
    expect(cloned).not.toBe(base);
    const hits = findPatchBrushPenetrations(docWith(cloned, wall()));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.depth).toBeCloseTo(3, 6);
    expect(hits[0]!.patch.patch).toBe(cloned);
  });

  // ---------- W112 ring border exclusion (P-A; S=4/ring=2 scaled band) ----------
  it("ring: outer-ring embed pushed 4u/8u into the wall is quiet", () => {
    // 9x9 patch @S4 (nu=nv=17): interior controls sit at z=40 (8u above the
    // wall top z=32); only the outer control ring is pushed down into the
    // wall (z=28 -> 4u embed, z=24 -> 8u embed). Every penetrating sample
    // (outer verts at depth 4/8) is within 2 lattice steps of the boundary
    // (ring scaled x2 with subdivision preserves the world band), so the
    // ring exclusion silences it; retained samples (dsteps>2, iu>=3 in the
    // first Bezier cell, z≈39) stay above the wall.
    const dippedRingPatch = (edgeZ: number): Patch => {
      const verts: Patch["verts"] = [];
      for (let r = 0; r < 9; r++)
        for (let c = 0; c < 9; c++) {
          const edge = r === 0 || r === 8 || c === 0 || c === 8;
          verts.push({ xyz: [-64 + 16 * c, -64 + 16 * r, edge ? edgeZ : 40], uv: [c / 8, r / 8] });
        }
      return { width: 9, height: 9, shader: TEX, verts };
    };
    expect(findPatchBrushPenetrations(docWith(dippedRingPatch(28), wall()))).toEqual([]);
    expect(findPatchBrushPenetrations(docWith(dippedRingPatch(24), wall()))).toEqual([]);
  });

  it("ring: interior crossing beyond the ring still warns at a retained sample", () => {
    // Flat 5x5 @S4 (nu=nv=9, ring=2): retained vertices have iu,iv in 3..5
    // (dsteps>2), i.e. x,y in {-16,0,16}; midpoints/centroids extend the
    // retained band to |x|,|y| < 32 (2 steps past the boundary indices).
    // The first retained vertex in scan order is (-16,-16,29), but the
    // assertion pins the retained band, not the scan order: any retained
    // sample here reads depth exactly 3 (TP semantics of the P-A rule).
    const hits = findPatchBrushPenetrations(docWith(flatPatch(29), wall()));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.depth).toBeCloseTo(3, 6);
    expect(hits[0]!.at[0]).toBeGreaterThan(-32);
    expect(hits[0]!.at[0]).toBeLessThan(32);
    expect(hits[0]!.at[1]).toBeGreaterThan(-32);
    expect(hits[0]!.at[1]).toBeLessThan(32);
    expect(hits[0]!.at[2]).toBeCloseTo(29, 6);
  });

  it("ring: segment fallback is gated by the clipped interval midpoint", () => {
    // Thin slab x[5,9] but only up high, z[48,64]: at S4 (nu=nv=9) only
    // samples at iu>=7 (z>=48) lie in the slab, all within ring=2 of the
    // top edge (iu=8) and excluded; the sole through-edges are the diagonals
    // approaching that edge, whose clipped-interval midpoints sit in the
    // ring (dsteps <= 2) even though their endpoints are outside the slab.
    const slab = boxBrush([5, -64, 48], [9, 64, 64], TEX);
    expect(findPatchBrushPenetrations(docWith(verticalPatch(), slab))).toEqual([]);
  });

  it("ring guard: 3x3 patch interior crossing stays detectable (nu=nv=5 @S4)", () => {
    // A 3x3 control patch tessellates to nu=nv=5 at S=4, below the
    // generalized guard 2*W112_RING_STEPS+3 = 7, so the ring must not apply
    // (every vertex has dsteps <= 2 = ring); the centre crossing still warns.
    const verts: Patch["verts"] = [];
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++)
        verts.push({ xyz: [-64 + 64 * c, -64 + 64 * r, 29], uv: [c / 2, r / 2] });
    const patch: Patch = { width: 3, height: 3, shader: TEX, verts };
    expect(patchDegeneracy(patch)).toBeNull();
    const hits = findPatchBrushPenetrations(docWith(patch, wall()));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.depth).toBeCloseTo(3, 6);
  });

  it("ring guard (generalized 2*ring+3): 3x3 @S4 ring off warns; 5x5 @S4 ring on silences an edge strip", () => {
    // Generalized guard: ring applies iff nu,nv >= 2*W112_RING_STEPS+3 (=7).
    // 3x3 control @S4 -> nu=nv=5 (<7): ring off, so the flat z=29 centre
    // crossing warns (under the old >=5 guard with ring=2 every sample
    // would be excluded and this would be blind/quiet).
    const smallVerts: Patch["verts"] = [];
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++)
        smallVerts.push({ xyz: [-64 + 64 * c, -64 + 64 * r, 29], uv: [c / 2, r / 2] });
    const small: Patch = { width: 3, height: 3, shader: TEX, verts: smallVerts };
    const smallTess = tessellatePatch(small, { subdivision: W112_SUBDIVISION })!;
    expect(smallTess.nu).toBe(5);
    expect(smallTess.nv).toBe(5);
    const smallHits = findPatchBrushPenetrations(docWith(small, wall()));
    expect(smallHits).toHaveLength(1);
    expect(smallHits[0]!.depth).toBeCloseTo(3, 6);
    // 5x5 control @S4 -> nu=nv=9 (>=7): ring on. A brush covering only the
    // west edge strip x[-64,-48] contains penetrating samples at depth 3
    // (e.g. the iv=0.5 midpoint x=-56) but every one has dsteps<=2, while
    // retained samples (iv>=3, x>=-16) lie outside the strip: quiet. With
    // the ring off this would warn at depth 3.
    const bigTess = tessellatePatch(flatPatch(29), { subdivision: W112_SUBDIVISION })!;
    expect(bigTess.nu).toBe(9);
    expect(bigTess.nv).toBe(9);
    const strip = boxBrush([-64, -64, 0], [-48, 64, 32], TEX);
    expect(findPatchBrushPenetrations(docWith(flatPatch(29), strip))).toEqual([]);
  });

  it("ring: non-square 9x5 patch decodes iu*nv+iv correctly (deep interior sample warns)", () => {
    // Width 9 (iu/y) x height 5 (iv/x): at the W112 S=4 lattice nu=17, nv=9.
    // The brush box covers only the interior vertex (iu=4,iv=4) at
    // (0,-64,24) — dsteps=min(4,4,12,4)=4>2 under the correct iu*nv+iv
    // decode — with every neighbouring sample outside the box. (The
    // explicit-subdivision tessellation below still pins nu=9, nv=5 @S2.)
    const verts: Patch["verts"] = [];
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 5; c++)
        verts.push({ xyz: [-64 + 32 * c, -128 + 32 * r, 24], uv: [c / 4, r / 8] });
    const patch: Patch = { width: 9, height: 5, shader: TEX, verts };
    const tess = tessellatePatch(patch, { subdivision: 2 })!;
    expect(tess.nu).toBe(9);
    expect(tess.nv).toBe(5);
    const hits = findPatchBrushPenetrations(docWith(patch, boxBrush([-8, -72, 0], [8, -56, 32], TEX)));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.depth).toBeCloseTo(8, 6);
    expect(hits[0]!.at[0]).toBeCloseTo(0, 6);
    expect(hits[0]!.at[1]).toBeCloseTo(-64, 6);
    expect(hits[0]!.at[2]).toBeCloseTo(24, 6);
  });

  it("perf opts regression: thin-slab segment fallback and interior sample crossing unchanged (warm repeat)", () => {
    // Segment-fallback path (direct lattice edges + edge-bbox gate): the
    // thin slab pierced by edges but with every sample at depth <= 2 must
    // still fire with the same entry/depth. The repeat call exercises the
    // warm WeakMap caches (coarse patch + brush geometry).
    const thinDoc = docWith(verticalPatch(), boxBrush([5, -64, -64], [9, 64, 64], TEX));
    for (let rep = 0; rep < 2; rep++) {
      const hits = findPatchBrushPenetrations(thinDoc);
      expect(hits).toHaveLength(1);
      expect(hits[0]!.at[0]).toBeCloseTo(8.5, 3);
      expect(hits[0]!.depth).toBeCloseTo(2, 3);
    }
    // Interior sample-scan crossing (not the segment fallback): depth/at/
    // saturated pinned identically on cold and warm calls.
    const innerDoc = docWith(flatPatch(29), wall());
    for (let rep = 0; rep < 2; rep++) {
      const hits = findPatchBrushPenetrations(innerDoc);
      expect(hits).toHaveLength(1);
      expect(hits[0]!.depth).toBeCloseTo(3, 6);
      expect(hits[0]!.at[2]).toBeCloseTo(29, 6);
      expect(hits[0]!.saturated).toBe(false);
    }
  });
});
