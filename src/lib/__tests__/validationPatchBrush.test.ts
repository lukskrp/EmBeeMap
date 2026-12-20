// Validation W112: interior patch surface penetrating a solid brush (warn, no fix).
//
// Geometry convention (arch()-style, cf. patchMesh.test.ts): patches are flat
// grids in the X-Z plane at constant Y (rows r -> Z, cols c -> X, verts
// row-major verts[r * height + c]). W112 is an INTERIOR test at S=4 with a
// scaled ring: samples within W112_RING_STEPS=2 tessellation steps of the
// patch border are exempt (guard: only when both lattice dimensions are
// >= 2*ring+3 = 7), as are segment-fallback hits whose clipped-interval
// midpoint is ring <= 2 — intentional edge embeds/seals live in that outer
// band. Ring 2 at S=4 preserves the R2 world-space exclusion band (1 step
// at S=2 = 32u on the default patch = 2 steps at S=4's 16u lattice step).
// A positive "interior crossing" box therefore starts at x=-16 while the
// patch tip is at x=64: the centre vert (x=0) lies retained inside the box,
// 16u past its entry face. Tip-only crossings (entry at x=32 — exactly one
// world-band of protrusion) stay quiet and are pinned as accepted
// true-positive loss in the ring describe block below. Flush/threshold
// cases move the box entry face to the tip (0u) or 1.5/2/3u before it;
// boxes are 64x64x64 unless noted. The threshold cases use a dense patch
// (0.25u S=4 lattice spacing): patchBrush has a segment fallback that fires
// when >1u of a tessellation edge lies inside the margin-shrunk brush,
// which on a coarse lattice would mask the sample-depth threshold — with
// 0.25u edges no portion can exceed 1u, so only the deepest retained sample
// depth (strictly >2u; near-tip retained samples sit at ring > 2) decides
// there.
import { describe, expect, it } from "vitest";
import { validateProject } from "../validation";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";
import { createBoxBrush } from "../paint";
import { normalizeDecodedOrigins } from "../importNormalize";
import type { Brush, EntityInstance, MapDoc, Patch } from "../../types/entities";

const WALL = "textures/kenney/orange_wall";
const TRIGGER = "system/trigger";
const SHADER = "test/w112patch";

function flatPatch(opts: {
  x0?: number; x1?: number; z0?: number; z1?: number; y?: number;
  width?: number; height?: number; shader?: string;
} = {}): Patch {
  const { x0 = -64, x1 = 64, z0 = 0, z1 = 128, y = 0, width: w = 5, height: h = 5, shader = SHADER } = opts;
  const verts: Patch["verts"] = [];
  for (let r = 0; r < w; r++) {
    for (let c = 0; c < h; c++) {
      verts.push({
        xyz: [x0 + ((x1 - x0) * c) / (h - 1), y, z0 + ((z1 - z0) * r) / (w - 1)],
        uv: [c / (h - 1), r / (w - 1)],
      });
    }
  }
  return { width: w, height: h, shader, verts };
}

/** Sub-2 strip (degenerate): a single row of points along X at fixed y/z. */
function stripPatch(x0 = -64, y = 0, z = 64): Patch {
  const verts: Patch["verts"] = [];
  for (let c = 0; c < 5; c++) verts.push({ xyz: [x0 + 32 * c, y, z], uv: [c / 4, 0] });
  return { width: 1, height: 5, shader: SHADER, verts };
}

/** Default patch with only its tip-edge control ring (c=4) pushed +X by `push`. */
function edgeEmbedPatch(push: number): Patch {
  const p = flatPatch();
  for (let r = 0; r < 5; r++) p.verts[r * 5 + 4]!.xyz[0] += push;
  return p;
}

function box(min: [number, number, number], max: [number, number, number], texture = WALL): Brush {
  return createBoxBrush(min, max, texture);
}

/**
 * Interior crossing: entry face at x=-16, so the default patch's centre
 * vert (x=0, z=64; S=4 lattice ring 4) lies retained inside, 16u past the
 * face. (Pre-R2 this started at x=32 — a tip-only crossing, now exempt.)
 */
const crossBox = () => box([-16, -32, 32], [96, 32, 96]);
/**
 * Interior crossing strip spanning z0..z1 (entry face x=-16). Splitting at
 * z=64 puts retained verts (x=0, z=48 / z=80, ring 3, depth 16u) inside
 * each half, so aggregation/index fixtures stay disjoint yet interior.
 */
