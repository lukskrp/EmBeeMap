// pack-readiness: dry pack assembly + static texture classification.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { readinessOp } from "../src/ops/readiness";
import { placeBrickOp } from "../src/ops/place";
import { skyGenerateOp } from "../src/ops/world";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("pack-readiness", () => {
  it("classifies the fixture: bundled texture, stock sky, broken siege teams", () => {
    const p = fixture();
    const d = readinessOp(p, {}) as unknown as {
      mapName: string;
      sky: { value: string | null; status: string };
      textures: { total: number; byClass: Record<string, number>; unknown: string[] };
      entries: { generated: string[]; bundledFiles: string[] };
      findings: { severity: string; code: string }[];
      packErrors: string[];
      packWarnings: string[];
    };
    expect(d.sky).toMatchObject({ value: "skies/yavin", status: "set" });
    expect(d.textures.total).toBe(6);
    expect(d.textures.byClass["bundled"]).toBe(6);
    expect(d.textures.unknown).toEqual([]);
    expect(d.packErrors.some((e) => e.includes("UseTeam"))).toBe(true);
    expect(d.packWarnings.some((w) => w.includes(".bsp"))).toBe(true);
    expect(d.entries.generated).toContain("maps/fixture_minimal.siege");
  });

  it("flags custom textures as shipping with nothing", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "crate", at: [2048, 2048, 0], texture: "textures/custom/wall01", allowOverlap: true });
    const d = readinessOp(p, {}) as unknown as {
      textures: { byClass: Record<string, number>; unknown: string[] };
      findings: { severity: string; code: string; message: string }[];
    };
    expect(d.textures.byClass["unknown"]).toBe(6);
    expect(d.textures.unknown).toEqual(["textures/custom/wall01"]);
    expect(d.findings.some((f) => f.code === "TEXTURE" && f.severity === "warn" && f.message.includes("textures/custom/wall01"))).toBe(true);
  });

  it("recognizes project-generated skies as shippable", () => {
    const p = fixture();
    skyGenerateOp(p, { description: "quiet test sky", name: "testsky" });
    const d = readinessOp(p, {}) as unknown as {
      sky: { value: string | null; status: string };
      entries: { generated: string[] };
    };
    expect(d.sky.status).toBe("generated");
    expect(d.entries.generated.some((e) => e.includes("testsky"))).toBe(true);
  });

  it("censuses placed models and flags pack:off imports", () => {
    const p = fixture();
    p.file.mapDoc.entities.push({
      id: "m1", classname: "misc_model", origin: [0, 0, 64],
      fields: { classname: "misc_model", origin: "0 0 64", model: "models/props/crate.md3" },
    });
    p.file.modelPack = { "models/props/crate.md3": false };
    const d = readinessOp(p, {}) as unknown as {
      models: { total: number; distinct: string[]; packOff: string[] };
      findings: { severity: string; code: string }[];
    };
    expect(d.models.total).toBe(1);
    expect(d.models.distinct).toEqual(["models/props/crate.md3"]);
    expect(d.models.packOff).toEqual(["models/props/crate.md3"]);
    expect(d.findings.some((f) => f.code === "MODEL" && f.severity === "info")).toBe(true);
    expect(d.findings.some((f) => f.code === "MODEL" && f.severity === "warn")).toBe(true);
  });
});
