import { describe, expect, it } from "vitest";
import { useProject } from "../../store";
import { brickDef } from "../bricks";
import { createBoxBrush } from "../paint";
import { brushBBox } from "../gizmo";
import { parseProjectFile, serializeProject } from "../projectFile";

describe("brush tint + bricks (store)", () => {
  it("placeBrick drops a centered solid slab and selects it", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.clearSelection();
    const before = st.mapDoc.worldBrushes.length;
    const idxs = st.placeBrick(brickDef("floor"), [0, 0, 0], "textures/yavin/floor01");
    const idx = idxs[0];
    const after = useProject.getState();
    expect(idxs).toHaveLength(1);
    expect(idx).toBe(before);
    expect(after.mapDoc.worldBrushes).toHaveLength(before + 1);
    expect(brushBBox(after.mapDoc.worldBrushes[idx])).toEqual({ min: [-256, -256, 0], max: [256, 256, 16] });
    expect(after.selectedWorld).toEqual([idx]);
    expect(after.brushTint[idx] ?? null).toBeNull(); // default green, no override stored
    // cleanup
    useProject.getState().deleteWorldBrush(idx);
    st.clearHistory();
    st.clearSelection();
  });

  it("drops composite bricks as one multi-selected set", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.clearSelection();
    const before = st.mapDoc.worldBrushes.length;
    const idxs = st.placeBrick(brickDef("doorway"), [0, 0, 0], "textures/yavin/wall01");
    expect(idxs).toHaveLength(3);
    expect(useProject.getState().selectedWorld).toEqual(idxs);
    // cleanup all three (desc order — indices shift)
    for (const i of [...idxs].sort((a, b) => b - a)) useProject.getState().deleteWorldBrush(i);
    expect(useProject.getState().mapDoc.worldBrushes).toHaveLength(before);
    st.clearHistory();
    st.clearSelection();
  });

  it("shows toasts outside the undo journal", () => {
    const st = useProject.getState();
    st.dismissToast();
    st.clearHistory();
    expect(useProject.getState().toast).toBeNull();
    const depth = useProject.getState().undoDepth;
    st.showToast("hello");
    expect(useProject.getState().toast?.text).toBe("hello");
    expect(useProject.getState().undoDepth).toBe(depth); // view state only
    st.dismissToast();
    expect(useProject.getState().toast).toBeNull();
  });

  it("tints apply, ignore garbage, and reset to default", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.addWorldBrush(createBoxBrush([0, 0, 0], [64, 64, 16], "test/tint"));
    const idx = useProject.getState().mapDoc.worldBrushes.length - 1;
    st.setBrushTint(idx, "#C9B99A");
    expect(useProject.getState().brushTint[idx]).toBe("#C9B99A");
    st.setBrushTint(idx, "garbage!!");
    expect(useProject.getState().brushTint[idx]).toBe("#C9B99A");
    st.setBrushTint(idx, "#6aa86a"); // default stored as null
    expect(useProject.getState().brushTint[idx] ?? null).toBeNull();
    useProject.getState().deleteWorldBrush(idx);
    st.clearHistory();
  });

  it("duplicate copies the tint, delete splices it", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.addWorldBrush(createBoxBrush([9000, 0, 0], [9064, 64, 16], "test/dup"));
    const idx = useProject.getState().mapDoc.worldBrushes.length - 1;
    st.setBrushTint(idx, "#C9B99A");
    const ni = st.duplicateWorldBrush(idx);
    expect(useProject.getState().brushTint[ni]).toBe("#C9B99A");
    // delete the original: the copy's tint slides down with it
    useProject.getState().deleteWorldBrush(idx);
    const s2 = useProject.getState();
    expect(s2.brushTint[s2.mapDoc.worldBrushes.length - 1]).toBe("#C9B99A");
    // cleanup both (copy is now last)
    useProject.getState().deleteWorldBrush(s2.mapDoc.worldBrushes.length - 1);
    st.clearHistory();
    st.clearSelection();
  });

  it("tint survives a project round-trip, never touches the .map", () => {
    const st = useProject.getState();
    const text = serializeProject({
      mapDoc: st.mapDoc, siege: st.siege, teamConfigs: st.teamConfigs,
      icarusScripts: st.icarusScripts, presets: st.presets,
      editor: { layers: st.layers, groups: st.groups, brushTint: ["#C9B99A"] }
    });
    expect(text).toContain("brushTint");
    const back = parseProjectFile(text);
    expect(back.editor?.brushTint?.[0]).toBe("#C9B99A");
  });
});