const interiorStrip = (z0: number, z1: number) => box([-16, -32, z0], [96, 32, z1]);
/** Tip-only crossing: tip (x=64) protrudes exactly one world-band (32u = 2 S=4 steps) past x=32. */
const tipCrossBox = () => box([32, -32, 32], [96, 32, 96]);
/** Entry face exactly at the patch tip: a flush seal, zero penetration. */
const flushBox = () => box([64, -32, 32], [128, 32, 96]);
/**
 * Dense threshold patch: tip edge at x=0, 17x17 grid over an 8x8 area
 * (0.5u control spacing; the S=4 tessellation lattice is 33x33 at 0.25u).
 */
const thresholdPatch = () => flatPatch({ x0: -8, x1: 0, z0: 0, z1: 8, width: 17, height: 17 });
/** Entry face placed so the threshold patch tip protrudes exactly `depth` past it. */
const protrusionBox = (depth: number) => box([-depth, -32, -32], [64 - depth, 32, 32]);

function ent(classname: string, id: string, extra: { brushes?: Brush[]; patches?: Patch[] } = {}): EntityInstance {
  return {
    id, classname, origin: [0, 0, 0],
    fields: { classname, origin: "0 0 0" },
    ...(extra.brushes ? { brushes: extra.brushes } : {}),
    ...(extra.patches ? { patches: extra.patches } : {}),
  };
}

/** Convert's system/origin cube: 16^3 centered on `center`, texdef 32 32 0 0.25 0.25. */
function originCube(center: [number, number, number]): Brush {
  const cube = box(
    [center[0] - 8, center[1] - 8, center[2] - 8],
    [center[0] + 8, center[1] + 8, center[2] + 8],
    "system/origin",
  );
  for (const p of cube.planes) { p.xOff = 32; p.yOff = 32; p.rotation = 0; p.xScale = 0.25; p.yScale = 0.25; }
  return cube;
}

/** Entity in raw convert shape: no origin field/array yet (cube carries it). */
function decEnt(classname: string, id: string, extra: { brushes?: Brush[]; patches?: Patch[] } = {}): EntityInstance {
  const e = ent(classname, id, extra);
  delete e.origin;
  delete e.fields.origin;
  return e;
}

const baseDoc = (): MapDoc => createEmptyMap("t", "empty");
const validate = (doc: MapDoc) => validateProject(doc, createEmptySiege("t", "T1", "T2"));
const w112 = (doc: MapDoc) => validate(doc).filter((i) => i.code === "W112");

