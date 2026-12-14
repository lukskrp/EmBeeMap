// Ice slab placement + Breakable toggle (store).
import { describe, expect, it } from "vitest";
import { useProject } from "../../store";
import { ICE_TEXTURE, iceDef } from "../ice";
import { brushBBox } from "../gizmo";

describe("ice placement (store)", () => {
  it("drops a solid slab with an ice top by default", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.clearSelection();
    st.setIceBreakable(false);
    const before = st.mapDoc.worldBrushes.length;
    const res = st.placeIce(iceDef("ice-floor"), [0, 0, 0], "textures/embeemap_starter/rock");
    expect(Array.isArray(res)).toBe(true);
    const idxs = res as number[];
    expect(idxs).toHaveLength(1);
    const after = useProject.getState();
    const b = after.mapDoc.worldBrushes[idxs[0]!];
    expect(brushBBox(b)).toEqual({ min: [-128, -128, 0], max: [128, 128, 16] });
    // boxBrush plane 5 is +z (top): ice; sides carry the armed texture.
    expect(b.planes[5]!.texture).toBe(ICE_TEXTURE);
    expect(b.planes.slice(0, 5).every((p) => p.texture === "textures/embeemap_starter/rock")).toBe(true);
    expect(after.selectedWorld).toEqual(idxs);
    // cleanup
    useProject.getState().deleteWorldBrush(idxs[0]!);
    expect(useProject.getState().mapDoc.worldBrushes).toHaveLength(before);
    st.clearHistory();
    st.clearSelection();
  });

  it("Breakable toggle + health persist and land a func_breakable", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.clearSelection();
    st.setIceBreakable(true);
    st.setIceHealth(25);
    expect(useProject.getState().iceBreakable).toBe(true);
    expect(useProject.getState().iceHealth).toBe(25);
    st.setIceHealth(-5);
    expect(useProject.getState().iceHealth).toBe(1); // clamped, never unbreakable
    st.setIceHealth(25);
    const res = st.placeIce(iceDef("ice-floor"), [4096, 0, 0], "textures/embeemap_starter/rock");
    expect(typeof res).toBe("string");
    const after = useProject.getState();
    const e = after.mapDoc.entities.find((x) => x.id === res);
    expect(e?.classname).toBe("func_breakable");
    expect(e?.fields["health"]).toBe("25");
    expect(e?.brushes?.[0]?.planes[5]?.texture).toBe(ICE_TEXTURE);
    expect(after.selectedIds).toContain(res);
    // cleanup
    useProject.getState().deleteEntity(res as string);
    expect(useProject.getState().mapDoc.entities.find((x) => x.id === res)).toBeUndefined();
    st.setIceBreakable(false);
    st.setIceHealth(10);
    st.clearHistory();
    st.clearSelection();
  });
});
