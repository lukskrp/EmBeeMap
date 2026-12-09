// B2 room detection: sealed boxes read as rooms, doorways don't leak,
// open halls read as corridors, bare floors read as nothing.
import { describe, expect, it } from "vitest";
import { detectRooms } from "../rooms";
import { boxBrush } from "../sample";
import { createEmptyMap } from "../newmap";
import type { MapDoc } from "../../types/entities";

const T = "textures/x";
type V3 = [number, number, number];
const docOf = (boxes: Array<[V3, V3]>): MapDoc => ({
  ...createEmptyMap("t", "empty"),
  worldBrushes: boxes.map(([mn, mx]) => boxBrush(mn, mx, T)),
});

// 512x512 interior (x,y in -256..256), 16-thick 256-high walls, slab floor.
const sealedBox = (): MapDoc => docOf([
  [[-272, -272, -16], [272, 272, 0]], // floor
  [[-272, -272, 0], [-256, 272, 256]], // W
  [[256, -272, 0], [272, 272, 256]], // E
  [[-256, -272, 0], [256, -256, 256]], // S
  [[-256, 256, 0], [256, 272, 256]], // N
]);

describe("room detection v1", () => {
  it("reads a sealed box as one fully-enclosed room", () => {
    const scan = detectRooms(sealedBox());
    expect(scan.rooms).toHaveLength(1);
    const r = scan.rooms[0];
    expect(r.kind).toBe("room");
    expect(r.name).toBe("Room 1");
    expect(r.enclosure).toBe(1);
    expect(r.areaU2).toBe(512 * 512);
    expect(r.areaM2).toBeCloseTo(512 * 512 / (39.37 * 39.37), 5);
    expect(r.floorZ).toBe(0);
    expect(r.brushIndices).toHaveLength(4); // the four walls, not the floor
    expect(r.quads.length).toBeGreaterThan(100);
    expect(scan.doors).toHaveLength(0); // fully sealed — no gaps
    expect(scan.walls).toHaveLength(4);
    expect(scan.notes.join(" ")).toContain("slice z=");
  });

  it("keeps a doorway room enclosed (gap seals, enclosure stays high)", () => {
    // Same box, but the north wall is two jambs leaving a 128-wide gap.
    const doc = docOf([
      [[-272, -272, -16], [272, 272, 0]],
      [[-272, -272, 0], [-256, 272, 256]],
      [[256, -272, 0], [272, 272, 256]],
      [[-256, -272, 0], [256, -256, 256]],
      [[-256, 256, 0], [-64, 272, 256]], // N-west jamb
      [[64, 256, 0], [256, 272, 256]], // N-east jamb (gap x -64..64)
    ]);
    const scan = detectRooms(doc);
    expect(scan.rooms).toHaveLength(1);
    expect(scan.rooms[0].kind).toBe("room");
    expect(scan.rooms[0].enclosure).toBeGreaterThan(0.75);
    expect(scan.rooms[0].enclosure).toBeLessThan(1);
    // The 128-wide gap is detected as one door, sitting in the north wall.
    expect(scan.doors).toHaveLength(1);
    expect(scan.doors[0].id).toBe("door-1");
    expect(scan.doors[0].cx).toBeCloseTo(0, 0);
    expect(scan.doors[0].cy).toBeGreaterThan(200);
    expect(scan.doors[0].w).toBeLessThanOrEqual(128 + 32);
  });

  it("reads an open-ended hall as a corridor, not a room", () => {
    // Two long walls, no end caps: 1024 x 128 walkway, open both ends.
    const doc = docOf([
      [[-512, -80, -16], [512, 80, 0]], // floor
      [[-512, -80, 0], [512, -64, 256]], // long walls (y bands)
      [[-512, 64, 0], [512, 80, 256]],
    ]);
    const scan = detectRooms(doc);
    expect(scan.rooms).toHaveLength(1);
    expect(scan.rooms[0].kind).toBe("corridor");
    expect(scan.rooms[0].name).toBe("Corridor 1");
  });

  it("reads a bare floor as nothing", () => {
    const doc = docOf([[[0, 0, -16], [512, 512, 0]]]);
    const scan = detectRooms(doc);
    expect(scan.rooms).toHaveLength(0);
    expect(scan.notes.join(" ")).toContain("no wall-height geometry");
  });

  it("splits two rooms sharing a walled divider, deterministically", () => {    // 528x496 shell split mid-way by a 16-thick divider with a 128 gap.
    // Halves are 528x248 (aspect ~2.1): rooms, not corridors.
    const doc = docOf([
      [[-280, -272, -16], [280, 272, 0]], // floor
      [[-280, -272, 0], [-264, 272, 256]], // W
      [[264, -272, 0], [280, 272, 256]], // E
      [[-264, -272, 0], [264, -256, 256]], // S
      [[-264, 256, 0], [264, 272, 256]], // N
      [[-264, -8, 0], [-64, 8, 256]], // divider west jamb
      [[64, -8, 0], [264, 8, 256]], // divider east jamb (gap x -64..64)
    ]);
    const a = detectRooms(doc);
    const b = detectRooms(doc);
    expect(a.rooms).toHaveLength(2);
    expect(a.rooms.every((r) => r.kind === "room")).toBe(true);
    expect(a.rooms.map((r) => r.id)).toEqual(["room-1", "room-2"]);
    // Sorted bottom-to-top by first cell: the south half comes first.
    expect(a.rooms[0].cy).toBeLessThan(a.rooms[1].cy);
    // One divider gap = one shared door at the middle.
    expect(a.doors).toHaveLength(1);
    expect(Math.abs(a.doors[0].cx)).toBeLessThanOrEqual(64);
    expect(JSON.stringify(a.rooms)).toBe(JSON.stringify(b.rooms));
  });
});
