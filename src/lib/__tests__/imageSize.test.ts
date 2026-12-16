import { describe, expect, it } from "vitest";
import { sniffImageSize } from "../imageSize";

function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  b.set([0, 0, 0, 13], 8);
  b.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  new DataView(b.buffer).setUint32(16, w, false);
  new DataView(b.buffer).setUint32(20, h, false);
  return b;
}

function jpeg(w: number, h: number): Uint8Array {
  // SOI, padding FF + RST0 (standalone), then SOF0. Padded past the
  // sniffer's 18-byte minimum (real JPEGs are far longer).
  const b = new Uint8Array(32);
  let i = 0;
  b[i++] = 0xff; b[i++] = 0xd8;
  b[i++] = 0xff; b[i++] = 0xff; b[i++] = 0xd0; // pad + RST0
  const sof = i;
  b[i++] = 0xff; b[i++] = 0xc0;
  b[i++] = 0; b[i++] = 17; // length (ignored by sniffer beyond walk)
  b[i++] = 8; // precision
  b[i++] = (h >> 8) & 0xff; b[i++] = h & 0xff;
  b[i++] = (w >> 8) & 0xff; b[i++] = w & 0xff;
  void sof;
  return b;
}

function tga(w: number, h: number, type = 2): Uint8Array {
  const b = new Uint8Array(18);
  b[2] = type;
  b[12] = w & 0xff; b[13] = (w >> 8) & 0xff;
  b[14] = h & 0xff; b[15] = (h >> 8) & 0xff;
  b[16] = 24;
  return b;
}

describe("sniffImageSize", () => {
  it("reads PNG IHDR", () => {
    expect(sniffImageSize(png(128, 64))).toEqual({ w: 128, h: 64 });
  });
  it("reads JPEG SOF0 past padding/RST markers", () => {
    expect(sniffImageSize(jpeg(320, 200))).toEqual({ w: 320, h: 200 });
  });
  it("reads TGA header (LE16)", () => {
    expect(sniffImageSize(tga(48, 16))).toEqual({ w: 48, h: 16 });
  });
  it("rejects garbage, truncated and zero-dimension inputs", () => {
    expect(sniffImageSize(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(sniffImageSize(png(128, 64).subarray(0, 20))).toBeNull();
    expect(sniffImageSize(tga(0, 16))).toBeNull();
    expect(sniffImageSize(tga(48, 16, 7))).toBeNull();
    expect(sniffImageSize(new Uint8Array(32))).toBeNull();
  });
});
