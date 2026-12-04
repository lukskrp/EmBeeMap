import { describe, expect, it } from "vitest";
import { GLASS_DEFS, buildGlassBrush, buildGlassEntity, glassDef, isGlassTexture } from "../glass";

describe("glass & breakables", () => {
  it("ships breakable and unbreakable variants", () => {
    expect(GLASS_DEFS.length).toBeGreaterThanOrEqual(4);
    const winBreak = glassDef("window-breakable");
    expect(winBreak.breakable).toBe(true);
    expect(winBreak.health).toBe(10);
    expect(winBreak.classname).toBe("func_glass");
    expect(glassDef("window-pane").breakable).toBe(false);
    expect(glassDef("crate-breakable").classname).toBe("func_breakable");
  });

  it("detects glass textures for translucency", () => {
    expect(isGlassTexture("textures/common/glass")).toBe(true);
    expect(isGlassTexture("textures/kenney/orange_window")).toBe(true);
    expect(isGlassTexture("textures/yavin/wall01")).toBe(false);
  });

  it("builds axis-aligned brush entities on grid", () => {
    const def = glassDef("window-pane");
    const b = buildGlassBrush([0, 0, 0], def, def.texture);
    expect(b.planes).toHaveLength(6);
    expect(b.planes.every((p) => p.texture === def.texture)).toBe(true);
    const e = buildGlassEntity([0, 0, 0], def, def.texture);
    expect(e.classname).toBe("func_static");
    expect(e.brushes).toHaveLength(1);
    const br = buildGlassEntity([8, 8, 0], glassDef("crate-breakable"), glassDef("crate-breakable").texture);
    expect(br.fields["health"]).toBe("10");
    expect(br.classname).toBe("func_breakable");
  });
});
