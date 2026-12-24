import { describe, expect, it } from "vitest";
import type { AuthoredGameFile } from "../../types/gameData";
import { buildPack } from "../pack";
import { buildSampleMap, buildSampleSiege } from "../sample";
import { createDefaultTeamConfig } from "../mbtc";
import { encodeFaText } from "../fa/encoding";

function authored(path: string, text: string,
  encoding: AuthoredGameFile["encoding"] = "utf-8", bom = false): AuthoredGameFile {
  return { path, format: path.slice(path.lastIndexOf(".") + 1), encoding, bom, text, origin: "authored" };
}

function baseTeamConfigs() {
  const siege = buildSampleSiege("samplemap");
  const t1 = siege.blocks[siege.teams.team1].UseTeam;
  const t2 = siege.blocks[siege.teams.team2].UseTeam;
  return {
    siege, t1, t2,
    configs: { [t1]: createDefaultTeamConfig(t1, "R"), [t2]: createDefaultTeamConfig(t2, "I") },
  };
}

const baseOpts = {
  includeMapSource: false,
  bsp: { fileName: "samplemap.bsp", data: new Uint8Array([9, 9]) },
  extras: [] as { path: string; data: Uint8Array }[],
  arenaLongName: "Sample",
  arenaType: "MB",
};

describe("pack authored game files", () => {
  it("uses authored .mbtc overrides and includes .mbch bytes exactly once", () => {
    const { siege, t1, t2, configs } = baseTeamConfigs();
    const team1Path = `ext_data/mb2/teamconfig/${t1}.mbtc`;
    const team2Path = `ext_data/mb2/teamconfig/${t2}.mbtc`;
    const classA = "ext_data/mb2/character/CustomA.mbch";
    const classB = "ext_data/mb2/character/CustomB.mbch";
    const team1Text = 'name "Authored Rebels"\r\nClasses\r\n{\r\n\tclass1 CustomA\r\n}\r\n';
    const team2Text = 'name "Authored Imperials"\nClasses\n{\n\tclass1 CustomB\n}\n';
    const classAText = 'ClassInfo\n{\n\tname "CustomA"\n}\n';
    const classBText = 'ClassInfo\r\n{\r\n\tname "CustomB"\r\n}\r\n';
    const gameFiles = {
      [team1Path]: authored(team1Path, team1Text),
      [team2Path]: authored(team2Path, team2Text, "utf-8", true),
      [classA]: authored(classA, classAText),
      [classB]: authored(classB, classBText),
    };
    const build = buildPack(buildSampleMap("samplemap"), siege, configs, { ...baseOpts, gameFiles });
    expect(build.errors).toEqual([]);
    expect(build.manifest.filter(m => m.path === team1Path)).toHaveLength(1);
    expect(build.manifest.filter(m => m.path === team2Path)).toHaveLength(1);
    expect(build.entries[team1Path]).toEqual(encodeFaText(team1Text, "utf-8", false));
    expect(build.entries[team2Path]).toEqual(encodeFaText(team2Text, "utf-8", true));
    expect(build.entries[classA]).toEqual(encodeFaText(classAText, "utf-8", false));
    expect(build.entries[classB]).toEqual(encodeFaText(classBText, "utf-8", false));
    const manifest1 = build.manifest.find(m => m.path === team1Path)!;
    expect(manifest1.note).toContain("authored .mbtc override");
    expect(build.manifest.find(m => m.path === classA)?.note).toBe("authored game file");
    expect(build.warnings.some(w => w.includes(`UseTeam "${t1}"`))).toBe(true);
    expect(build.warnings.some(w => w.includes(`UseTeam "${t2}"`))).toBe(true);
  });

  it("allows authored team configs to replace generated configs even when no TeamConfig exists", () => {
    const { siege, t1, t2 } = baseTeamConfigs();
    const team1Path = `ext_data/mb2/teamconfig/${t1}.mbtc`;
    const team2Path = `ext_data/mb2/teamconfig/${t2}.mbtc`;
    const classA = "ext_data/mb2/character/CustomA.mbch";
    const classB = "ext_data/mb2/character/CustomB.mbch";
    const gameFiles = {
      [team1Path]: authored(team1Path, 'name "A"\nClasses\n{\n\tclass1 CustomA\n}\n'),
      [team2Path]: authored(team2Path, 'name "B"\nClasses\n{\n\tclass1 CustomB\n}\n'),
      [classA]: authored(classA, 'ClassInfo\n{\n\tname "CustomA"\n}\n'),
      [classB]: authored(classB, 'ClassInfo\n{\n\tname "CustomB"\n}\n'),
    };
    const build = buildPack(buildSampleMap("samplemap"), siege, {}, { ...baseOpts, gameFiles });
    expect(build.errors).toEqual([]);
    expect(build.entries[team1Path]).toEqual(encodeFaText(gameFiles[team1Path].text, "utf-8", false));
  });

  it("rejects authored/generated collisions and case-duplicated authored paths", () => {
    const { siege, configs } = baseTeamConfigs();
    const collision = authored("maps/samplemap.siege", "NOT A SIEGE");
    const build = buildPack(buildSampleMap("samplemap"), siege, configs, {
      ...baseOpts, gameFiles: { [collision.path]: collision },
    });
    expect(build.errors.join(" ")).toMatch(/collides with generated pack path/);
    expect(new TextDecoder().decode(build.entries["maps/samplemap.siege"])).toContain("Teams");

    const upper = authored("ext_data/mb2/character/X.mbch", 'ClassInfo\n{\n\tname "X"\n}\n');
    const lower = authored("EXT_DATA/MB2/CHARACTER/X.MBCH", 'ClassInfo\n{\n\tname "X"\n}\n');
    const dup = buildPack(buildSampleMap("samplemap"), siege, configs, {
      ...baseOpts,
      gameFiles: { [upper.path]: upper, [lower.path]: lower },
    });
    expect(dup.errors.join(" ")).toMatch(/duplicate path differing only by case/);
  });

  it("reports missing class references: warning by default, error when the game-install list is supplied", () => {
    const { siege, t1, t2 } = baseTeamConfigs();
    const team1Path = `ext_data/mb2/teamconfig/${t1}.mbtc`;
    const team2Path = `ext_data/mb2/teamconfig/${t2}.mbtc`;
    const classB = "ext_data/mb2/character/CustomB.mbch";
    const gameFiles = {
      [team1Path]: authored(team1Path, 'name "A"\nClasses\n{\n\tclass1 MissingClass\n}\n'),
      [team2Path]: authored(team2Path, 'name "B"\nClasses\n{\n\tclass1 CustomB\n}\n'),
      [classB]: authored(classB, 'ClassInfo\n{\n\tname "CustomB"\n}\n'),
    };
    const defaultBuild = buildPack(buildSampleMap("samplemap"), siege, {}, { ...baseOpts, gameFiles });
    expect(defaultBuild.errors).toEqual([]);
    expect(defaultBuild.warnings.join(" ")).toMatch(/MissingClass.*missing from the pack and the game install/);

    const strict = buildPack(buildSampleMap("samplemap"), siege, {}, {
      ...baseOpts, gameFiles, gameInstallClasses: [],
    });
    expect(strict.errors.join(" ")).toMatch(/MissingClass.*missing from the pack and the game install/);

    const provided = buildPack(buildSampleMap("samplemap"), siege, {}, {
      ...baseOpts, gameFiles, gameInstallClasses: ["MissingClass"],
    });
    expect(provided.errors).toEqual([]);
  });
});
