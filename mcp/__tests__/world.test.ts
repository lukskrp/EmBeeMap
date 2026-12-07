// World/setup ops: sky selection + generation, siege block definition,
// per-side stock roster seeding — all through the same pure project model.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { validateNow } from "../src/ops/common";
import {
  siegeBlockSetOp, skyGenerateOp, skyListOp, skySetOp,
  teamClassAddOp, teamClassRemoveOp, teamConfigSeedOp, teamConfigSetOp, worldspawnSetOp,
} from "../src/ops/world";
import { serializeProject, parseProjectFile } from "../../src/lib/projectFile";
import { STOCK_SIEGE_ROSTERS } from "../../src/lib/mbtc";
import { CodedError } from "../src/envelope";
import { packProjectOp } from "../src/ops/pack";
import { brushBoxOp } from "../src/ops/box";
import { overlapResolveOp } from "../src/ops/resolve";
import { skyboxPlaceOp } from "../src/ops/skybox";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("world/setup ops", () => {
  it("sets the worldspawn sky and round-trips in the project file", () => {
    const p = fixture();
    const s = skySetOp(p, { sky: "skies/bespin" });
    expect(s).toMatchObject({ kind: "sky-set", sky: "skies/bespin" });
    const reparsed = parseProjectFile(serializeProject(p.file));
    expect(reparsed.mapDoc.worldspawn.sky).toBe("skies/bespin");
    expect(validateNow(p.file).errors).toEqual([]);
  });

  it("generates a sky recipe from a description and selects it", () => {
    const p = fixture();
    p.file.mapDoc.worldspawn.sky = "";
    expect(validateNow(p.file).warnings.some((w) => w.code === "E17")).toBe(true);
    const s = skyGenerateOp(p, { description: "dark stormy night with stars", name: "storm_night" });
    expect(s).toMatchObject({ kind: "sky-generate", shader: "skies/storm_night", stars: true });
    expect(p.file.generatedSkies?.[0].description).toBe("dark stormy night with stars");
    expect(p.file.mapDoc.worldspawn.sky).toBe("skies/storm_night");
    expect(validateNow(p.file).warnings.some((w) => w.code === "E17")).toBe(false);
    expect(skyListOp(p).generated).toHaveLength(1);
  });

  it("defines both sides' siege blocks (attacker timed, defender defend objective)", () => {
    const p = fixture();
    siegeBlockSetOp(p, { team: "team1", RequiredObjectives: 1, Timed: 300, attackers: 1, MBModeOverride: "2" });
    siegeBlockSetOp(p, { team: "team2", RequiredObjectives: 1, Timed: null, attackers: 0 });
    expect(p.file.siege.blocks["Alpha"]).toMatchObject({ RequiredObjectives: 1, Timed: 300, attackers: 1 });
    expect(p.file.siege.blocks["Beta"].Timed).toBeNull();
    expect(p.file.siege.MBModeOverride).toBe("2");
  });

  it("seeds verified stock rosters and edits the class list per side", () => {
    const p = fixture();
    const s1 = teamConfigSeedOp(p, { team: "team1" });
    const s2 = teamConfigSeedOp(p, { team: "team2" });
    expect(s1.classes).toEqual([...STOCK_SIEGE_ROSTERS[1]]);
    expect(s2.classes).toEqual([...STOCK_SIEGE_ROSTERS[2]]);
    teamConfigSetOp(p, { team: "team1", name: "Side One", timePeriod: 0, euAllowed: 0 });
    expect(p.file.teamConfigs["Alpha_Team"]).toMatchObject({ name: "Side One", timePeriod: 0 });
    teamClassAddOp(p, { team: "team1", className: "Siege_Extra", subclasses: ["Siege_Variant"] });
    expect(p.file.teamConfigs["Alpha_Team"].classes.at(-1)).toEqual({ className: "Siege_Extra", subclasses: ["Siege_Variant"] });
    teamClassRemoveOp(p, { team: "team1", className: "Siege_Extra" });
    expect(p.file.teamConfigs["Alpha_Team"].classes).toHaveLength(6);
    expect(() => teamConfigSetOp(p, { team: "team2", classes: [] })).toThrow(CodedError);
  });

  it("packs a GameData-ready pk3 with bundled textures", () => {
    const p = fixture();
    teamConfigSeedOp(p, { team: "team1" });
    teamConfigSeedOp(p, { team: "team2" });
    const dir = mkdtempSync(join(tmpdir(), "embee-pack-"));
    const out = join(dir, "fixture.pk3");
    try {
      const env = packProjectOp(p, { out });
      expect(env.ok).toBe(true);
      expect(env.data?.["bytes"]).toBeGreaterThan(1000);
      const names = env.data?.["entries"] as string[];
      expect(names).toContain("maps/fixture_minimal.siege");
      expect(names).toContain("scripts/fixture_minimal.arena");
      expect(names).toContain("ext_data/mb2/teamconfig/Alpha_Team.mbtc");
      expect(names).toContain("textures/kenney/orange_floor.jpg");
      expect(names).toContain("textures/embeemap_starter/metal.jpg");
      expect(names.some((n) => n.endsWith(".png"))).toBe(false);
      expect(readFileSync(out).length).toBeGreaterThan(1000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("warns that session-imported models need an editor pack", () => {
    const p = fixture();
    teamConfigSeedOp(p, { team: "team1" });
    teamConfigSeedOp(p, { team: "team2" });
    p.file.mapDoc.entities.push({
      id: "m1", classname: "misc_model", origin: [0, 0, 64],
      fields: { classname: "misc_model", origin: "0 0 64", model: "models/props/crate.md3" },
    });
    const dir = mkdtempSync(join(tmpdir(), "embee-pack-"));
    const out = join(dir, "fixture-models.pk3");
    try {
      const env = packProjectOp(p, { out });
      expect(env.ok).toBe(true);
      expect((env.data?.["warnings"] as string[]).some((w) => w.includes("session"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("places a 5-brush skybox shell with inner sky faces and caulk elsewhere", () => {
    const p = fixture();
    const before = p.file.mapDoc.worldBrushes.length;
    const s = skyboxPlaceOp(p, { min: [-160, -160, 0], max: [160, 160, 0], lid: 512 });
    expect(s).toMatchObject({ kind: "skybox", count: 5 });
    expect(p.file.mapDoc.worldBrushes).toHaveLength(before + 5);
    expect(p.file.editor?.brushTint).toHaveLength(before + 5);
    for (const b of p.file.mapDoc.worldBrushes.slice(before)) {
      expect(b.planes).toHaveLength(6);
      const texs = new Set(b.planes.map((pl) => pl.texture));
      expect(texs.has("textures/skies/yavin")).toBe(true);
      for (const t of texs) expect(["textures/skies/yavin", "system/caulk"]).toContain(t);
    }
    // lid bottom face is sky
    const lid = p.file.mapDoc.worldBrushes[before + 4];
    const bottoms = lid.planes.filter((pl) => pl.texture === "textures/skies/yavin");
    expect(bottoms).toHaveLength(1);
    expect(validateNow(p.file).errors).toEqual([]);
  });

  it("places a free box and a trigger_hurt brush entity", () => {
    const p = fixture();
    const beforeBrushes = p.file.mapDoc.worldBrushes.length;
    const beforeEntities = p.file.mapDoc.entities.length;
    const s = brushBoxOp(p, {
      min: [-160, -160, -528], max: [160, 160, -512],
      texture: "system/caulk", faces: { pz: "textures/embeemap_starter/rock" },
    });
    expect(s).toMatchObject({ kind: "brush-box", count: 1 });
    expect(p.file.mapDoc.worldBrushes).toHaveLength(beforeBrushes + 1);
    const slab = p.file.mapDoc.worldBrushes[beforeBrushes];
    const tops = slab.planes.filter((pl) => pl.texture === "textures/embeemap_starter/rock");
    expect(tops).toHaveLength(1);
    const h = brushBoxOp(p, {
      min: [-160, -160, -448], max: [160, 160, -64],
      texture: "system/trigger", entity: "trigger_hurt",
      set: { dmg: "1000", spawnflags: "8" }, targetname: "pit_kill",
    });
    expect(h).toMatchObject({ kind: "brush-box-entity", classname: "trigger_hurt" });
    expect(p.file.mapDoc.entities).toHaveLength(beforeEntities + 1);
    const hurt = p.file.mapDoc.entities.find((e) => e.id === h["id"])!;
    expect(hurt.fields).toMatchObject({ targetname: "pit_kill", dmg: "1000", spawnflags: "8" });
    expect(hurt.brushes).toHaveLength(1);
    expect(validateNow(p.file).errors).toEqual([]);
  });

  it("sets worldspawn keys like ambient", () => {
    const p = fixture();
    const s = worldspawnSetOp(p, { key: "ambient", value: "50" });
    expect(s).toMatchObject({ kind: "worldspawn-set", key: "ambient", value: "50" });
    expect(parseProjectFile(serializeProject(p.file)).mapDoc.worldspawn["ambient"]).toBe("50");
    expect(validateNow(p.file).errors).toEqual([]);
  });

  it("resolves coplanar overlaps by trimming to a touch", () => {
    const p = fixture();
    const before = p.file.mapDoc.worldBrushes.length;
    brushBoxOp(p, { min: [600, 600, 0], max: [900, 900, 128], texture: "textures/kenney/orange_floor" });
    brushBoxOp(p, { min: [700, 700, 0], max: [1000, 1000, 128], texture: "textures/kenney/orange_floor", allowOverlap: true });
    expect(validateNow(p.file).warnings.some((w) => w.code === "W108")).toBe(true);
    const s = overlapResolveOp(p, {});
    expect(s.fixed).toBeGreaterThan(0);
    const after = validateNow(p.file);
    expect(after.errors).toEqual([]);
    expect(after.warnings.filter((w) => w.code === "W108")).toHaveLength((s.leftover as unknown[]).length);
    expect(p.file.mapDoc.worldBrushes).toHaveLength(before + 2);
  });

  it("deletes fully nested brushes and reports yawed leftovers", () => {
    const p = fixture();
    const before = p.file.mapDoc.worldBrushes.length;
    brushBoxOp(p, { min: [600, 600, 0], max: [1000, 1000, 128], texture: "textures/kenney/orange_floor" });
    brushBoxOp(p, { min: [650, 650, 0], max: [750, 750, 64], texture: "textures/kenney/orange_wall", allowOverlap: true });
    const r = overlapResolveOp(p, {}) as unknown as { fixed: number; leftover: unknown[] };
    expect(p.file.mapDoc.worldBrushes).toHaveLength(before + 1);
    expect(r.fixed).toBe(1);
    expect(r.leftover).toHaveLength(0);
    expect(validateNow(p.file).errors).toEqual([]);
  });
});
