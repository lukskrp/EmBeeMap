import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { boxBrush, buildSampleMap } from "../../src/lib/sample";
import type { Brush } from "../../src/types/entities";
import { verifyCompile } from "../src/ops/compile-verify";
import { gameplay, gameplayShaders } from "../src/ops/gameplay";
import { packProjectOp } from "../src/ops/pack";
import { teamConfigSeedOp } from "../src/ops/world";
import { loadProjectFile } from "../src/project";
import { buildAssetIndex } from "../src/ops/uv-resolver";

const door = { kind: "door", id: "gate", at: [64, 128, 16], width: 160, height: 128, mode: "automatic-double" };
const volume = { id: "pool", at: [64, 128, 16], width: 160, length: 192, height: 128 };
function bounds(b: Brush) {
  const points = b.planes.flatMap(p => [p.p1, p.p2, p.p3]);
  return [Math.min, Math.max].map(f => [0, 1, 2].map(i => f(...points.map(p => p[i]))));
}

describe("native gameplay kits", () => {
  it("teams opposing leaves with one repeatable approach field covering both sides", () => {
    const kit = gameplay(door);
    expect(gameplay(door)).toEqual(kit);
    const [left, right, field] = kit.entities;
    expect(bounds(left.brushes![0])).toEqual([[56, 48, 16], [72, 128, 144]]);
    expect(bounds(right.brushes![0])).toEqual([[56, 128, 16], [72, 208, 144]]);
    expect([left.fields.angle, right.fields.angle]).toEqual(["270", "90"]);
    for (const e of [left, right]) {
      expect(e.classname).toBe("func_door");
      expect(e.fields).toMatchObject({ origin: "0 0 0", targetname: field.fields.target, team: left.fields.team, lip: "0" });
    }
    expect(field.classname).toBe("trigger_multiple");
    expect(bounds(field.brushes![0])).toEqual([[-32, 48, 16], [160, 208, 144]]);
    expect(Number(field.fields.wait)).toBeGreaterThan(80 / Number(left.fields.speed));
    for (const mode of ["automatic", "button"]) {
      const [single, trigger] = gameplay({ ...door, mode, speed: 128 }).entities;
      expect(bounds(single.brushes![0])).toEqual([[56, 48, 16], [72, 208, 144]]);
      expect(Number(trigger.fields.spawnflags) & 4).toBe(mode === "button" ? 4 : 0);
      expect(Number(trigger.fields.wait)).toBeGreaterThan(160 / 128);
    }
  });

  it("authors plat at upper stop with linked USE fields reachable from each rim", () => {
    const [lift, ...controls] = gameplay({ ...volume, kind: "elevator" }).entities;
    expect(lift.classname).toBe("func_plat");
    expect(bounds(lift.brushes![0])).toEqual([[-32, 48, 128], [160, 208, 144]]);
    expect(144 - Number(lift.fields.height)).toBe(16);
    expect(controls.map(c => bounds(c.brushes![0])[0][2])).toEqual([16, 144]);
    for (const c of controls) {
      expect(c.fields.target).toBe(lift.fields.targetname);
      expect(Number(c.fields.spawnflags) & 4).toBe(4);
    }
  });

  it("seals the shaft below the opening and places damage near its floor", () => {
    const { brushes, entities } = gameplay({ ...volume, kind: "shaft" });
    expect(brushes.map(bounds)).toEqual([
      [[-48, 32, -128], [176, 224, -112]],
      [[-48, 32, -112], [-32, 224, 16]],
      [[160, 32, -112], [176, 224, 16]],
      [[-32, 32, -112], [160, 48, 16]],
      [[-32, 208, -112], [160, 224, 16]],
    ]);
    expect(entities[0]).toMatchObject({ classname: "trigger_hurt", fields: { dmg: "99999", spawnflags: "8" } });
    expect(bounds(entities[0].brushes![0])).toEqual([[-32, 48, -112], [160, 208, -48]]);
    const death = gameplay({ ...volume, kind: "death" });
    expect(bounds(death.entities[0].brushes![0])).toEqual([[-32, 48, 16], [160, 208, 144]]);
  });

  it("packages only referenced shader bytes once", () => {
    const doc = buildSampleMap("kits");
    doc.entities = [];
    expect(gameplayShaders(doc)).toEqual([]);
    const water = gameplay({ ...volume, kind: "water" });
    expect(bounds(water.brushes[0])).toEqual([[-32, 48, 16], [160, 208, 144]]);
    doc.worldBrushes.push(...water.brushes);
    doc.entities.push(...gameplay(door).entities, ...gameplay({ ...volume, kind: "death" }).entities);
    const extras = gameplayShaders(doc);
    expect(extras).toHaveLength(2);
    for (const { path, data } of extras) {
      expect(path).toMatch(/^shaders\/embeemap_(water|trigger)\.shader$/);
      expect(new TextDecoder().decode(data)).toContain(`surfaceparm ${path.split("_")[1].split(".")[0]}`);
    }
  });

  it("includes the generated shader files in pack-project", () => {
    const project = loadProjectFile(fileURLToPath(new URL("../testdata/minimal-valid.embeemap.json", import.meta.url)));
    teamConfigSeedOp(project, { team: "team1" });
    teamConfigSeedOp(project, { team: "team2" });
    project.file.mapDoc.worldBrushes.push(...gameplay({ ...volume, kind: "water" }).brushes);
    project.file.mapDoc.entities.push(...gameplay(door).entities);
    const dir = mkdtempSync(join(tmpdir(), "embee-gamepack-"));
    try {
      const pack = packProjectOp(project, { out: join(dir, "gameplay.pk3") });
      expect(pack.ok, JSON.stringify(pack.error)).toBe(true);
      expect(pack.data?.entries).toEqual(expect.arrayContaining(["shaders/embeemap_water.shader", "shaders/embeemap_trigger.shader"]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([null, {}, { ...door, mode: "bad" }, { ...door, wait: 0 }, { ...door, length: 1 },
    { ...door, id: "bad\nname" }, { ...door, at: [0, 1, Infinity] }, { ...door, width: -1 },
    { ...volume, kind: "shaft", length: "8" }, { ...volume, kind: "elevator", speed: null },
  ])("rejects malformed part %j", part => {
    expect(() => gameplay(part)).toThrowError(expect.objectContaining({ code: "USAGE" }));
  });

  it.skipIf(process.env.EMBEE_VERIFY_COMPILE !== "1")("checks actual JA volume brush contents and refuses a leak", () => {
    const doc = buildSampleMap("gameplay");
    doc.entities = doc.entities.filter(e => !e.brushes);
    // Replace the floor with a deck cut exactly to the shaft's clear opening.
    const metal = "textures/embeemap_starter/metal";
    doc.worldBrushes.splice(0, 1,
      boxBrush([-1024, -1024, -16], [-96, 1024, 0], metal),
      boxBrush([96, -1024, -16], [1024, 1024, 0], metal),
      boxBrush([-96, -1024, -16], [96, -680, 0], metal),
      boxBrush([-96, -520, -16], [96, 1024, 0], metal));
    for (const part of [door, { ...volume, kind: "elevator", at: [400, 0, 0] },
      { ...volume, kind: "shaft", at: [0, -600, -16] },
      { ...volume, kind: "water", at: [-400, 0, 0] }, { ...volume, kind: "death", at: [0, 600, 0] }]) {
      const kit = gameplay(part);
      doc.worldBrushes.push(...kit.brushes);
      doc.entities.push(...kit.entities);
    }
    const workdir = mkdtempSync(join(tmpdir(), "embee-gameplay-"));
    try {
      const args = { doc, workdir, index: buildAssetIndex() };
      const result = verifyCompile(args);
      expect(result.ok, JSON.stringify({ workdir, errors: result.errors, stages: result.stages })).toBe(true);
      expect(result.compare?.brushContents.map(c => c.compiled)).toEqual([5, 1]);
      expect(result.compare!.brushContents[1].flags[0] & 0x8001).toBe(0);
      doc.worldBrushes.splice(9, 1); // remove the shaft cap
      expect(verifyCompile({ ...args, workdir: join(workdir, "leak") }).errors.join(" ")).toMatch(/leak/i);
    } finally {
      rmSync(workdir, { recursive: true, force: true });
    }
  }, 120000);
});
