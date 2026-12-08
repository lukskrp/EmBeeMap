// World / setup edits: skybox selection + AI sky generation, siege-block setup,
// and per-side Full Authentic class rosters (.mbtc). Pure project-file ops —
// never touches the UI store. All writes go through the shared delta gate.
import { assetIndex } from "../../../src/lib/assetIndex";
import { availableSkies, skyFromDescription } from "../../../src/lib/sky";
import { SKY_FACES } from "../../../src/lib/sky";
import { applyStockRoster, createDefaultTeamConfig } from "../../../src/lib/mbtc";
import { safeSkyName, skyShaderName, type GeneratedSky } from "../../../src/types/sky";
import type { SiegeBlock } from "../../../src/types/siege";
import type { TeamConfig } from "../../../src/types/teamconfig";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";

export interface WorldspawnSetArgs { key: string; value?: string; remove?: boolean }

export function worldspawnSetOp(proj: LoadedProject, a: WorldspawnSetArgs): Record<string, unknown> {
  const key = a.key.trim();
  if (!key) throw new CodedError("USAGE", "key is required (e.g. ambient, sky, message)");
  if (key === "classname") throw new CodedError("USAGE", "classname is fixed");
  if (a.remove) delete proj.file.mapDoc.worldspawn[key];
  else if (a.value === undefined) throw new CodedError("USAGE", "value is required (or --delete)");
  else proj.file.mapDoc.worldspawn[key] = a.value;
  return { kind: "worldspawn-set", key, value: a.remove ? null : (a.value as string) };
}

export interface TeamTarget { team: "team1" | "team2" }

function teamBlock(proj: LoadedProject, team: "team1" | "team2"): { blockName: string; block: SiegeBlock } {
  const name = team === "team1" ? proj.file.siege.teams.team1 : proj.file.siege.teams.team2;
  const block = proj.file.siege.blocks[name];
  if (!block) throw new CodedError("USAGE", `no siege block "${name}" for ${team}`);
  return { blockName: name, block };
}

function teamConfig(proj: LoadedProject, team: "team1" | "team2"): { fileName: string; cfg: TeamConfig } {
  const { block } = teamBlock(proj, team);
  const fileName = block.UseTeam;
  if (!fileName) throw new CodedError("USAGE", `${team}: set UseTeam (siege block) first`);
  let cfg = proj.file.teamConfigs[fileName];
  if (!cfg) {
    cfg = createDefaultTeamConfig(fileName, team === "team1" ? "Team 1" : "Team 2", team === "team1" ? 1 : 2);
    proj.file.teamConfigs[fileName] = cfg;
  }
  return { fileName, cfg };
}

export interface SkySetArgs { sky: string }

export function skySetOp(proj: LoadedProject, a: SkySetArgs): Record<string, unknown> {
  const sky = a.sky.trim();
  if (!sky) throw new CodedError("USAGE", "sky must be a shader name (e.g. skies/yavin)");
  proj.file.mapDoc.worldspawn.sky = sky;
  return { kind: "sky-set", sky };
}

export interface SkyGenerateArgs { description: string; name?: string }

export function skyGenerateOp(proj: LoadedProject, a: SkyGenerateArgs): Record<string, unknown> {
  const description = a.description.trim();
  if (!description) throw new CodedError("USAGE", "description is required (plain-language sky description)");
  if (a.name !== undefined && !safeSkyName(a.name)) {
    throw new CodedError("USAGE", `--name must match [a-z0-9_-]{1,48} (got "${a.name}")`);
  }
  const list = proj.file.generatedSkies ?? (proj.file.generatedSkies = []);
  const sky: GeneratedSky = skyFromDescription(description, a.name);
  const existing = list.findIndex((s) => s.name === sky.name);
  if (existing >= 0) list[existing] = sky;
  else list.push(sky);
  const shader = skyShaderName(sky);
  proj.file.mapDoc.worldspawn.sky = shader;
  return {
    kind: "sky-generate", shader, description: sky.description,
    palette: sky.palette, stars: sky.stars, clouds: sky.clouds,
    packedAs: [`scripts/${sky.name}.shader`, ...SKY_FACES.map((f) => `env/${sky.name}_${f.suffix}.tga`)],
  };
}

export function skyListOp(proj: LoadedProject | null): Record<string, unknown> {
  const generated = proj?.file.generatedSkies ?? [];
  return {
    kind: "sky-list",
    current: proj?.file.mapDoc.worldspawn.sky ?? null,
    skies: availableSkies(generated, assetIndex.shaders),
    generated: generated.map((s) => ({ name: s.name, shader: skyShaderName(s), description: s.description, palette: s.palette })),
  };
}

export interface SiegeBlockSetArgs {
  team: "team1" | "team2";
  RequiredObjectives?: number;
  Timed?: number | null;
  UseTeam?: string;
  MBModeOverride?: string;
  MBModesAllowed?: string;
  missionname?: string;
  briefing?: string;
  wonround?: string;
  lostround?: string;
  roundover_sound_wewon?: string;
  roundover_sound_welost?: string;
  roundover_target?: string;
  attackers?: 0 | 1 | null;
}

