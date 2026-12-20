// R1 origin normalization: undo q3map2 -convert's synthetic
// `system/origin` cube + `+origin` geometry translation (probe-pinned in
// F:\tmp\r1-probe\REPORT.md). Decoded docs are simulated the way convert
// emits them: cube centered on the authored origin, remaining brushes and
// patch verts displaced by +origin, no `origin` key anywhere.
import { describe, expect, it } from "vitest";
import { brushBBox, translateBrush, type V3 } from "../gizmo";
import { normalizeDecodedOrigins, ORIGIN_CUBE_SPAN, ORIGIN_CUBE_TOL } from "../importNormalize";
import { parseMap, serializeMap, serializeMapForCompiler } from "../mapParser";
import { createEmptyMap } from "../newmap";
import { createBoxBrush } from "../paint";
import { translatePatch } from "../patch";
import type { Brush, EntityInstance, MapDoc, Patch } from "../../types/entities";

const O: V3 = [64, 32, 0];
const TEX = "textures/embeemap/gray";

/** Synthetic origin cube convert emits: 16^3 box centered on `center`. */
function cube(center: V3, texture = "system/origin"): Brush {
  return createBoxBrush(
    [center[0] - 8, center[1] - 8, center[2] - 8],
    [center[0] + 8, center[1] + 8, center[2] + 8],
    texture
  );
}

function authoredBrush(): Brush {
  return createBoxBrush([96, -32, 0], [160, 32, 64], TEX);
}

/** Authored brush as convert emits it: displaced by +origin. */
function displacedBrush(origin: V3 = O): Brush {
  return translateBrush(authoredBrush(), origin);
}

function authoredPatch(): Patch {
  return {
    width: 2,
    height: 2,
    shader: "embeemap/gray",
    verts: [
      { xyz: [-64, 180, 16], uv: [0, 0] },
      { xyz: [64, 180, 16], uv: [1, 0] },
      { xyz: [-64, 204, 80], uv: [0, 1] },
      { xyz: [64, 204, 80], uv: [1, 1] },
    ],
  };
}

/** Authored patch as convert emits it: xyz displaced by +origin, uv exact. */
function displacedPatch(origin: V3 = O): Patch {
  return translatePatch(authoredPatch(), origin);
}

let entN = 0;
function ent(
  classname: string,
  extra: { brushes?: Brush[]; patches?: Patch[]; fields?: Record<string, string> } = {}
): EntityInstance {
  return {
    id: `in_${++entN}`,
    classname,
    fields: { classname, ...(extra.fields ?? {}) },
    ...(extra.brushes ? { brushes: extra.brushes } : {}),
    ...(extra.patches ? { patches: extra.patches } : {}),
  };
}

