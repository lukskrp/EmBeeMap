import { describe, expect, it } from "vitest";
import { brushContactBox, dockToFace, dominantAxis, snapShift, unionContact, type ContactBox } from "../contact";
import { createBoxBrush } from "../paint";

const box = (min: [number, number, number], max: [number, number, number]): ContactBox => ({ min, max });
const brushBox = (min: [number, number, number], max: [number, number, number]) => createBoxBrush(min, max, "x");

describe("snap to contact", () => {
  it("closes small gaps to exact contact, per axis independently", () => {
    // 4u gap on +x, touching on z
    const s = snapShift(box([0, 0, 0], [64, 64, 16]), [box([68, -100, 0], [200, 100, 256])]);
    expect(s).toEqual([4, 0, 0]);
    // sliding up against a wide wall: x gap closes, y already overlapping
    const c = snapShift(box([0, 0, 0], [64, 64, 16]), [box([70, -100, 0], [200, 100, 256])]);
    expect(c).toEqual([6, 0, 0]);
  });

  it("leaves touching faces and far brushes alone", () => {
    // exactly touching: zero shift
    expect(snapShift(box([0, 0, 0], [64, 64, 16]), [box([64, 0, 0], [200, 100, 16])])).toEqual([0, 0, 0]);
    // far away: zero shift
    expect(snapShift(box([0, 0, 0], [64, 64, 16]), [box([500, 0, 0], [600, 100, 16])])).toEqual([0, 0, 0]);
    // gap bigger than the snap radius: untouched
    expect(snapShift(box([0, 0, 0], [64, 64, 16]), [box([73, 0, 0], [200, 100, 16])])).toEqual([0, 0, 0]);
    // not facing (no y overlap): untouched
    expect(snapShift(box([0, 0, 0], [64, 64, 16]), [box([68, 200, 0], [200, 300, 16])])).toEqual([0, 0, 0]);
  });

  it("pushes small penetrations out to contact", () => {
    // sunk 4 into the floor top: rises to sit exactly on it
    expect(snapShift(box([0, 0, -4], [64, 64, 12]), [box([-500, -500, -16], [500, 500, 0])])).toEqual([0, 0, 4]);
  });

  it("leaves deep penetrations for the overlap rule", () => {
    // sunk 32 deep: shift would exceed the radius, so no snap
    expect(snapShift(box([0, 0, -32], [64, 64, 16]), [box([-500, -500, -16], [500, 500, 0])])).toEqual([0, 0, 0]);
  });

  it("picks the nearest face when several are in range", () => {
    const s = snapShift(box([100, 0, 0], [164, 64, 16]), [box([0, 0, 0], [96, 64, 16]), box([170, 0, 0], [300, 64, 16])]);
    expect(s).toEqual([-4, 0, 0]); // 4 left vs 6 right
  });

  it("unions footprints for multi-part drops", () => {
    expect(unionContact([])).toBeNull();
    expect(unionContact([box([0, 0, 0], [10, 10, 10]), box([5, 5, 5], [20, 20, 20])])).toEqual({ min: [0, 0, 0], max: [20, 20, 20] });
  });

  it("docks side faces flush instead of centering", () => {
    // Brick built centered on the hit: min/max straddle the wall face at x=512.
    const centered = box([256, -8, 0], [768, 8, 256]);
    // +X face: seat min.x on the hit.
    expect(dockToFace(centered, [512, 0, 0], [1, 0, 0])).toEqual([256, 0, 0]);
    // -X face: seat max.x on the hit.
    expect(dockToFace(centered, [512, 0, 0], [-1, 0, 0])).toEqual([-256, 0, 0]);
    // +Y / -Y symmetric.
    const yCentered = box([0, -256, 0], [16, 256, 256]);
    expect(dockToFace(yCentered, [0, 512, 0], [0, 1, 0])).toEqual([0, 768, 0]);
    // +Z floor: already seated (base on hit).
    expect(dockToFace(box([0, 0, 0], [64, 64, 16]), [0, 0, 0], [0, 0, 1])).toEqual([0, 0, 0]);
    // -Z ceiling: hang the top under the hit.
    expect(dockToFace(box([0, 0, 0], [64, 64, 16]), [0, 0, 256], [0, 0, -1])).toEqual([0, 0, 240]);
    expect(dominantAxis([1, 0, 0])).toBe(0);
    expect(dominantAxis([0, -2, 0.5])).toBe(1);
    expect(dominantAxis([0, 0, 1])).toBe(2);
    expect(dominantAxis([0, 0, 0])).toBeNull();
  });

  it("reads brush bounds for the store path", () => {
    const bb = brushContactBox(brushBox([0, 0, -16], [512, 512, 0]));
    expect(bb).toEqual({ min: [0, 0, -16], max: [512, 512, 0] });
    expect(brushContactBox({ planes: [] })).toBeNull();
  });
});