describe("validation W112 patch-vs-brush penetration", () => {
  it("A-positive: world patch crossing a world box warns once, no fix", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.worldBrushes = [crossBox()];
    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe("warn");
    expect(issues[0]!.fix).toBeUndefined();
    const msg = issues[0]!.message;
    expect(msg).toContain("World patch #0");
    expect(msg).toContain(`${SHADER} 5x5`);
    expect(msg).toContain("World brush #0");
    const m = /by up to (\d+)u|at least (\d+)u/.exec(msg);
    expect(m).toBeTruthy();
    expect(Number(m![1] ?? m![2])).toBeGreaterThan(2);
    if (msg.includes("at least")) expect(msg).toContain("brush thickness");
    expect(msg).toMatch(/\[(-?\d+),\s*(-?\d+),\s*(-?\d+)\]/);
    expect(msg).toContain("does not split");
    expect(msg).toContain("hidden/clipped");
    expect(msg).toContain("missing surface");
    expect(msg).toContain("flush");
  });

  it("A-negative: flush seal (box face exactly at the patch tip) is quiet", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.worldBrushes = [flushBox()];
    expect(w112(doc)).toHaveLength(0);
  });

  it("B-positive: world patch crossing an entity-owned box names the entity", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.entities = [ent("func_breakable", "breakable-1", { brushes: [crossBox()] })];
    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("World patch #0");
    expect(issues[0]!.message).toContain("func_breakable");
    expect(issues[0]!.message).toContain("breakable-1");
    expect(issues[0]!.message).toContain("brush #0");
  });

  it("C-positive: entity patch (func_static) crossing a world brush names the entity patch", () => {
    const doc = baseDoc();
    doc.worldBrushes = [crossBox()];
    doc.entities = [ent("func_static", "static-1", { patches: [flatPatch()] })];
    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("func_static");
    expect(issues[0]!.message).toContain("static-1");
    expect(issues[0]!.message).toContain("patch #0");
    expect(issues[0]!.message).toContain("World brush #0");
  });

  it("C-negative: entity patch flush against a world brush is quiet", () => {
    const doc = baseDoc();
    doc.worldBrushes = [flushBox()];
    doc.entities = [ent("func_static", "static-flush", { patches: [flatPatch()] })];
    expect(w112(doc)).toHaveLength(0);
  });

  it("D-negative: same-entity patch+brush crossing is excluded", () => {
    const doc = baseDoc();
    doc.entities = [ent("func_static", "static-self", { patches: [flatPatch()], brushes: [crossBox()] })];
    expect(w112(doc)).toHaveLength(0);
  });

  it("E-positive: entity A patch crossing entity B brush warns once (same-entity brush also present)", () => {
    const doc = baseDoc();
    // A's own brush crosses the patch's lower interior half in z 32..64
    // (excluded same-entity); B's crosses the upper half in z 64..96
    // (counted). Exactly one W112, naming both entities.
    doc.entities = [
      ent("func_static", "static-a", {
        patches: [flatPatch()],
        brushes: [interiorStrip(32, 64)],
      }),
      ent("func_breakable", "breakable-b", { brushes: [interiorStrip(64, 96)] }),
    ];
    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("static-a");
    expect(issues[0]!.message).toContain("breakable-b");
    expect(issues[0]!.message).toContain("patch #0");
    expect(issues[0]!.message).toContain("brush #0");
  });

  it("aggregation: 1 patch x 2 brushes warns twice (one per pair)", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.worldBrushes = [
      interiorStrip(32, 64),
      interiorStrip(64, 96),
    ];
    const issues = w112(doc);
    expect(issues).toHaveLength(2);
    expect(issues.some((i) => i.message.includes("brush #0"))).toBe(true);
    expect(issues.some((i) => i.message.includes("brush #1"))).toBe(true);
  });

  it("aggregation: 2 patches x 1 brush warns twice", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch({ y: 0 }), flatPatch({ y: 16 })];
    doc.worldBrushes = [crossBox()];
    const issues = w112(doc);
    expect(issues).toHaveLength(2);
    expect(issues.some((i) => i.message.includes("patch #0"))).toBe(true);
    expect(issues.some((i) => i.message.includes("patch #1"))).toBe(true);
    expect(issues.every((i) => i.message.includes("brush #0"))).toBe(true);
  });

  it("aggregation: one big crossing with many samples still warns once per pair", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch({ x0: -128, x1: 128, z0: 0, z1: 256, width: 9, height: 9 })];
    doc.worldBrushes = [box([0, -32, 64], [64, 32, 192])];
    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("patch #0");
    expect(issues[0]!.message).toContain("brush #0");
  });

  it("threshold: protrusion of 1.5u stays quiet", () => {
    const doc = baseDoc();
    doc.worldPatches = [thresholdPatch()];
    doc.worldBrushes = [protrusionBox(1.5)];
    expect(w112(doc)).toHaveLength(0);
  });

  it("threshold: protrusion of exactly 2u stays quiet (strictly greater warns)", () => {
    const doc = baseDoc();
    doc.worldPatches = [thresholdPatch()];
    doc.worldBrushes = [protrusionBox(2)];
    expect(w112(doc)).toHaveLength(0);
  });

  it("threshold: protrusion of 3u warns", () => {
    const doc = baseDoc();
    doc.worldPatches = [thresholdPatch()];
    doc.worldBrushes = [protrusionBox(3)];
    expect(w112(doc)).toHaveLength(1);
  });

  it("trigger brushes are excluded (world and entity-owned)", () => {
    const worldTrigger = baseDoc();
    worldTrigger.worldPatches = [flatPatch()];
    worldTrigger.worldBrushes = [box([32, -32, 32], [96, 32, 96], TRIGGER)];
    expect(w112(worldTrigger)).toHaveLength(0);

    const entityTrigger = baseDoc();
    entityTrigger.worldPatches = [flatPatch()];
    entityTrigger.entities = [
      ent("trigger_once", "trig-1", { brushes: [box([32, -32, 32], [96, 32, 96], TRIGGER)] }),
    ];
    expect(w112(entityTrigger)).toHaveLength(0);
  });

  it("degenerate patch produces W111 but no W112", () => {
    const doc = baseDoc();
    doc.worldPatches = [stripPatch()];
    doc.worldBrushes = [crossBox()];
    const all = validate(doc);
    expect(all.filter((i) => i.code === "W111")).toHaveLength(1);
    expect(all.filter((i) => i.code === "W112")).toHaveLength(0);
  });

  it("index disambiguation: two entities each with brush #0 are named distinctly", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.entities = [
      ent("func_breakable", "breakable-a", { brushes: [interiorStrip(32, 64)] }),
      ent("func_breakable", "breakable-b", { brushes: [interiorStrip(64, 96)] }),
    ];
    const issues = w112(doc);
    expect(issues).toHaveLength(2);
    expect(issues.every((i) => i.message.includes("brush #0"))).toBe(true);
    expect(issues.some((i) => i.message.includes("breakable-a"))).toBe(true);
    expect(issues.some((i) => i.message.includes("breakable-b"))).toBe(true);
    expect(issues[0]!.message).not.toBe(issues[1]!.message);
  });

  it("empty-doc safety: patches with no brushes neither throws nor warns", () => {
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.worldBrushes = [];
    doc.entities = [ent("func_static", "static-lonely", { patches: [flatPatch()] })];
    expect(() => validate(doc)).not.toThrow();
    expect(w112(doc)).toHaveLength(0);
  });

  it("empty-doc safety: doc omitting worldPatches neither throws nor warns", () => {
    const doc = baseDoc();
    doc.worldPatches = undefined;
    doc.worldBrushes = [crossBox()];
    expect(() => validate(doc)).not.toThrow();
    expect(w112(doc)).toHaveLength(0);
  });

  it("coexistence: W108/W109/W111 still fire alongside W112", () => {
    const doc = baseDoc();
    // Two overlapping world boxes with a shared coplanar top face (W108 +
    // W109), far from the patch action at the origin.
    doc.worldBrushes = [
      box([256, -64, 256], [384, 64, 320]),
      box([320, -64, 256], [448, 64, 320]),
      crossBox(),
    ];
    doc.worldPatches = [flatPatch(), stripPatch(1024, 0, 1024)];
    const all = validate(doc);
    const codes = all.map((i) => i.code);
    expect(codes).toContain("W108");
    expect(codes).toContain("W109");
    expect(codes).toContain("W111");
    expect(codes).toContain("W112");
    expect(all.filter((i) => i.code === "W112")).toHaveLength(1);
  });
});

