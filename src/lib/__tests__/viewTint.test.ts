import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD_TINT, NEUTRAL_TEXTURED_BASE, SELECTION_BLUE, SKETCH_BACKGROUND, SKETCH_INK, SKETCH_PAPER, TINT_PRESETS, hexToInt, normalizeHex, overlayFallbackColor, worldBaseColor, worldEdgeColor } from "../viewTint";
import { ICE_BLUE } from "../ice";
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

  it("option A: textured mode defaults to clay-brown, tint only when toggled", () => {
    // Flat mode always shows the tint.
    expect(worldBaseColor({ showTextures: false, tintInTextured: false, tint: null })).toBe(hexToInt(DEFAULT_WORLD_TINT));
    expect(worldBaseColor({ showTextures: false, tintInTextured: true, tint: "#C9B99A" })).toBe(hexToInt("#C9B99A"));
    // Textured + toggle OFF (default): clay-brown fallback, custom tints hidden too.
    expect(worldBaseColor({ showTextures: true, tintInTextured: false, tint: null })).toBe(hexToInt(NEUTRAL_TEXTURED_BASE));
    expect(worldBaseColor({ showTextures: true, tintInTextured: false, tint: "#C9B99A" })).toBe(hexToInt(NEUTRAL_TEXTURED_BASE));
    // Textured + toggle ON: legacy tinted look.
    expect(worldBaseColor({ showTextures: true, tintInTextured: true, tint: null })).toBe(hexToInt(DEFAULT_WORLD_TINT));
    expect(worldBaseColor({ showTextures: true, tintInTextured: true, tint: "#C9B99A" })).toBe(hexToInt("#C9B99A"));
  });

  it("edges: blue when selected, tint only when toggled, else black", () => {
    expect(worldEdgeColor({ showTextures: true, tintInTextured: false, tint: null, selected: true })).toBe(SELECTION_BLUE);
    expect(worldEdgeColor({ showTextures: false, tintInTextured: true, tint: null, selected: false })).toBe(0x000000);
    expect(worldEdgeColor({ showTextures: true, tintInTextured: false, tint: null, selected: false })).toBe(0x000000);
    expect(worldEdgeColor({ showTextures: true, tintInTextured: false, tint: "#C9B99A", selected: false })).toBe(0x000000);
    expect(worldEdgeColor({ showTextures: true, tintInTextured: true, tint: null, selected: false })).toBe(hexToInt(DEFAULT_WORLD_TINT));
  });

  it("B1 sketch: paper fills + ink edges regardless of tint or textures", () => {
    // Base ignores tint, textured toggle, and texture mode.
    expect(worldBaseColor({ showTextures: true, tintInTextured: false, tint: null, sketch: true })).toBe(hexToInt(SKETCH_PAPER));
    expect(worldBaseColor({ showTextures: true, tintInTextured: false, tint: "#C9B99A", sketch: true })).toBe(hexToInt(SKETCH_PAPER));
    expect(worldBaseColor({ showTextures: false, tintInTextured: true, tint: "#C9B99A", sketch: true })).toBe(hexToInt(SKETCH_PAPER));
    // Edges go ink (selected stays blue); backdrop is paper.
    expect(worldEdgeColor({ showTextures: true, tintInTextured: false, tint: "#C9B99A", selected: false, sketch: true })).toBe(SKETCH_INK);
    expect(worldEdgeColor({ showTextures: true, tintInTextured: true, tint: "#C9B99A", selected: false, sketch: true })).toBe(SKETCH_INK);
    expect(worldEdgeColor({ showTextures: true, tintInTextured: false, tint: null, selected: true, sketch: true })).toBe(SELECTION_BLUE);
    expect(SKETCH_BACKGROUND).toBe("#EFEAE0");
  });

  it("overlays fall back to the brush base, never white (glass excepted)", () => {
    const clay = hexToInt(NEUTRAL_TEXTURED_BASE);
    expect(overlayFallbackColor({ selected: false, tint: clay, glassy: false })).toBe(clay);
    expect(overlayFallbackColor({ selected: true, tint: clay, glassy: false })).toBe(SELECTION_BLUE);
    expect(overlayFallbackColor({ selected: false, tint: clay, glassy: true })).toBe(0xffffff);
    // Ice: pale-blue surface visual unselected, selection blue when selected.
    expect(overlayFallbackColor({ selected: false, tint: clay, glassy: false, icy: true })).toBe(ICE_BLUE);
    expect(overlayFallbackColor({ selected: true, tint: clay, glassy: false, icy: true })).toBe(SELECTION_BLUE);
    // Glass still wins over ice (a face can't be both, but the order is fixed).
    expect(overlayFallbackColor({ selected: false, tint: clay, glassy: true, icy: true })).toBe(0xffffff);
  });
});