export function siegeBlockSetOp(proj: LoadedProject, a: SiegeBlockSetArgs): Record<string, unknown> {
  const { blockName, block } = teamBlock(proj, a.team);
  const patch: Partial<SiegeBlock> = {};
  if (a.RequiredObjectives !== undefined) {
    if (!Number.isInteger(a.RequiredObjectives) || a.RequiredObjectives < 1 || a.RequiredObjectives > 32) {
      throw new CodedError("USAGE", "RequiredObjectives must be an integer 1..32");
    }
    patch.RequiredObjectives = a.RequiredObjectives;
  }
  if (a.Timed !== undefined) patch.Timed = a.Timed;
  if (a.UseTeam !== undefined) {
    if (!/^[A-Za-z0-9_-]+$/.test(a.UseTeam)) throw new CodedError("USAGE", "UseTeam must match [A-Za-z0-9_-]+");
    patch.UseTeam = a.UseTeam;
  }
  if (a.MBModeOverride !== undefined) proj.file.siege.MBModeOverride = a.MBModeOverride;
  if (a.MBModesAllowed !== undefined) proj.file.siege.MBModesAllowed = a.MBModesAllowed;
  if (a.missionname !== undefined) proj.file.siege.missionname = a.missionname;
  if (a.briefing !== undefined) patch.briefing = a.briefing;
  if (a.wonround !== undefined) patch.wonround = a.wonround;
  if (a.lostround !== undefined) patch.lostround = a.lostround;
  if (a.roundover_sound_wewon !== undefined) patch.roundover_sound_wewon = a.roundover_sound_wewon;
  if (a.roundover_sound_welost !== undefined) patch.roundover_sound_welost = a.roundover_sound_welost;
  if (a.roundover_target !== undefined) patch.roundover_target = a.roundover_target;
  if (a.attackers !== undefined) patch.attackers = a.attackers;
  Object.assign(block, patch);
  return { kind: "siege-block-set", team: a.team, block: blockName, patch,
    global: { MBModeOverride: proj.file.siege.MBModeOverride, MBModesAllowed: proj.file.siege.MBModesAllowed, missionname: proj.file.siege.missionname } };
}

export interface TeamConfigSetArgs extends TeamTarget {
  name?: string;
  timePeriod?: number;
  euAllowed?: 0 | 1;
  friendlyShader?: string;
  classes?: string[];
}

export function teamConfigSetOp(proj: LoadedProject, a: TeamConfigSetArgs): Record<string, unknown> {
  const { fileName, cfg } = teamConfig(proj, a.team);
  if (a.name !== undefined) cfg.name = a.name;
  if (a.timePeriod !== undefined) cfg.timePeriod = a.timePeriod;
  if (a.euAllowed !== undefined) cfg.euAllowed = a.euAllowed === 1 ? 1 : 0;
  if (a.friendlyShader !== undefined) cfg.friendlyShader = a.friendlyShader;
  if (a.classes !== undefined) {
    if (a.classes.length === 0) throw new CodedError("VALIDATION", "teamconfig needs at least one class (engine: 'Team defined with no allowable classes')");
    cfg.classes = a.classes.map((className) => ({ className, subclasses: [] }));
  }
  return { kind: "teamconfig-set", team: a.team, fileName, name: cfg.name, classes: cfg.classes.map((c) => c.className) };
}

export function teamConfigSeedOp(proj: LoadedProject, a: TeamTarget): Record<string, unknown> {
  const { fileName, cfg } = teamConfig(proj, a.team);
  const next = applyStockRoster(cfg, a.team === "team1" ? 1 : 2);
  proj.file.teamConfigs[fileName] = next;
  return { kind: "teamconfig-seed", team: a.team, fileName, classes: next.classes.map((c) => c.className), source: "MBAssets3 Siege1 stock roster" };
}

export interface TeamClassArgs extends TeamTarget { className: string; subclasses?: string[] }

export function teamClassAddOp(proj: LoadedProject, a: TeamClassArgs): Record<string, unknown> {
  const { fileName, cfg } = teamConfig(proj, a.team);
  const className = a.className.trim();
  if (!className) throw new CodedError("USAGE", "className is required");
  if (cfg.classes.some((c) => c.className === className)) {
    throw new CodedError("VALIDATION", `${className} already in ${fileName}`);
  }
  cfg.classes.push({ className, subclasses: a.subclasses ?? [] });
  return { kind: "teamconfig-class-add", team: a.team, fileName, className };
}

export function teamClassRemoveOp(proj: LoadedProject, a: TeamTarget & { className: string }): Record<string, unknown> {
  const { fileName, cfg } = teamConfig(proj, a.team);
  const next = cfg.classes.filter((c) => c.className !== a.className);
  if (next.length === cfg.classes.length) throw new CodedError("USAGE", `${a.className} not in ${fileName}`);
  if (next.length === 0) throw new CodedError("VALIDATION", "teamconfig needs at least one class");
  cfg.classes = next;
  return { kind: "teamconfig-class-remove", team: a.team, fileName, className: a.className };
}
