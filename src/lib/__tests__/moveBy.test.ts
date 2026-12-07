// Phase 6: the move-by dialog path (store-level: selection translate + undo).
import { describe, expect, it } from "vitest";
import { useProject } from "../../store";
import { brickDef } from "../bricks";

const S = () => useProject.getState();

describe("moveSelected (dialog path)", () => {
  it("translates the selection and undoes in one step", () => {
    S().clearHistory();
    S().selectMultiple([]);
    const id = S().placeEntity("light", [100, 200, 64]);
    S().selectMultiple([id]);
    S().moveSelected([8, -16, 32]);
    const moved = S().mapDoc.entities.find((e) => e.id === id)!;
    expect(moved.origin).toEqual([108, 184, 96]);
    expect(moved.fields["origin"]).toBe("108 184 96");
    S().undo();
    expect(S().mapDoc.entities.find((e) => e.id === id)?.origin).toEqual([100, 200, 64]);
    S().deleteEntity(id);
    S().clearHistory();
  });

  it("moves world brushes alongside entities", () => {
    S().clearHistory();
    S().selectMultiple([]);
    const ids = S().placeBrick(brickDef("floor"), [0, 0, 0], "textures/embeemap_starter/rock");
    expect(ids.length).toBeGreaterThan(0);
    S().toggleWorldBrush(ids[0], false);
    const before = S().mapDoc.worldBrushes[ids[0]].planes[0].p1[0];
    S().moveSelected([16, 0, 0]);
    expect(S().mapDoc.worldBrushes[ids[0]].planes[0].p1[0]).toBe(before + 16);
    S().undo();
    expect(S().mapDoc.worldBrushes[ids[0]].planes[0].p1[0]).toBe(before);
    S().deleteWorldBrush(ids[0]);
    S().clearHistory();
  });
});
