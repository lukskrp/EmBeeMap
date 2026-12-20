// Canonical import order: deterministic (classname, body) entity sort +
// brush sort + _q3map2_* stripping. Pure reorder: no numbers rewritten,
// no tokens touched.
import { describe, expect, it } from "vitest";
import { createEmptyMap } from "../newmap";
import { createBoxBrush } from "../paint";
import { canonicalizeImportedDoc } from "../mapCanonical";
import { normalizeDecodedOrigins } from "../importNormalize";
import type { EntityInstance, MapDoc } from "../../types/entities";

function docWith(entities: EntityInstance[]): MapDoc {
  const doc = createEmptyMap("c", "empty");
  doc.worldBrushes = [];
  doc.entities = entities;
  return doc;
}

const ent = (id: string, classname: string, fields: Record<string, string> = {}, brushes = true): EntityInstance => ({
  id,
  classname,
  fields: { classname, ...fields },
  ...(brushes ? { brushes: [createBoxBrush([0, 0, 0], [32, 32, 32], "x")] } : {}),
});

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

/** Two convert-shaped entities carrying origin cubes + displaced brushes. */
function originDoc(reversed: boolean): MapDoc {
  const a = originCube([64, 32, 0]);
  const aBrush = createBoxBrush([160, 0, 0], [224, 64, 64], "a"); // authored [96,-32,0]..[160,32,64]
  const b = originCube([48, 0, 16]);
  const bBrush = createBoxBrush([48, 0, 16], [80, 32, 48], "b"); // authored [0,0,0]..[32,32,32]
  const entities: EntityInstance[] = [
    {
      id: "e1", classname: "func_breakable",
      fields: { classname: "func_breakable", health: "10" },
      brushes: reversed ? [aBrush, a] : [a, aBrush],
    },
    {
      id: "e2", classname: "func_static",
      fields: { classname: "func_static", targetname: "b" },
      brushes: reversed ? [bBrush, b] : [b, bBrush],
    },
  ];
  if (reversed) entities.reverse();
  return docWith(entities);
}

function originSig(d: MapDoc): string[] {
  return d.entities.map((e) => {
    const boxes = (e.brushes ?? []).map((br) => {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (const p of br.planes) for (const pt of [p.p1, p.p2, p.p3]) {
        for (let ax = 0; ax < 3; ax++) {
          if (pt[ax]! < min[ax]!) min[ax] = pt[ax]!;
          if (pt[ax]! > max[ax]!) max[ax] = pt[ax]!;
        }
      }
      return `${min.join(",")}..${max.join(",")}`;
    });
    return [e.classname, e.fields.origin ?? "", e.fields.health ?? "", e.fields.targetname ?? "", boxes.join(";")].join("|");
  });
}

