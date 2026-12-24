// Resource selection and regeneration estimates for .mbch classes.
// Source: bg_misc.c classData[] default resources; g_client.c resourceLevel;
// w_force.c WP_ForcePowersUpdate resource switch; g_active.c custom resource regen.
import { getScalarValue, type FaEntry } from "./format";
import type { GameFile } from "./gameFile";
import { grantedAttributeMap } from "./specials";

export const RESOURCE_NAMES = [
  "RESOURCE_NONE", "RESOURCE_FORCE", "RESOURCE_ENERGY", "RESOURCE_BATTERY",
  "RESOURCE_RAGE", "RESOURCE_STAMINA", "RESOURCE_FUEL", "RESOURCE_SUPPLY",
  "RESOURCE_DEKASHIELD", "RESOURCE_DURABILITY", "RESOURCE_AGILITY",
] as const;

/** Default resources from `classData[]` in bg_misc.c. */
export const DEFAULT_CLASS_RESOURCES: Record<string, string> = {
  MB_CLASS_NOCLASS: "RESOURCE_FORCE",
  MB_CLASS_SOLDIER: "RESOURCE_NONE",
  MB_CLASS_TROOPER: "RESOURCE_NONE",
  MB_CLASS_COMMANDER: "RESOURCE_ENERGY",
  MB_CLASS_ELITETROOPER: "RESOURCE_ENERGY",
  MB_CLASS_SITH: "RESOURCE_FORCE",
  MB_CLASS_JEDI: "RESOURCE_FORCE",
  MB_CLASS_BOUNTY_HUNTER: "RESOURCE_NONE",
  MB_CLASS_HERO: "RESOURCE_ENERGY",
  MB_CLASS_SBD: "RESOURCE_BATTERY",
  MB_CLASS_WOOKIE: "RESOURCE_RAGE",
  MB_CLASS_DROIDEKA: "RESOURCE_DEKASHIELD",
  MB_CLASS_CLONETROOPER: "RESOURCE_STAMINA",
  MB_CLASS_MANDALORIAN: "RESOURCE_FUEL",
  MB_CLASS_ARCTROOPER: "RESOURCE_STAMINA",
  MB_CLASS_ENFORCER: "RESOURCE_NONE",
  MB_CLASS_SPY: "RESOURCE_NONE",
  MB_CLASS_ASTRODROID: "RESOURCE_FUEL",
  MB_CLASS_ASTROMECH: "RESOURCE_FUEL",
  MB_CLASS_BATTLEDROID: "RESOURCE_NONE",
  MB_CLASS_JETTROOPER: "RESOURCE_FUEL",
  MB_CLASS_ASSASSINDROID: "RESOURCE_NONE",
  MB_CLASS_PATROLIAN: "RESOURCE_NONE",
  MB_CLASS_IMPMEDIC: "RESOURCE_ENERGY",
  MB_CLASS_REBMEDIC: "RESOURCE_ENERGY",
  MB_CLASS_OBSERVER: "RESOURCE_NONE",
};

export type ResourceState =
  | "resting" | "firingResting" | "firingRunning"
  | "lowPower" | "meditating" | "outOfCombat";

export interface ResourceRegenResult {
  resource: string;
  resourceLevel: number;
  /** Points per second by gameplay state (steady-state estimates). */
  rates: Record<ResourceState, number>;
  /** Extra points/sec from resourceRegenAmount/resourceRegenRate. */
  customRegenPerSecond: number;
  source: "explicit" | "attribute" | "class-default";
}

function rankOf(map: Map<string, number>, key: string): number {
  return map.get(key.toUpperCase()) ?? 0;
}

function parseRankedInts(value: string | undefined): number[] {
  if (!value) return [];
  return value.split(",").map(part => Number(part.trim())).filter(n => Number.isFinite(n));
}

function allRates(value: number): Record<ResourceState, number> {
  return { resting: value, firingResting: value, firingRunning: value, lowPower: value, meditating: value, outOfCombat: value };
}

/**
 * Resolve the resource and estimate points/second for each state.
 * `forceregen` is supported; meditation reports the post-6-second 3x rate.
 */
