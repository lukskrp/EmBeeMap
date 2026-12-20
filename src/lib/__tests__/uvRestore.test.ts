// Import UV restoration: rule inversion verified by forward re-bake.
// Unit cases hand-bake axis-aligned STs; the golden case runs the real
// compiler's synth BSP (lab ground truth: varied scales/offsets/rotations
// incl. rot 90 and a 48x16 texture) through parseBsp + parseMap + restore.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parseBsp, type BspSurfaceUv } from "../bsp";
import { parseMap } from "../mapParser";
import { applyUvRestore, restoreImportedUvs } from "../uvRestore";
import { normalizeDecodedOrigins } from "../importNormalize";
import { createBoxBrush } from "../paint";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";
import { validateProject } from "../validation";
import type { BrushPlane, EntityInstance, MapDoc } from "../../types/entities";

const FIX = (n: string) => join(fileURLToPath(new URL(".", import.meta.url)), "fixtures", n);

function plane(over: Partial<BrushPlane> = {}): BrushPlane {
  return {
    p1: [-256, -256, 0], p2: [-256, 256, 0], p3: [256, 256, 0],
    texture: "embeemap/gray", xOff: 0, yOff: 0, rotation: 0, xScale: 0.5, yScale: 0.5,
    ...over,
  };
}

// Floor quad (z=0), window order CCW seen from +z flipped for our normal -z.
const FLOOR_XYZ = [-256, -256, 0, 256, -256, 0, 256, 256, 0, -256, 256, 0];

function surf(over: Partial<BspSurfaceUv> = {}): BspSurfaceUv {
  return {
    index: 0, shaderIdx: 0, shaderName: "textures/embeemap/gray", type: 1,
    firstVert: 0, numVerts: 4, firstIndex: 0, numIndexes: 6,
    patchWidth: 0, patchHeight: 0,
    positions: new Float32Array(FLOOR_XYZ),
    // Baked from source scale 1 @ IMG32, rot 0: s = x/32, t = -y/32.
    sts: new Float32Array([-8, 8, 8, 8, 8, -8, -8, -8]),
    meanNormal: [0, 0, -1],
    ...over,
  };
}

function docWithPlane(p: BrushPlane): MapDoc {
  const doc = createEmptyMap("t", "empty");
  doc.worldBrushes = [{ planes: [p] }];
  return doc;
}

const GRAY32 = new Map([["embeemap/gray", { w: 32, h: 32 }]]);

/** Convert's system/origin cube: 16^3 centered on `center`, texdef 32 32 0 0.25 0.25. */
function originCube(center: [number, number, number]) {
  const cube = createBoxBrush(
    [center[0] - 8, center[1] - 8, center[2] - 8],
    [center[0] + 8, center[1] + 8, center[2] + 8],
    "system/origin",
  );
  for (const p of cube.planes) { p.xOff = 32; p.yOff = 32; p.rotation = 0; p.xScale = 0.25; p.yScale = 0.25; }
  return cube;
}