describe("canonicalizeImportedDoc", () => {
  it("sorts entities by (classname, body) and reports it", () => {
    const doc = docWith([
      ent("e3", "zeta"),
      ent("e1", "alpha", { targetname: "b" }),
      ent("e2", "alpha", { targetname: "a" }),
    ]);
    const notes = canonicalizeImportedDoc(doc);
    expect(doc.entities.map((e) => e.id)).toEqual(["e2", "e1", "e3"]);
    expect(notes.some((n) => n.includes("sorted 3 entities"))).toBe(true);
  });

  it("sorts patches geometry-keyed on import (convert reorders them)", () => {
    const doc = createEmptyMap("c", "empty");
    const mkPatch = (x0: number) => ({
      width: 2, height: 2, shader: "embeemap/gray",
      verts: [
        { xyz: [x0, 0, 0] as [number, number, number], uv: [0, 0] as [number, number] },
        { xyz: [x0 + 64, 0, 16] as [number, number, number], uv: [1, 0] as [number, number] },
        { xyz: [x0, 32, 16] as [number, number, number], uv: [0, 1] as [number, number] },
        { xyz: [x0 + 64, 32, 32] as [number, number, number], uv: [1, 1] as [number, number] },
      ],
    });
    doc.worldPatches = [mkPatch(200), mkPatch(0)];
    const notes = canonicalizeImportedDoc(doc);
    expect(doc.worldPatches![0].verts[0]!.xyz[0]).toBe(0);
    expect(notes.some((n) => n.includes("sorted 2 patches"))).toBe(true);
    // Idempotent second pass.
    expect(canonicalizeImportedDoc(doc)).toEqual([]);
  });

  it("is idempotent: second run is a no-op with no notes", () => {
    const doc = docWith([ent("e2", "b"), ent("e1", "a")]);
    canonicalizeImportedDoc(doc);
    const before = JSON.stringify(doc);
    expect(canonicalizeImportedDoc(doc)).toEqual([]);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("is order-insensitive: shuffled inputs converge", () => {
    const mk = () => docWith([ent("e1", "b"), ent("e2", "a"), ent("e3", "c")]);
    const a = mk(); canonicalizeImportedDoc(a);
    const b = mk();
    b.entities.reverse();
    canonicalizeImportedDoc(b);
    const sig = (d: MapDoc) => d.entities.map((e) => `${e.classname}:${JSON.stringify(e.fields)}`);
    expect(sig(a)).toEqual(sig(b));
  });

  it("strips volatile _q3map2_* keys everywhere, keeps the rest", () => {
    const doc = docWith([ent("e1", "x", { _q3map2_cmdline: "-bsp", keep: "yes" })]);
    doc.worldspawn = { classname: "worldspawn", _q3map2_version: "2.5.17n", sky: "yavin" } as Record<string, string>;
    const notes = canonicalizeImportedDoc(doc);
    expect(doc.entities[0].fields).toEqual({ classname: "x", keep: "yes" });
    expect(doc.worldspawn).toEqual({ classname: "worldspawn", sky: "yavin" });
    expect(notes.some((n) => n.includes("stripped 2 volatile keys"))).toBe(true);
    expect(notes.some((n) => n.includes("sorted 1 entit"))).toBe(false);
  });

  it("never rewrites numbers or tokens (order + volatile only)", () => {
    const doc = docWith([ent("e1", "x", {}, true)]);
    doc.worldBrushes = [createBoxBrush([0.125, -64.5, 0], [128.25, 64, 32], "textures/embee/gray")];
    const snap = (d: MapDoc) => {
      const pts: number[] = [];
      const tex: string[] = [];
      const grab = (b: { planes: { p1: number[]; p2: number[]; p3: number[]; texture: string }[] }) =>
        b.planes.forEach((p) => { pts.push(...p.p1, ...p.p2, ...p.p3); tex.push(p.texture); });
      d.worldBrushes.forEach(grab);
      d.entities.forEach((e) => (e.brushes ?? []).forEach(grab));
      return { nums: [...pts].sort((a, b) => a - b), tex: [...tex].sort() };
    };
    const before = snap(doc);
    canonicalizeImportedDoc(doc);
    expect(snap(doc)).toEqual(before);
  });

  it("sorts brushes deterministically and tolerates empties", () => {
    const doc = docWith([]);
    expect(canonicalizeImportedDoc(doc)).toEqual([]);
    const mk = (flip: boolean) => {
      const d = docWith([ent("e1", "x")]);
      const bs = [
        createBoxBrush([100, 0, 0], [132, 32, 32], "b"),
        createBoxBrush([0, 0, 0], [32, 32, 32], "a"),
      ];
      d.entities[0].brushes = flip ? bs.reverse() : bs;
      return d;
    };
    const a = mk(false);
    const notesA = canonicalizeImportedDoc(a);
    const b = mk(true);
    const notesB = canonicalizeImportedDoc(b);
    // Exactly one input order is already canonical; the other must move.
    expect(notesA.some((n) => n.includes("brush")) !== notesB.some((n) => n.includes("brush"))).toBe(true);
    // Both converge to the same brush order (compare by content, not identity).
    const sig = (d: MapDoc) => (d.entities[0].brushes ?? []).map((br) => JSON.stringify(br.planes));
    expect(sig(a)).toEqual(sig(b));
    // Second run on either is quiet.
    expect(canonicalizeImportedDoc(a)).toEqual([]);
  });

  it("normalize → canonicalize → canonicalize is a fixed point on the stored doc", () => {
    // Pipeline order: normalization consumes the origin cubes and shifts
    // geometry back FIRST, so canonical sort keys (and the origin string
    // in entity bodies) reflect restored geometry; a second canonical
    // pass on the stored doc must then be a silent no-op.
    const doc = originDoc(false);
    const originNotes = normalizeDecodedOrigins(doc);
    expect(originNotes.length).toBeGreaterThan(0);
    expect(doc.entities.every((e) => e.fields.origin !== undefined)).toBe(true);
    expect(doc.entities.flatMap((e) => e.brushes ?? []).every(
      (b) => !b.planes.every((p) => p.texture === "system/origin"),
    )).toBe(true);
    canonicalizeImportedDoc(doc);
    const before = JSON.stringify(doc);
    expect(canonicalizeImportedDoc(doc)).toEqual([]);
    expect(JSON.stringify(doc)).toBe(before);
    // Normalization itself is also idempotent on the stored doc.
    expect(normalizeDecodedOrigins(doc)).toEqual([]);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("normalize → canonicalize converges for shuffled input entities/brushes", () => {
    const a = originDoc(false);
    normalizeDecodedOrigins(a);
    canonicalizeImportedDoc(a);
    const b = originDoc(true); // entities reversed, cube/displaced brush order flipped
    normalizeDecodedOrigins(b);
    canonicalizeImportedDoc(b);
    expect(originSig(a)).toEqual(originSig(b));
    expect(a.entities.map((e) => e.classname)).toEqual(["func_breakable", "func_static"]);
    expect(b.entities.map((e) => e.classname)).toEqual(["func_breakable", "func_static"]);
    // Second canonicalize is quiet on both converged docs.
    expect(canonicalizeImportedDoc(a)).toEqual([]);
    expect(canonicalizeImportedDoc(b)).toEqual([]);
  });
});