export function calculateResourceRegeneration(file: GameFile, entry: FaEntry): ResourceRegenResult | null {
  const mbClass = (getScalarValue(file, entry, "MBClass") ?? "MB_CLASS_NOCLASS").toUpperCase();
  const attrs = grantedAttributeMap(file, entry);
  let resource = DEFAULT_CLASS_RESOURCES[mbClass] ?? "RESOURCE_NONE";
  let source: ResourceRegenResult["source"] = "class-default";
  let resourceLevel = 0;

  const fuelRegen = rankOf(attrs, "MB_ATT_FUELREGEN");
  if (fuelRegen > 0) { resource = "RESOURCE_FUEL"; resourceLevel = fuelRegen; source = "attribute"; }
  if (rankOf(attrs, "MB_RES_ENERGY") > 0) { resource = "RESOURCE_ENERGY"; resourceLevel = rankOf(attrs, "MB_RES_ENERGY"); source = "attribute"; }
  if (rankOf(attrs, "MB_RES_STAMINA") > 0) { resource = "RESOURCE_STAMINA"; resourceLevel = rankOf(attrs, "MB_RES_STAMINA"); source = "attribute"; }
  else if (rankOf(attrs, "MB_ATT_STAMINA") > 0) { resource = "RESOURCE_STAMINA"; resourceLevel = rankOf(attrs, "MB_ATT_STAMINA"); source = "attribute"; }
  if (rankOf(attrs, "MB_RES_RAGE") > 0) { resource = "RESOURCE_RAGE"; resourceLevel = rankOf(attrs, "MB_RES_RAGE"); source = "attribute"; }
  else if (rankOf(attrs, "MB_ATT_WOOKIEE_FURY") > 0) { resource = "RESOURCE_RAGE"; resourceLevel = rankOf(attrs, "MB_ATT_WOOKIEE_FURY"); source = "attribute"; }
  if (rankOf(attrs, "MB_RES_BATTERY") > 0) { resource = "RESOURCE_BATTERY"; resourceLevel = rankOf(attrs, "MB_RES_BATTERY"); source = "attribute"; }
  else if (rankOf(attrs, "MB_ATT_RECHARGE") > 0) { resource = "RESOURCE_BATTERY"; resourceLevel = rankOf(attrs, "MB_ATT_RECHARGE"); source = "attribute"; }

  const explicit = getScalarValue(file, entry, "resource");
  if (explicit !== undefined && explicit.trim() !== "" && explicit.trim() !== "-1") {
    const match = RESOURCE_NAMES.find(n => n.toLowerCase() === explicit.trim().toLowerCase());
    if (match) { resource = match; source = "explicit"; }
  }

  const forceregenRaw = getScalarValue(file, entry, "forceregen");
  const forceregen = forceregenRaw !== undefined && Number.isFinite(Number(forceregenRaw)) && Number(forceregenRaw) > 0
    ? Number(forceregenRaw) : 1;
  const forceRate = 1000 / (150 / forceregen); // FORCE_REGEN_TIME = 150 ms

  let rates: Record<ResourceState, number>;
  switch (resource) {
    case "RESOURCE_FORCE":
      rates = allRates(forceRate);
      rates.meditating = forceRate * 3; // after 6 s; 1x <=3s, 2x <=6s, 3x after
      break;
    case "RESOURCE_ENERGY":
      rates = allRates(5); // 1 point / 200 ms
      break;
    case "RESOURCE_BATTERY": {
      const boost = resourceLevel + 1;
      const fireDrain = resourceLevel === 3 ? 2 : 3;
      const runDrain = 3;
      rates = {
        resting: boost,
        firingResting: boost - fireDrain,
        firingRunning: boost - fireDrain - runDrain,
        lowPower: boost * 2,
        meditating: boost,
        outOfCombat: boost,
      };
      break;
    }
    case "RESOURCE_RAGE":
      rates = allRates(0);
      rates.outOfCombat = -1; // raging drains 8/sec in w_force.c
      break;
    case "RESOURCE_STAMINA": {
      const level = Math.min(3, Math.max(0, resourceLevel));
      const rest = level * 2 + 3;
      const run = level + 2;
      rates = {
        resting: rest, firingResting: rest, firingRunning: run,
        lowPower: rest, meditating: rest, outOfCombat: rest,
      };
      break;
    }
    case "RESOURCE_FUEL":
      rates = allRates(resourceLevel);
      break;
    case "RESOURCE_SUPPLY":
      rates = allRates(6);
      break;
    default:
      rates = allRates(0);
      break;
  }

  let customRegenPerSecond = 0;
  const amountBase = Number(getScalarValue(file, entry, "resourceRegenAmount") ?? "0");
  const rateBase = Number(getScalarValue(file, entry, "resourceRegenRate") ?? "0");
  if (Number.isFinite(amountBase) && Number.isFinite(rateBase) && amountBase > 0 && rateBase > 0) {
    customRegenPerSecond = amountBase * 1000 / rateBase;
  } else {
    const rankAmounts = parseRankedInts(getScalarValue(file, entry, "rankResourceRegenAmount"));
    const rankRates = parseRankedInts(getScalarValue(file, entry, "rankResourceRegenRate"));
    const index = Math.max(0, Math.min(2, resourceLevel - 1));
    if (rankAmounts[index] > 0 && rankRates[index] > 0) {
      customRegenPerSecond = rankAmounts[index] * 1000 / rankRates[index];
    }
  }

  return { resource, resourceLevel, rates, customRegenPerSecond, source };
}
