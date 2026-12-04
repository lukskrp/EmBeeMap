import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD_TINT, TINT_PRESETS, hexToInt, normalizeHex } from "../viewTint";
import { serializeMap } from "../mapParser";
import { buildSampleMap } from "../sample";

describe("view tint", () => {
  it("defaults to sage green with khaki + grey in presets", () => {
    expect(DEFAULT_WORLD_TINT).toBe("#6AA86A");
    expect(TINT_PRESETS).toContain("#C9B99A");
    expect(TINT_PRESETS).toContain("#8A8F98");
    expect(TINT_PRESETS.length).toBeGreaterThanOrEqual(12);
  });

  it("normalizes hex strictly", () => {
    expect(normalizeHex("#6aa86a")).toBe("#6AA86A");
    expect(normalizeHex("abc")).toBe("#AABBCC");
    expect(normalizeHex("#C9B99A")).toBe("#C9B99A");
    expect(normalizeHex("not a color")).toBeNull();
    expect(normalizeHex("#12345")).toBeNull();
  });

  it("converts to three.js ints", () => {
    expect(hexToInt("#6AA86A")).toBe(0x6aa86a);
    expect(hexToInt("#C9B99A")).toBe(0xc9b99a);
  });

  it("never leaks into exported .map bytes", () => {
    // tint lives outside mapDoc by construction — the export only sees mapDoc.
    const doc = buildSampleMap("tintproof");
    const a = serializeMap(doc);
    const b = serializeMap(structuredClone(doc));
    expect(a).toBe(b);
    expect(a).not.toContain("6AA86A");
    expect(a).not.toContain("brushTint");
  });
});
