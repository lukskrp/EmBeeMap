import { describe, expect, it } from "vitest";
import { boxBrush } from "../../src/lib/sample";
import type { MapDoc } from "../../src/types/entities";
import { checkSections } from "../src/ops/section-check";

function wing(sign = 1) {
  const run = {
    id: "wing", sign, origin: [sign * 768, 416, 256] as [number, number, number],
    sections: [
      { start: 0, end: 64, requiredWidth: 160, kind: "portal" },
      { start: 64, end: 512, requiredWidth: 256, kind: "hall" },
    ],
  };
  function box(a: number, b: number, left: number, right: number, bottom: number, top: number, texture = "metal") {
    const x = sign * (768 + a), X = sign * (768 + b);
    return boxBrush([Math.min(x, X), 416 + left, 256 + bottom], [Math.max(x, X), 416 + right, 256 + top], texture);
  }
  const doc: MapDoc = {
    mapName: "wing", worldspawn: {}, waypoints: { nodes: [] }, entities: [],
    worldBrushes: [
      box(0, 512, -144, 144, -16, 0), box(0, 512, -144, 144, 160, 176),
      box(0, 64, -144, -80, 0, 160), box(0, 64, 80, 144, 0, 160),
      box(64, 512, -144, -128, 0, 160), box(64, 512, 128, 144, 0, 160),
    ],
  };
  return { doc, run, box };
}

describe("checkSections", () => {
  it.each([-1, 1])("allows touching openings and ignores non-solids and doors (sign %i)", sign => {
    const { doc, run, box } = wing(sign);
    doc.worldBrushes.push(box(64, 512, -120, 120, 0, 32, "textures/embeemap_gameplay/water"),
      box(128, 160, 16, 80, 128, 160), box(512, 528, -144, 144, 0, 160));
    for (const classname of ["func_door", "trigger_multiple", "trigger_hurt"]) {
      doc.entities.push({ classname, id: classname, fields: {}, origin: [0, 0, 0], brushes: [box(8, 24, -80, 80, 0, 160)] });
    }
    const { errors, measurements } = checkSections(doc, [run]);
    expect(errors).toEqual([]);
    expect(measurements.map(m => [m.kind, m.minWidth, m.minHeadroom])).toEqual([
      ["portal", 160, 160], ["hall", 256, 160],
    ]);
  });

  it("finds thin off-centre static trim and an independent low beam between stations", () => {
    const { doc, run, box } = wing(-1);
    doc.entities.push({ classname: "func_static", id: "trim", fields: {}, origin: [0, 0, 0],
      brushes: [box(173, 174, -128, -110, 127, 150)] });
    doc.worldBrushes.push(box(331, 333, -16, 16, 144, 160));
    const { errors, measurements } = checkSections(doc, [run]);
    expect(measurements[1]).toMatchObject({
      minWidth: 220, widthLimit: { object: "func_static trim[0]", station: 173.5 },
      minHeadroom: 144, headroomLimit: { object: "world[6]", station: 332 },
    });
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain("width 220 < 256");
    expect(errors[1]).toContain("headroom 144 < 160");
  });

  it("reports both sections when a floor obstruction straddles the boundary", () => {
    const { doc, run, box } = wing();
    doc.worldBrushes.push(box(63, 65, -1, 1, -8, 1));
    const { measurements, errors } = checkSections(doc, [run]);
    expect(measurements.map(m => [m.minWidth, m.minHeadroom, m.widthLimit?.station])).toEqual([
      [0, 0, 63.5], [0, 0, 64.5],
    ]);
    expect(errors).toHaveLength(4);
  });
});