describe("applyUvRestore (unit)", () => {
  it("inverts 32px rescaling: dec 0.5 -> src 1", () => {
    const p = plane();
    const doc = docWithPlane(p);
    const r = applyUvRestore(doc, [surf()], GRAY32);
    expect(r.report.restored).toBe(1);
    expect(r.report.failed).toBe(0);
    expect(p.xScale).toBe(1);
    expect(p.yScale).toBe(1);
    expect(doc.uvRestore).toEqual({ restored: 1, failed: 0, reasons: {} });
  });

  it("inverts 128px doubling: dec 2 -> src 1", () => {
    const p = plane({ texture: "embeemap/checker128", xScale: 2, yScale: 2 });
    // Baked from source scale 1 @ IMG128: s = x/128, t = -y/128.
    const s = surf({
      shaderName: "textures/embeemap/checker128",
      sts: new Float32Array([-2, 2, 2, 2, 2, -2, -2, -2]),
    });
    const doc = docWithPlane(p);
    const r = applyUvRestore(doc, [s], new Map([["embeemap/checker128", { w: 128, h: 128 }]]));
    expect(r.report.restored).toBe(1);
    expect(p.xScale).toBe(1);
  });

  it("restores rot=90 without NaN (fit2 C1 hazard class)", () => {
    const p = plane({ rotation: 90 });
    // Baked rot90 src (V1 convention, empirically pinned by golden synth):
    // s = y/32, t = x/32 over the floor window order.
    const s = surf({ sts: new Float32Array([-8, -8, -8, 8, 8, 8, 8, -8]) });
    const doc = docWithPlane(p);
    const r = applyUvRestore(doc, [s], GRAY32);
    expect(r.report.restored).toBe(1);
    expect(Number.isFinite(p.xScale)).toBe(true);
    expect(p.rotation).toBe(90);
  });

  it("keeps + flags on unknown texsize; W110 fires once", () => {
    const p = plane();
    const doc = docWithPlane(p);
    const r = applyUvRestore(doc, [surf()], new Map());
    expect(r.report.failed).toBe(1);
    expect(r.report.reasons).toEqual({ UNKNOWN_TEXSIZE: 1 });
    expect(p.xScale).toBe(0.5); // untouched
    const codes = validateProject(doc, createEmptySiege("t", "T1", "T2")).map((i) => i.code);
    expect(codes.filter((c) => c === "W110")).toHaveLength(1);
  });

  it("keeps + flags RESIDUAL when baked STs disagree with the candidate", () => {
    const p = plane();
    const tampered = surf({ sts: new Float32Array([-8, 8, 8.01, 8, 8, -8, -8, -8]) });
    const doc = docWithPlane(p);
    const r = applyUvRestore(doc, [tampered], GRAY32);
    expect(r.report.restored).toBe(0);
    expect(r.report.reasons).toEqual({ RESIDUAL: 1 });
    expect(p.xScale).toBe(0.5);
  });

  it("leaves hidden faces (no matching surface) untouched, unflagged", () => {
    const p = plane({ p1: [-256, -256, 500], p2: [-256, 256, 500], p3: [256, 256, 500], xScale: 0.25, yScale: 0.25 });
    const doc = docWithPlane(p);
    const r = applyUvRestore(doc, [surf()], GRAY32);
    expect(r.report.hidden).toBe(1);
    expect(r.report.failed).toBe(0);
    expect(p.xScale).toBe(0.25);
  });

  it("skips tool textures without flagging", () => {
    const p = plane({ texture: "system/trigger" });
    const doc = docWithPlane(p);
    const r = applyUvRestore(doc, [surf({ shaderName: "textures/system/trigger" })], GRAY32);
    expect(r.report.skippedTool).toBe(1);
    expect(r.report.failed).toBe(0);
  });

  it("double-apply is a no-op for values (second candidate fails the gate)", () => {
    const p = plane();
    const doc = docWithPlane(p);
    applyUvRestore(doc, [surf()], GRAY32);
    expect(p.xScale).toBe(1);
    const r2 = applyUvRestore(doc, [surf()], GRAY32);
    expect(r2.report.restored).toBe(0);
    expect(p.xScale).toBe(1);
  });

  it("refits entity-origin brush planes from baked STs (convert shifts dec geometry)", () => {
    // Authored texdef: gray32, off (3,4), rot 0, scale 1. BSP STs are
    // absolute-coord (refit authoritative, lab VERDICT §4); convert emits
    // the SAME plane shifted by +origin (64,32,0) with distorted offsets.
    const baked = surf({
      sts: new Float32Array([
        -256 / 32 + 3 / 32, 256 / 32 + 4 / 32,
        256 / 32 + 3 / 32, 256 / 32 + 4 / 32,
        256 / 32 + 3 / 32, -256 / 32 + 4 / 32,
        -256 / 32 + 3 / 32, -256 / 32 + 4 / 32,
      ]),
    });
    const shifted = plane({
      p1: [-192, -224, 0], p2: [-192, 288, 0], p3: [320, 288, 0],
      xScale: 0.5, yScale: 0.5, xOff: 7, yOff: 11, // convert-distorted
    });
    const doc = createEmptyMap("t", "empty");
    doc.entities = [{
      id: "e_origin", classname: "func_breakable", fields: { classname: "func_breakable", health: "10" },
      brushes: [{ planes: [shifted] }],
    }];
    const r = applyUvRestore(doc, [baked], GRAY32);
    expect(r.report.refitted).toBe(1);
    expect(r.report.restored).toBe(1);
    expect(r.report.failed).toBe(0);
    expect(shifted.xScale).toBeCloseTo(1, 6);
    expect(shifted.yScale).toBeCloseTo(1, 6);
    expect(shifted.rotation).toBeCloseTo(0, 6);
    expect(Math.round(shifted.xOff)).toBe(3);
    expect(Math.round(shifted.yOff)).toBe(4);
  });

  it("restore → normalize (pipeline order): refit recovers authored texdefs, normalize then restores absolute coords", () => {
    // Same displaced/distorted plane as the refit test above, now with the
    // convert origin cube present. Pipeline order restore→normalize:
    // restore's findShifted+refit recovers authored texdef (3,4)/scale≈1
    // in the absolute frame; normalization then shifts geometry back by
    // -origin so coords and texdefs agree, and drops the cube.
    const baked = surf({
      sts: new Float32Array([
        -256 / 32 + 3 / 32, 256 / 32 + 4 / 32,
        256 / 32 + 3 / 32, 256 / 32 + 4 / 32,
        256 / 32 + 3 / 32, -256 / 32 + 4 / 32,
        -256 / 32 + 3 / 32, -256 / 32 + 4 / 32,
      ]),
    });
    const shifted = plane({
      p1: [-192, -224, 0], p2: [-192, 288, 0], p3: [320, 288, 0],
      xScale: 0.5, yScale: 0.5, xOff: 7, yOff: 11, // convert-distorted
    });
    const doc = createEmptyMap("t", "empty");
    const ent: EntityInstance = {
      id: "e_origin", classname: "func_breakable",
      fields: { classname: "func_breakable", health: "10" },
      brushes: [originCube([64, 32, 0]), { planes: [shifted] }],
    };
    doc.entities = [ent];

    const r = applyUvRestore(doc, [baked], GRAY32);
    expect(r.report.refitted).toBe(1);
    expect(r.report.restored).toBe(1);
    expect(r.report.failed).toBe(0);
    expect(shifted.xScale).toBeCloseTo(1, 6);
    expect(shifted.yScale).toBeCloseTo(1, 6);
    expect(Math.round(shifted.xOff)).toBe(3);
    expect(Math.round(shifted.yOff)).toBe(4);

    const notes = normalizeDecodedOrigins(doc);
    expect(notes.length).toBeGreaterThan(0);
    // Cube dropped; remaining plane back at authored (absolute) coords.
    // (Normalization rebuilds brushes via translateBrush, so assert on the
    // entity's stored plane, not the pre-normalize object.)
    expect(ent.brushes).toHaveLength(1);
    const restoredPlane = ent.brushes![0]!.planes[0]!;
    expect(restoredPlane.p1).toEqual([-256, -256, 0]);
    expect(restoredPlane.p2).toEqual([-256, 256, 0]);
    expect(restoredPlane.p3).toEqual([256, 256, 0]);
    expect(ent.fields.origin).toBe("64 32 0");
    expect(ent.origin).toEqual([64, 32, 0]);
    // Normalization does not touch texdefs restored above.
    expect(restoredPlane.xScale).toBeCloseTo(1, 6);
    expect(restoredPlane.yScale).toBeCloseTo(1, 6);
    expect(Math.round(restoredPlane.xOff)).toBe(3);
    expect(Math.round(restoredPlane.yOff)).toBe(4);
  });

  it("normalize → restore contrast (normal-aligned origin only): direct candidate verifies without the refit", () => {
    // Documented contrast, NOT the pipeline order: when the origin lies
    // along the plane normal (here +z for a floor), convert's in-plane
    // texture coordinates are undistorted (only the IMG/64 rescaling
    // remains), so after normalization the shipped direct candidate
    // forward-verifies — no refit needed, and this passes unedited.
    // For an IN-PLANE origin (the refit test above) convert distorts the
    // offsets, unshifting empties `shifted`, and this order would regress
    // to RESIDUAL — which is why the pipeline must restore first.
    // Authored: floor at z=64, texdef off (3,4) scale 1 (gray32).
    // Convert dec: z shifted to 128 by origin (0,0,64), texdef rescaled
    // only (scale 0.5, off (6,8)), plus the origin cube at (0,0,64).
    const baked = surf({
      positions: new Float32Array([-256, -256, 64, 256, -256, 64, 256, 256, 64, -256, 256, 64]),
      sts: new Float32Array([
        -256 / 32 + 3 / 32, 256 / 32 + 4 / 32,
        256 / 32 + 3 / 32, 256 / 32 + 4 / 32,
        256 / 32 + 3 / 32, -256 / 32 + 4 / 32,
        -256 / 32 + 3 / 32, -256 / 32 + 4 / 32,
      ]),
    });
    const shifted = plane({
      p1: [-256, -256, 128], p2: [-256, 256, 128], p3: [256, 256, 128],
      xScale: 0.5, yScale: 0.5, xOff: 6, yOff: 8,
    });
    const doc = createEmptyMap("t", "empty");
    const ent: EntityInstance = {
      id: "e_origin_z", classname: "func_breakable",
      fields: { classname: "func_breakable", health: "10" },
      brushes: [originCube([0, 0, 64]), { planes: [shifted] }],
    };
    doc.entities = [ent];

    const notes = normalizeDecodedOrigins(doc);
    expect(notes.length).toBeGreaterThan(0);
    expect(ent.brushes).toHaveLength(1);
    // Stored plane (translateBrush clones): assert coords on the entity's copy.
    const restoredPlane = ent.brushes![0]!.planes[0]!;
    expect(restoredPlane.p1).toEqual([-256, -256, 64]);
    expect(ent.fields.origin).toBe("0 0 64");
    expect(ent.origin).toEqual([0, 0, 64]);

    const r = applyUvRestore(doc, [baked], GRAY32);
    expect(r.report.restored).toBe(1);
    expect(r.report.refitted).toBe(0);
    expect(r.report.failed).toBe(0);
    expect(restoredPlane.xScale).toBeCloseTo(1, 6);
    expect(restoredPlane.yScale).toBeCloseTo(1, 6);
    expect(Math.round(restoredPlane.xOff)).toBe(3);
    expect(Math.round(restoredPlane.yOff)).toBe(4);
  });

  it("async wrapper resolves sizes only for matched keys", async () => {
    const p = plane();
    const doc = docWithPlane(p);
    const seen: string[] = [];
    const r = await restoreImportedUvs(doc, [surf()], async (k) => {
      seen.push(k);
      return k === "embeemap/gray" ? { w: 32, h: 32 } : null;
    });
    expect(r.report.restored).toBe(1);
    expect(seen).toEqual(["embeemap/gray"]);
  });
});

