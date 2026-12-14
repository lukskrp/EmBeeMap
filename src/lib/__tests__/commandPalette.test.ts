// Phase 4: fuzzy matcher, registry/palette sync, and command execution.
import { describe, expect, it } from "vitest";
import { useProject } from "../../store";
import {
  actionCommands, actionlessIds, entityMatches, fuzzyScore, modelMatches,
  placeMatches, searchPalette, textureMatches,
} from "../commandPalette";

describe("fuzzyScore", () => {
  it("matches prefixes, word boundaries, and initials; rejects gaps", () => {
    expect(fuzzyScore("", "anything")).toBe(0);
    expect(fuzzyScore("mov", "Move tool")).toBeGreaterThan(0);
    expect(fuzzyScore("mt", "Move tool")).toBeGreaterThan(0); // initials
    expect(fuzzyScore("xyz", "Move tool")).toBe(-1);
    expect(fuzzyScore("MOVE", "move tool")).toBeGreaterThan(0); // case-insensitive
    // prefix beats mid-word
    expect(fuzzyScore("box", "Box paint tool")).toBeGreaterThan(fuzzyScore("box", "Sandbox helper"));
  });
});

describe("palette registry", () => {
  it("covers every actionable shortcut (no drift)", () => {
    expect(actionlessIds()).toEqual([]);
    expect(actionCommands().some((c) => c.id === "view:xray")).toBe(true);
    expect(actionCommands().some((c) => c.id === "edit:moveBy")).toBe(true);
    expect(searchPalette("plan").some((c) => c.id === "view:planInset")).toBe(true);
    expect(searchPalette("sketch").some((c) => c.id === "view:sketch")).toBe(true);
    expect(searchPalette("music").some((c) => c.id === "music:toggle")).toBe(true);
    expect(searchPalette("music").some((c) => c.id === "music:next")).toBe(true);
    expect(searchPalette("bsp").some((c) => c.id === "bsp:import")).toBe(true);
    expect(searchPalette("decompile").some((c) => c.id === "bsp:import")).toBe(true);
    expect(searchPalette("bookmark").some((c) => c.id === "bookmark:save")).toBe(true);
    expect(searchPalette("bookmark").some((c) => c.id === "bookmark:gotoNext")).toBe(true);
    expect(searchPalette("reference").some((c) => c.id === "go:reference")).toBe(true);
    expect(searchPalette("move selection").some((c) => c.id === "edit:moveBy")).toBe(true);
    const ids = actionCommands().map((c) => c.id);
    expect(ids).toContain("tool:move");
    expect(ids).toContain("place:repeatLast");
    expect(ids).toContain("selection:mirrorX");
    expect(ids).not.toContain("escape");
    expect(ids).not.toContain("palette:open");
  });

  it("searches actions, navigation, place entries, and textures", () => {
    const all = searchPalette("");
    expect(all.length).toBeGreaterThan(20);
    expect(all.some((c) => c.id === "tool:move")).toBe(true);
    expect(all.some((c) => c.id === "go:issues")).toBe(true);
    const lanterns = searchPalette("lantern");
    expect(lanterns.some((c) => c.id.startsWith("place:") && /lantern/i.test(c.label))).toBe(true);
    const tex = textureMatches("rock");
    expect(tex.length).toBeGreaterThan(0);
    expect(tex.every((c) => c.group === "Texture")).toBe(true);
    const models = modelMatches("kenney");
    expect(Array.isArray(models)).toBe(true);
    expect(searchPalette("zzz-no-such-thing").filter((c) => c.group === "Place")).toEqual([]);
  });

  it("place commands arm the toolbox", () => {
    const st = () => useProject.getState();
    st().cancelPlacement();
    const brick = placeMatches("floor").find((c) => c.id === "place:brick:floor");
    expect(brick).toBeDefined();
    brick!.run();
    expect(st().placeArmed).toBe("brick:floor");
    expect(st().tool).toBe("place");
    st().cancelPlacement();
  });

  it("entity matches select and fly the camera", () => {
    const st = () => useProject.getState();
    const id = st().placeEntity("light", [100, 200, 64]);
    const hits = entityMatches("light");
    const mine = hits.find((c) => c.id === `goto:entity:${id}`);
    expect(mine).toBeDefined();
    mine!.run();
    expect(useProject.getState().selectedIds).toContain(id);
    expect(useProject.getState().cameraJump).not.toBeNull();
    st().deleteEntity(id);
    st().clearSelection();
  });
});
