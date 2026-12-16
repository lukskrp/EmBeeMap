// Canonical import order: deterministic (classname, body) entity sort +
// brush sort + _q3map2_* stripping. Pure reorder: no numbers rewritten,
// no tokens touched.
import { describe, expect, it } from "vitest";
import { createEmptyMap } from "../newmap";
import { createBoxBrush } from "../paint";
import { canonicalizeImportedDoc } from "../mapCanonical";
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
});