describe("golden synth round-trip (real compiler bytes)", () => {
  it("restores dec texdefs back to source values (mod IMG offsets)", () => {
    const bspBytes = new Uint8Array(readFileSync(FIX("uv-synth.bsp")));
    const parsed = parseBsp(bspBytes, { includeSurfaces: true });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const decText = readFileSync(FIX("uv-synth.dec.map"), "utf8");
    const { doc } = parseMap(decText, "synth");
    const sizes = new Map<string, { w: number; h: number }>([
      ["embeemap/gray", { w: 32, h: 32 }],
      ["embeemap/checker", { w: 64, h: 64 }],
      ["embeemap/nonsq", { w: 48, h: 16 }],
    ]);
    const r = applyUvRestore(doc, parsed.surfaces, sizes);
    expect(r.report.restored).toBeGreaterThan(0);
    expect(r.report.failed).toBe(0);
    // Source brush 1 texdef: gray (off 5,-7 rot 30 scale 0.5,2).
    const all = doc.worldBrushes.flatMap((b) => b.planes);
    const hit = all.find((p) => p.texture.includes("gray") && Math.abs(p.rotation - 30) < 1e-3);
    expect(hit).toBeTruthy();
    expect(hit!.xScale).toBeCloseTo(0.5, 6);
    expect(hit!.yScale).toBeCloseTo(2, 6);
    // Offsets are mod-IMG representatives: xOff ≡ 5 (mod 32), yOff ≡ -7 (mod 32).
    const mod = (v: number, m: number) => ((v % m) + m) % m;
    expect(mod(Math.round(hit!.xOff), 32)).toBe(5);
    expect(mod(Math.round(hit!.yOff), 32)).toBe(mod(-7, 32));
  });
});
