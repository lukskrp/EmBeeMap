// D4 waypoint ops: add/list/link/delete/validate through ops, tools, and recipes.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { validateNow } from "../src/ops/common";
import {
  waypointAddOp,
  waypointDeleteOp,
  waypointLinkOp,
  waypointListOp,
  waypointValidateOp,
} from "../src/ops/waypoints";
import { runRecipeSteps } from "../src/ops/recipe";
import { callTool } from "../src/tools";
import { CodedError } from "../src/envelope";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("waypoint ops", () => {
  it("adds nodes with auto-linking, lists orphans, and validates clean", () => {
    const p = fixture();
    const a = waypointAddOp(p, { at: [64, 64, 24] });
    expect(a).toMatchObject({ kind: "waypoint-add", id: "wp_1", at: [64, 64, 24] });
    // second node within 400u auto-links both ways
    const b = waypointAddOp(p, { at: [164, 64, 24] });
    expect(b).toMatchObject({ kind: "waypoint-add", id: "wp_2" });
    expect((b["linkedTo"] as string[])).toEqual(["wp_1"]);
    const list = waypointListOp(p) as { count: number; nodes: Array<{ id: string; orphan: boolean }> };
    expect(list.count).toBe(2);
    expect(list.nodes.every((n) => n.orphan === false)).toBe(true);
    expect((waypointValidateOp(p) as { count: number }).count).toBe(0);
    // far node on the floor but >400u from both: orphan (E21) yet supported, so exactly one issue
    waypointAddOp(p, { at: [500, 500, 24] });
    const v = waypointValidateOp(p) as { count: number; issues: Array<{ code: string }> };
    expect(v.count).toBe(1);
    expect(v.issues[0].code).toBe("E21");
  });

  it("toggles links, deletes with prune, and rejects bad ids", () => {
    const p = fixture();
    waypointAddOp(p, { at: [0, 0, 64] });
    waypointAddOp(p, { at: [5000, 0, 64] }); // too far: no auto-link
    const linked = waypointLinkOp(p, { a: "wp_1", b: "wp_2", forceJump: true });
    expect(linked).toMatchObject({ kind: "waypoint-link", linked: true });
    const unlinked = waypointLinkOp(p, { a: "wp_1", b: "wp_2" });
    expect(unlinked).toMatchObject({ kind: "waypoint-link", linked: false });
    expect(() => waypointLinkOp(p, { a: "wp_1", b: "nope" })).toThrow(CodedError);
    expect(() => waypointDeleteOp(p, { id: "nope" })).toThrow(CodedError);
    const del = waypointDeleteOp(p, { id: "wp_2" });
    expect(del).toMatchObject({ kind: "waypoint-delete", remaining: 1 });
    const list = waypointListOp(p) as { count: number };
    expect(list.count).toBe(1);
  });

  it("rejects bad flags/weight at the op boundary", () => {
    const p = fixture();
    expect(() => waypointAddOp(p, { at: [0, 0, 0], flags: -1 })).toThrow(CodedError);
    expect(() => waypointAddOp(p, { at: [0, 0, 0], flags: 1.5 })).toThrow(CodedError);
    expect(() => waypointAddOp(p, { at: [0, 0, 0], weight: -2 })).toThrow(CodedError);
    expect(() => waypointAddOp(p, { at: [0, 0, 0], weight: Number.NaN })).toThrow(CodedError);
  });

  it("dispatches through callTool with the validate-delta gate", () => {
    const p = fixture();
    // no write target: USAGE throw (same contract as every other write tool)
    expect(() => callTool("waypoint_add", { project: p.source, at: [64, 64, 24] })).toThrow(/specify out/);
    const listed = callTool("waypoint_list", { project: p.source });
    expect(listed.ok).toBe(true);
    expect((listed.data as { kind: string }).kind).toBe("waypoint-list");
    const validated = callTool("waypoint_validate", { project: p.source });
    expect(validated.ok).toBe(true);
    expect((validated.data as { kind: string }).kind).toBe("waypoint-validate");
    expect(callTool("waypoint_delete", { project: p.source, inPlace: true, id: "nope" }).ok).toBe(false);
  });

  it("runs waypoint steps inside recipes", () => {
    const p = fixture();
    const results = runRecipeSteps(p, [
      { op: "waypoint-add", args: { at: [0, 0, 64] } },
      { op: "waypoint-add", args: { at: [5000, 0, 64] } },
      { op: "waypoint-link", args: { a: "wp_1", b: "wp_2", forceJump: true } },
      { op: "waypoint-delete", args: { id: "wp_2" } },
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const list = waypointListOp(p) as { count: number };
    expect(list.count).toBe(1);
    expect(validateNow(p.file).errors).toEqual([]);
  });
});