describe("W112 ring-2 interior semantics (R2 band preserved at S=4)", () => {
  it("(a) tip protrusion of <=1 world-band stays quiet (accepted TP loss)", () => {
    // Default patch lattice step along X is 16u at S=4 (tip at x=64); the
    // ring-2 exclusion band spans 32u from the tip (2 steps). Entry faces
    // at x=48 (16u, half a band) and x=32 (32u, exactly one band) leave the
    // whole penetration strip within ring <= 2 of the iv=8 border: quiet,
    // even though the tip verts sit 16u/32u past the face. This is the
    // documented true-positive loss of the ring rule (pre-R2 fixtures
    // like tipCrossBox warned here).
    for (const entryX of [48, 32]) {
      const doc = baseDoc();
      doc.worldPatches = [flatPatch()];
      doc.worldBrushes = [box([entryX, -32, 32], [96, 32, 96])];
      expect(w112(doc)).toHaveLength(0);
    }
  });

  it("(b) tip protrusion of >1 world-band warns once past the ring", () => {
    // crossBox entry at x=-16: the 80u tip protrusion (2.5 bands) reaches
    // the retained centre vert (x=0, ring 4, depth 16u), so it warns.
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.worldBrushes = [crossBox()];
    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("World patch #0");
    expect(issues[0]!.message).toContain("World brush #0");
  });

  it("(c) edge-embed seal: tip ring pushed 4u/8u into a wall stays quiet", () => {
    // Intentional seal geometry: the patch tip ring (c=4 control verts) is
    // pushed +X 4u/8u past the flush wall face (x=64, flushBox geometry),
    // while every other sample stays outside the wall. The embedded tip
    // samples sit at depth 4u/8u but are ring 0 exempt (P-A embed seals).
    // In-plane on purpose: a +Y (normal) outer-ring push blends through the
    // first Bezier cell into retained interior samples (ring > 2) and
    // correctly warns — that is interior penetration, not a seal.
    for (const push of [4, 8]) {
      const doc = baseDoc();
      doc.worldPatches = [edgeEmbedPatch(push)];
      doc.worldBrushes = [flushBox()];
      expect(w112(doc)).toHaveLength(0);
    }
  });

  it("(d) whole-patch dy-4/dy-8 shift of a tip crossing stays quiet (accepted TP loss)", () => {
    // A genuine 32u-deep tip penetration (tipCrossBox) with the whole patch
    // shifted dy=-4/-8 in Y (still inside the box's y -32..32 span): the
    // penetration is still border-strip only, so the scaled ring-2 band
    // misses it at either shift. Documents the TP-loss class alongside
    // (a); a whole-surface embed that reaches retained interior samples
    // (ring > 2) at depth > 2u is NOT exempt and still warns (see B/C/E
    // positives).
    for (const dy of [-4, -8]) {
      const doc = baseDoc();
      doc.worldPatches = [flatPatch({ y: dy })];
      doc.worldBrushes = [tipCrossBox()];
      expect(w112(doc)).toHaveLength(0);
    }
  });

  it("(e) 3x3 patch: small-lattice guard keeps tip/interior crossings detectable", () => {
    // A 3x3 control patch tessellates to a 5x5 lattice at S=4, below the
    // nu>=7 && nv>=7 guard (2*ring+3), so no ring exclusion applies: both
    // the interior crossing (centre vert x=0 inside crossBox) and the
    // tip-only crossing (tipCrossBox) warn, pinning the guard.
    const interior = baseDoc();
    interior.worldPatches = [flatPatch({ width: 3, height: 3 })];
    interior.worldBrushes = [crossBox()];
    expect(w112(interior)).toHaveLength(1);

    const tip = baseDoc();
    tip.worldPatches = [flatPatch({ width: 3, height: 3 })];
    tip.worldBrushes = [tipCrossBox()];
    expect(w112(tip)).toHaveLength(1);
  });

  it("(f) non-square 9x5 patch (9x5 Bezier lattice): near-edge quiet, interior warns", () => {
    // flatPatch({width:9,height:5}) is both-odd, so tessellation decodes
    // as Bezier nu=17 x nv=9 at S=4 (both >= 7: guard applies, ring is
    // per-axis). TipCrossBox (entry x=32) penetrates only samples within
    // ring <= 2 of the nv=9 axis border (iv>=6) — plus ring<=2
    // midpoints/centroids — and stays quiet; crossBox (entry x=-16)
    // reaches the centre vert (iu=8, iv=4, ring 4) and warns.
    // Pins that ring distances are decoded per-axis, not assumed square.
    const nearEdge = baseDoc();
    nearEdge.worldPatches = [flatPatch({ width: 9, height: 5 })];
    nearEdge.worldBrushes = [tipCrossBox()];
    expect(w112(nearEdge)).toHaveLength(0);

    const interior = baseDoc();
    interior.worldPatches = [flatPatch({ width: 9, height: 5 })];
    interior.worldBrushes = [crossBox()];
    expect(w112(interior)).toHaveLength(1);
  });

  it("(f) non-square CR-path patch (9x4): near-edge quiet, interior warns", () => {
    // flatPatch({width:9,height:4}) has an even dimension, so tessellation
    // takes the Catmull-Rom fallback: nu=33 x nv=13 at S=4 (both >= 7).
    // Near-edge box (entry x=40) contains only ring<=2 samples (iv>=10:
    // x~42.7 and the tip); retained iv=9 (x=32) and its iv=9.5 midpoints
    // (x~37.3) fall short of the face. Interior box (entry x=-16) reaches
    // retained iv=5 (x~-11, depth ~5u). Pins CR lattice decode (nu/nv from
    // the fallback formula) in patchBrush.
    const nearEdge = baseDoc();
    nearEdge.worldPatches = [flatPatch({ width: 9, height: 4 })];
    nearEdge.worldBrushes = [box([40, -32, 32], [96, 32, 96])];
    expect(w112(nearEdge)).toHaveLength(0);

    const interior = baseDoc();
    interior.worldPatches = [flatPatch({ width: 9, height: 4 })];
    interior.worldBrushes = [crossBox()];
    expect(w112(interior)).toHaveLength(1);
  });

  it("(g) protrusion past the retained band warns via retained midpoints", () => {
    // Entry at x=16 (the last retained vert column, iv=5): the 48u tip
    // protrusion is 1.5 world-bands. Retained iv=5.5 edge midpoints
    // (x=24, ring 2.5, depth 8u) lie inside, so it warns — sharpening (b)'s
    // 2.5-band case to just past the band edge. Contrast (a): entry at
    // x=32 (exactly 1 band) stays quiet.
    const doc = baseDoc();
    doc.worldPatches = [flatPatch()];
    doc.worldBrushes = [box([16, -32, 32], [96, 32, 96])];
    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("World patch #0");
    expect(issues[0]!.message).toContain("World brush #0");
  });
});

