// B4 room diagram export: layout mapping + SVG content.
import { describe, expect, it } from "vitest";
import { detectRooms } from "../rooms";
import { diagramCss, diagramLayout, roomDiagramSvg } from "../roomsExport";
import { ROOM_COLORS } from "../rooms";
import { boxBrush } from "../sample";
import { createEmptyMap } from "../newmap";
import type { MapDoc } from "../../types/entities";

type V3 = [number, number, number];
const T = "textures/x";
const docOf = (boxes: Array<[V3, V3]>): MapDoc => ({
  ...createEmptyMap("t", "empty"),
  worldBrushes: boxes.map(([mn, mx]) => boxBrush(mn, mx, T)),
});

const sealedBox = (): MapDoc => docOf([
  [[-272, -272, -16], [272, 272, 0]],
  [[-272, -272, 0], [-256, 272, 256]],
  [[256, -272, 0], [272, 272, 256]],
  [[-256, -272, 0], [256, -256, 256]],
  [[-256, 256, 0], [256, 272, 256]],
]);

const doorwayBox = (): MapDoc => docOf([
  [[-272, -272, -16], [272, 272, 0]],
  [[-272, -272, 0], [-256, 272, 256]],
  [[256, -272, 0], [272, 272, 256]],
  [[-256, -272, 0], [256, -256, 256]],
  [[-256, 256, 0], [-64, 272, 256]],
  [[64, 256, 0], [256, 272, 256]],
]);

describe("room diagram export", () => {
  it("lays the map out north-up inside the viewBox", () => {
    const scan = detectRooms(sealedBox());
    const L = diagramLayout({ ...createEmptyMap("t", "empty"), mapName: "mymap" }, scan, 1600);
    expect(L.width).toBe(1600);
    expect(L.height).toBeGreaterThan(0);
    expect(L.rooms).toHaveLength(1);
    const r = L.rooms[0];
    // Room footprint maps inside the canvas, north edge above south edge.
    const x0 = (r.bbox.minX - L.bounds.minX) * L.scale;
    const x1 = (r.bbox.maxX - L.bounds.minX) * L.scale;
    const yTop = (L.bounds.maxY - r.bbox.maxY) * L.scale;
    const yBot = (L.bounds.maxY - r.bbox.minY) * L.scale;
    expect(x0).toBeGreaterThanOrEqual(0);
    expect(x1).toBeLessThanOrEqual(L.width);
    expect(yTop).toBeGreaterThanOrEqual(0);
    expect(yBot).toBeLessThanOrEqual(L.height);
    expect(yTop).toBeLessThan(yBot);
    // Y-flip: the room centroid sits centered-ish.
    const cy = (L.bounds.maxY - r.cy) * L.scale;
    expect(Math.abs(cy - L.height / 2)).toBeLessThan(L.height * 0.1);
  });

  it("renders white bg, black walls, pastel rooms, names, doors, scale", () => {
    const doc = { ...createEmptyMap("t", "empty"), mapName: "mymap" };
    const svg = roomDiagramSvg(doc, detectRooms(sealedBox()));
    expect(svg).toContain("<svg");
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('fill="#000000"');
    expect(svg).toContain(diagramCss(ROOM_COLORS[0]));
    expect(svg).toContain("Room 1");
    expect(svg).toContain("512u (~13.0m)");
    expect(svg).not.toContain("<polygon"); // no doors in a sealed box

    const withDoor = roomDiagramSvg(doc, detectRooms(doorwayBox()));
    expect(withDoor).toContain("<polygon");
    expect(withDoor).toContain("<title>door</title>");
    expect(withDoor).toContain("1 rooms, 1 doors");
  });

  it("escapes the map name for XML", () => {
    const doc = { ...createEmptyMap("t", "empty"), mapName: 'a&b<test>"q"' };
    const svg = roomDiagramSvg(doc, detectRooms(sealedBox()));
    expect(svg).toContain("a&amp;b&lt;test&gt;");
    expect(svg).not.toContain("a&b<test>");
  });
});
