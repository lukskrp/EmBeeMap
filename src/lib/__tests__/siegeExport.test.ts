import { describe, expect, it } from "vitest";
import { exportSiege } from "../siegeExport";
import { buildSampleSiege } from "../sample";

describe("exportSiege", () => {
  it("exports the sample with no errors under the byte cap", () => {
    const res = exportSiege(buildSampleSiege("samplemap"));
    expect(res.errors).toEqual([]);
    expect(res.text.length).toBeLessThan(16384);
    expect(res.text).toContain("maps/samplemap.siege");
    expect(res.text).toContain("Objective1");
  });

  it("rejects Timed on both sides and mismatched block keys", () => {
    const both = buildSampleSiege("m");
    both.blocks[both.teams.team2].Timed = 200;
    expect(exportSiege(both).errors.join()).toMatch(/Timed/);
    const bad = buildSampleSiege("m");
    bad.blocks = { nope: bad.blocks[bad.teams.team1] } as never;
    expect(exportSiege(bad).errors.join()).toMatch(/teams\.team1\/team2/);
  });

  it("warns when RequiredObjectives can never be met", () => {
    const s = buildSampleSiege("m");
    s.blocks[s.teams.team1].RequiredObjectives = 5;
    expect(exportSiege(s).warnings.join()).toMatch(/RequiredObjectives/);
  });
});