describe("normalize-then-validate (R1 origin normalization, import order)", () => {
  const w107 = (doc: MapDoc) => validate(doc).filter((i) => i.code === "W107");
  const w111 = (doc: MapDoc) => validate(doc).filter((i) => i.code === "W111");

  it("entity patch displaced +origin away from a crossing world brush: W112 false-negative pre-normalize, fires post-normalize", () => {
    // Authored patch = flatPatch() (centre vert x=0 lies inside crossBox,
    // whose entry face is x=-16).
    // Convert displaced it by origin (64,64,0): x 0..128 at y=64, clear of
    // the world brush (y -32..32) — a latent false negative until the
    // origin cube is consumed and geometry shifted back.
    const doc = baseDoc();
    doc.worldBrushes = [crossBox()];
    const e = decEnt("func_static", "static-norm", {
      brushes: [originCube([64, 64, 0])],
      patches: [flatPatch({ x0: 0, x1: 128, y: 64 })],
    });
    doc.entities = [e];
    expect(w112(doc)).toHaveLength(0);

    const notes = normalizeDecodedOrigins(doc);
    expect(notes.length).toBeGreaterThan(0);
    expect(e.fields.origin).toBe("64 64 0");
    expect(e.origin).toEqual([64, 64, 0]);
    expect(e.brushes?.length ?? 0).toBe(0);
    expect(e.patches![0].verts[0]!.xyz).toEqual([-64, 0, 0]);
    expect(e.patches![0].verts[e.patches![0].verts.length - 1]!.xyz).toEqual([64, 0, 128]);

    const issues = w112(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("static-norm");
    expect(issues[0]!.message).toContain("patch #0");
    expect(issues[0]!.message).toContain("World brush #0");
  });

  it("degenerate entity patch post-normalize: W111 only, no W112", () => {
    // Same displacement, but a sub-2 strip: translation-invariant W111 at
    // restored coords, and the degenerate surface never counts for W112
    // even though its restored row crosses the world brush's x/y/z range.
    const doc = baseDoc();
    doc.worldBrushes = [crossBox()];
    const e = decEnt("func_static", "static-degen", {
      brushes: [originCube([64, 64, 0])],
      patches: [stripPatch(0, 64, 64)],
    });
    doc.entities = [e];
    normalizeDecodedOrigins(doc);
    expect(e.patches![0].verts[0]!.xyz).toEqual([-64, 0, 64]);
    const all = validate(doc);
    expect(all.filter((i) => i.code === "W111")).toHaveLength(1);
    expect(all.filter((i) => i.code === "W112")).toHaveLength(0);
    expect(w111(doc)).toHaveLength(1);
  });

  it("trigger entity normalized: origin cube no longer trips a spurious W107", () => {
    // Convert shape: trigger brush (all system/trigger) shifted by
    // origin (64,32,0), plus the system/origin cube. Pre-normalize the
    // cube's 6 faces are non-trigger faces → spurious W107; after the
    // cube is dropped and the trigger brush restored, W107 stays quiet.
    const doc = baseDoc();
    const e = decEnt("trigger_once", "trig-norm", {
      brushes: [
        originCube([64, 32, 0]),
        box([64, 32, 0], [128, 96, 64], TRIGGER),
      ],
    });
    doc.entities = [e];
    expect(w107(doc)).toHaveLength(1);
    expect(w107(doc)[0]!.message).toContain("system/origin");

    const notes = normalizeDecodedOrigins(doc);
    expect(notes.length).toBeGreaterThan(0);
    expect(e.fields.origin).toBe("64 32 0");
    expect(e.origin).toEqual([64, 32, 0]);
    expect(e.brushes).toHaveLength(1);
    expect(e.brushes![0].planes.every((p) => p.texture === TRIGGER)).toBe(true);
    expect(w107(doc)).toHaveLength(0);
  });
});