function docWith(e: EntityInstance): MapDoc {
  const doc = createEmptyMap("t", "empty");
  doc.entities = [e];
  return doc;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function stripIds(doc: MapDoc) {
  return {
    ...doc,
    entities: doc.entities.map(({ id: _id, ...rest }) => rest),
  };
}

function texdefTuples(b: Brush) {
  return b.planes.map((p) => [
    p.texture, p.xOff, p.yOff, p.rotation, p.xScale, p.yScale,
    p.contents, p.surfaceFlags, p.value,
  ]);
}

/** Patch back at authored xyz (within the probe's 1e-6), uv/shader/dims exact. */
function expectPatchAtAuthored(patch: Patch, authored: Patch) {
  expect(patch.width).toBe(authored.width);
  expect(patch.height).toBe(authored.height);
  expect(patch.shader).toBe(authored.shader);
  expect(patch.verts).toHaveLength(authored.verts.length);
  patch.verts.forEach((v, i) => {
    const a = authored.verts[i]!;
    expect(v.uv).toEqual(a.uv);
    for (let ax = 0; ax < 3; ax++) {
      expect(Math.abs(v.xyz[ax]! - a.xyz[ax]!)).toBeLessThanOrEqual(1e-6);
    }
  });
}

describe("normalizeDecodedOrigins", () => {
  it("exports the probe-pinned span/tolerance constants", () => {
    expect(ORIGIN_CUBE_SPAN).toBe(16);
    expect(ORIGIN_CUBE_TOL).toBe(0.01);
  });

  it("1. basic brush entity: cube removed, geometry unshifted, origin restored, texdefs untouched", () => {
    const displaced = displacedBrush();
    displaced.planes.forEach((p, i) => {
      p.xOff = 10 + i;
      p.yOff = -20 + i;
      p.rotation = 15;
      p.xScale = 0.5;
      p.yScale = 2;
      p.contents = 1;
      p.surfaceFlags = 2;
      p.value = 3;
    });
    const texBefore = texdefTuples(displaced);
    const e = ent("func_breakable", {
      fields: { health: "10" },
      brushes: [cube(O), displaced],
    });
    const doc = docWith(e);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual(["normalized origin on 1 owner, removed 1 origin brush"]);
    expect(e.origin).toEqual([64, 32, 0]);
    expect(e.fields.origin).toBe("64 32 0");
    expect(e.brushes).toHaveLength(1);
    expect(brushBBox(e.brushes![0]!)).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
    expect(e.brushes![0]!.planes.map((p) => [p.p1, p.p2, p.p3]))
      .toEqual(authoredBrush().planes.map((p) => [p.p1, p.p2, p.p3]));
    expect(texdefTuples(e.brushes![0]!)).toEqual(texBefore);
  });

  it("2. patch entity: xyz unshifted (uv/shader/dims unchanged), patch is a fresh object", () => {
    const patch = displacedPatch();
    const e = ent("func_static", { brushes: [cube(O)], patches: [patch] });
    const doc = docWith(e);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toHaveLength(1);
    expect(e.patches).toHaveLength(1);
    expect(e.patches![0]).not.toBe(patch);
    expectPatchAtAuthored(e.patches![0]!, authoredPatch());
    expect(e.origin).toEqual([64, 32, 0]);
    expect(e.fields.origin).toBe("64 32 0");
  });

  it("3. patch-only entity: cube was the sole brush -> brushes undefined; serialize/parse round-trip stable", () => {
    const e = ent("func_static", { brushes: [cube(O)], patches: [displacedPatch()] });
    const doc = docWith(e);

    normalizeDecodedOrigins(doc);

    expect(e.brushes).toBeUndefined();
    expect(e.origin).toEqual([64, 32, 0]);
    expect(e.fields.origin).toBe("64 32 0");

    const once = parseMap(serializeMap(doc), "t").doc;
    const twice = parseMap(serializeMap(once), "t").doc;
    expect(stripIds(twice)).toEqual(stripIds(once));
    expect(once.entities[0]!.brushes).toBeUndefined();
    expect(once.entities[0]!.origin).toEqual([64, 32, 0]);
    expect(once.entities[0]!.fields.origin).toBe("64 32 0");
    expectPatchAtAuthored(once.entities[0]!.patches![0]!, authoredPatch());
  });

  it("4. mixed brush+patch entity: a single shift applies to both", () => {
    const e = ent("func_static", {
      brushes: [cube(O), displacedBrush()],
      patches: [displacedPatch()],
    });
    const doc = docWith(e);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual(["normalized origin on 1 owner, removed 1 origin brush"]);
    expect(e.brushes).toHaveLength(1);
    expect(brushBBox(e.brushes![0]!)).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
    expectPatchAtAuthored(e.patches![0]!, authoredPatch());
    expect(e.origin).toEqual([64, 32, 0]);
  });

  it("5. worldspawn cube: world brushes and patches shifted, worldspawn.origin set", () => {
    const doc = createEmptyMap("t", "empty");
    doc.worldBrushes = [cube(O), displacedBrush()];
    doc.worldPatches = [displacedPatch()];

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual(["normalized origin on 1 owner, removed 1 origin brush"]);
    expect(doc.worldBrushes).toHaveLength(1);
    expect(brushBBox(doc.worldBrushes[0]!)).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
    expectPatchAtAuthored(doc.worldPatches![0]!, authoredPatch());
    expect(doc.worldspawn.origin).toBe("64 32 0");
  });

  it("6. no cube: doc deep-equal afterwards, no notes", () => {
    const e = ent("func_breakable", {
      brushes: [authoredBrush()],
      patches: [authoredPatch()],
    });
    const doc = docWith(e);
    doc.worldBrushes = [authoredBrush()];
    const before = clone(doc);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual([]);
    expect(doc).toEqual(before);
  });

  it("7. pre-existing fields.origin guards the owner (cube present, untouched, no notes)", () => {
    const e = ent("func_breakable", {
      fields: { origin: "1 2 3" },
      brushes: [cube(O), displacedBrush()],
    });
    const doc = docWith(e);
    const before = clone(doc);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual([]);
    expect(doc).toEqual(before);
    expect(e.origin).toBeUndefined();
    expect(e.brushes).toHaveLength(2);
  });

  it("7b. pre-existing e.origin array alone also guards the owner", () => {
    const e = ent("func_breakable", { brushes: [cube(O), displacedBrush()] });
    e.origin = [1, 2, 3];
    const doc = docWith(e);
    const before = clone(doc);

    expect(normalizeDecodedOrigins(doc)).toEqual([]);
    expect(doc).toEqual(before);
  });

  it("8. idempotent: second run returns [] and leaves coords unchanged", () => {
    const e = ent("func_breakable", {
      brushes: [cube(O), displacedBrush()],
      patches: [displacedPatch()],
    });
    const doc = docWith(e);

    expect(normalizeDecodedOrigins(doc)).toHaveLength(1);
    const afterFirst = clone(doc);

    expect(normalizeDecodedOrigins(doc)).toEqual([]);
    expect(doc).toEqual(afterFirst);
  });

  it("9a. two same-center cubes: both removed, single shift", () => {
    const e = ent("func_breakable", {
      brushes: [cube(O), cube(O), displacedBrush()],
    });
    const doc = docWith(e);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual(["normalized origin on 1 owner, removed 2 origin brushes"]);
    expect(e.brushes).toHaveLength(1);
    expect(brushBBox(e.brushes![0]!)).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
    expect(e.origin).toEqual([64, 32, 0]);
  });

  it("9b. conflicting cube centers: owner untouched + note, no origin set", () => {
    const e = ent("func_breakable", {
      brushes: [cube(O), cube([128, 32, 0]), displacedBrush()],
    });
    const doc = docWith(e);
    const before = clone(doc);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("conflicting");
    expect(doc).toEqual(before);
    expect(e.origin).toBeUndefined();
    expect(e.fields.origin).toBeUndefined();
  });

  it("10. zero-origin cube: removed, coords unchanged, no origin fields set", () => {
    const e = ent("func_breakable", {
      brushes: [cube([0, 0, 0]), authoredBrush()],
    });
    const doc = docWith(e);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual(["normalized origin on 1 owner, removed 1 origin brush"]);
    expect(e.brushes).toHaveLength(1);
    expect(brushBBox(e.brushes![0]!)).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
    expect(e.origin).toBeUndefined();
    expect(e.fields.origin).toBeUndefined();
  });

  it("11. mixed-texture brush (1 origin face): not a candidate, untouched + note", () => {
    const mixed = cube(O);
    mixed.planes.forEach((p, i) => {
      if (i > 0) p.texture = TEX;
    });
    const e = ent("func_breakable", { brushes: [mixed] });
    const doc = docWith(e);
    const before = clone(doc);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("unrecognized");
    expect(doc).toEqual(before);
    expect(e.origin).toBeUndefined();
    expect(e.fields.origin).toBeUndefined();
  });

  it("12. textures/system/origin token also normalizes", () => {
    const e = ent("func_breakable", {
      brushes: [cube(O, "textures/system/origin"), displacedBrush()],
    });
    const doc = docWith(e);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual(["normalized origin on 1 owner, removed 1 origin brush"]);
    expect(e.brushes).toHaveLength(1);
    expect(brushBBox(e.brushes![0]!)).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
    expect(e.fields.origin).toBe("64 32 0");
  });

  it("13. span-64 all-origin cube: left in place + note (locks the tolerance)", () => {
    const big = createBoxBrush(
      [O[0] - 32, O[1] - 32, O[2] - 32],
      [O[0] + 32, O[1] + 32, O[2] + 32],
      "system/origin"
    );
    const e = ent("func_breakable", { brushes: [big] });
    const doc = docWith(e);
    const before = clone(doc);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("unrecognized");
    expect(doc).toEqual(before);
    expect(e.origin).toBeUndefined();
  });

  it("14. fractional center: exact shift and 3dp-trimmed origin string", () => {
    const F: V3 = [64.5, -32.25, 0];
    const e = ent("func_breakable", {
      brushes: [cube(F), displacedBrush(F)],
    });
    const doc = docWith(e);

    const notes = normalizeDecodedOrigins(doc);

    expect(notes).toEqual(["normalized origin on 1 owner, removed 1 origin brush"]);
    expect(e.origin).toEqual([64.5, -32.25, 0]);
    expect(e.fields.origin).toBe("64.5 -32.25 0");
    expect(e.brushes).toHaveLength(1);
    expect(brushBBox(e.brushes![0]!)).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
  });

  it("15. serialization: no system/origin remains, restored origin key present", () => {
    const e = ent("func_breakable", {
      brushes: [cube(O), displacedBrush()],
    });
    const doc = docWith(e);
    normalizeDecodedOrigins(doc);

    const text = serializeMapForCompiler(doc);

    expect(text).not.toContain("system/origin");
    expect(text).toContain('"origin" "64 32 0"');
  });

  it("16. malformed cube (NaN plane point): never throws, owner untouched + note", () => {
    const bad = cube(O);
    bad.planes[0]!.p1 = [Number.NaN, 0, 0];
    const e = ent("func_breakable", { brushes: [bad, displacedBrush()] });
    const doc = docWith(e);

    let notes: string[] = [];
    expect(() => {
      notes = normalizeDecodedOrigins(doc);
    }).not.toThrow();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("unrecognized");
    expect(e.brushes).toHaveLength(2);
    expect(e.origin).toBeUndefined();
    expect(brushBBox(e.brushes![1]!)).toEqual({ min: [160, 0, 0], max: [224, 64, 64] });
  });
});
