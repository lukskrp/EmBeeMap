import type { FaEntry } from "./format";
import { getScalarValue, getScalarValues } from "./format";
import type { GameFile } from "./gameFile";
import { computeHeuristicPower } from "./power";

export interface GameEntrySummary {
  name: string;
  format: string;
  className?: string;
  model?: string;
  skin?: string;
  health?: string;
  armor?: string;
  forcePool?: string;
  weaponsCount: number;
  powerEstimate?: number;
  bytes: number;
}

function countWeaponTokens(values: string[]): number {
  const tokens = new Set<string>();
  for (const value of values) {
    for (const token of value.split("|")) {
      const t = token.trim();
      if (!t || t === "0" || t.toLowerCase() === "wp_none") continue;
      tokens.add(t.toLowerCase());
    }
  }
  return tokens.size;
}

/** Compact metrics for one entry row and its header/inspector. */
export function summarizeGameEntry(file: GameFile, entry: FaEntry): GameEntrySummary {
  const template = entry.template;
  const className = getScalarValue(file, entry, "MBClass") ?? getScalarValue(file, entry, "class");
  const model = getScalarValue(file, entry, "model") ?? getScalarValue(file, entry, "playerModel");
  const skin = getScalarValue(file, entry, "skin") ?? getScalarValue(file, entry, "customSkin");
  const health = getScalarValue(file, entry, "maxhealth") ?? getScalarValue(file, entry, "health");
  const armor = getScalarValue(file, entry, "maxarmor") ?? getScalarValue(file, entry, "armor");
  const forcePool = getScalarValue(file, entry, "forcepool");
  const weapons = getScalarValues(file, entry, "weapons");
  const npcWeapons = weapons.length === 0 ? getScalarValues(file, entry, "weapon") : weapons;
  return {
    name: entry.entryName,
    format: template.format,
    ...(className ? { className: className.trim() } : {}),
    ...(model ? { model: model.trim() } : {}),
    ...(skin ? { skin: skin.trim() } : {}),
    ...(health ? { health: health.trim() } : {}),
    ...(armor ? { armor: armor.trim() } : {}),
    ...(forcePool ? { forcePool: forcePool.trim() } : {}),
    weaponsCount: countWeaponTokens(npcWeapons),
    ...(template.format.toLowerCase() === "mbch" ? { powerEstimate: computeHeuristicPower(file.document).score } : {}),
    bytes: file.toBytes().length,
  };
}
