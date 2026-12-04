import { describe, expect, it } from "vitest";
import { decodeTga } from "../tga";

// 2x2, type 2 (uncompressed), 32-bit, bottom-up. Bottom row: red, green. Top row: blue, white(half alpha).
function sampleTga(): Uint8Array {
  const head = [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 32, 0];
  const px = (b: number, g: number, r: number, a: number) => [b, g, r, a];
  const body = [...px(0, 0, 255, 255), ...px(0, 255, 0, 255), ...px(255, 0, 0, 255), ...px(255, 255, 255, 128)];
  return new Uint8Array([...head, ...body]);
}

describe("decodeTga", () => {
  it("decodes BGRA bottom-up to RGBA top-down", () => {
    const img = decodeTga(sampleTga());
    expect([img.width, img.height]).toEqual([2, 2]);
    const at = (x: number, y: number) => [...img.rgba.slice((y * 2 + x) * 4, (y * 2 + x) * 4 + 4)];
    expect(at(0, 0)).toEqual([0, 0, 255, 255]); // blue (was top row)
    expect(at(1, 0)).toEqual([255, 255, 255, 128]);
    expect(at(0, 1)).toEqual([255, 0, 0, 255]); // red (was bottom row)
    expect(at(1, 1)).toEqual([0, 255, 0, 255]);
  });

  it("rejects colormapped and tiny inputs", () => {
    const bad = sampleTga(); bad[1] = 1;
    expect(() => decodeTga(bad)).toThrow(/colormap/);
    expect(() => decodeTga(new Uint8Array(10))).toThrow(/too small/);
  });
});
