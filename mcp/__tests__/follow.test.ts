// dressing-follow: stamp dressing relative to anchor entities.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { dressingFollowOp } from "../src/ops/follow";
import { placeBrickOp } from "../src/ops/place";
import { callTool } from "../src/tools";
import { mkdtempSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { CodedError } from "../src/envelope";
import type { EntityInstance } from "../../src/types/entities";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

function light(id: string, at: [number, number, number]): EntityInstance {
  return {
    id,
    classname: "light",
    origin: at,
    fields: { classname: "light", origin: at.join(" ") },
  } as EntityInstance;
}

describe("dressing-follow", () => {
  it("drops a lantern under each light, seated on the floor", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [2048, 2048, 0], allowOverlap: true });
    p.file.mapDoc.entities.push(light("l1", [2100, 2100, 150]));
    const d = dressingFollowOp(p, { brick: "lantern", anchor: "light" }) as unknown as {
      anchors: number; placed: number; skipped: unknown[];
      details: { anchor: string; at: number[] }[];
    };
    expect(d.anchors).toBe(1);
    expect(d.placed).toBe(1);
    expect(d.skipped).toHaveLength(0);
    // Lantern base sits on the slab top (z=16).
    expect(d.details[0].at[2]).toBe(16);
    const srcArr = p.file.editor?.brushSrc;
    expect(srcArr?.[srcArr.length - 1]).toMatchObject({ brick: "lantern" });
  });

  it("refuses when every anchor is over void", () => {
    const p = fixture();
    p.file.mapDoc.entities.push(light("l2", [5000, 5000, 150]));
    expect(() => dressingFollowOp(p, { brick: "lantern", anchor: "light" })).toThrow(CodedError);
  });

  it("dry-runs through the MCP layer without writing", () => {
    const dir = mkdtempSync(join(tmpdir(), "follow-dry-"));
    const proj = join(dir, "copy.embeemap.json");
    copyFileSync(join(here, "..", "testdata", "minimal-valid.embeemap.json"), proj);
    expect(callTool("brick_place", { project: proj, brick: "floor", at: [2048, 2048, 0], allowOverlaps: true, out: proj }) as unknown as { ok: boolean }).toMatchObject({ ok: true });
    expect(callTool("entity_place", { project: proj, classname: "light", at: [2048, 2048, 150], out: proj }) as unknown as { ok: boolean }).toMatchObject({ ok: true });
    const before = readFileSync(proj, "utf8");
    const env = callTool("dressing_follow", { project: proj, brick: "lantern", dryRun: true }) as unknown as {
      ok: boolean; data: { dryRun: boolean; placed: number };
    };
    expect(env.ok).toBe(true);
    expect(env.data.dryRun).toBe(true);
    expect(env.data.placed).toBe(1);
    expect(readFileSync(proj, "utf8")).toBe(before);
  });
});
