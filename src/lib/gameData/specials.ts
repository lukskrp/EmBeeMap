// Class special bindings and granted-attribute extraction.
// Game source: g_client.c attributeForSpecial[], bg_misc.c classData[].
import {
  findKeyValueTokens, getScalarValue, getScalarValues, type FaEntry,
} from "./format";
import type { GameFile } from "./gameFile";

/** Reverse of `attributeForSpecial[EAS_MAX]` in g_client.c (61 entries, 58 attributes). */
export const ATTRIBUTE_SPECIAL_BINDINGS: Record<string, string[]> = {
  MB_ATT_FP_HEAL: ["EAS_FP_HEAL"],
  MB_ATT_FP_LEVITATION: ["EAS_FP_LEVITATION"],
  MB_ATT_FP_SPEED: ["EAS_FP_SPEED"],
  MB_ATT_FP_PUSH: ["EAS_FP_PUSH"],
  MB_ATT_FP_PULL: ["EAS_FP_PULL"],
  MB_ATT_FP_TELEPATHY: ["EAS_FP_TELEPATHY"],
  MB_ATT_FP_GRIP: ["EAS_FP_GRIP"],
  MB_ATT_FP_LIGHTNING: ["EAS_FP_LIGHTNING"],
  MB_ATT_FP_RAGE: ["EAS_FP_RAGE"],
  MB_ATT_FP_PROTECT: ["EAS_FP_PROTECT"],
  MB_ATT_FP_ABSORB: ["EAS_FP_ABSORB"],
  MB_ATT_FP_TEAM_HEAL: ["EAS_FP_TEAM_HEAL"],
  MB_ATT_FP_TEAM_FORCE: ["EAS_FP_TEAM_FORCE"],
  MB_ATT_FP_DRAIN: ["EAS_FP_DRAIN"],
  MB_ATT_FP_SEE: ["EAS_FP_SEE"],
  MB_ATT_FP_SABER_OFFENSE: ["EAS_FP_SABER_OFFENSE"],
  MB_ATT_FP_SABER_DEFENSE: ["EAS_FP_SABER_DEFENSE"],
  MB_ATT_FP_SABERTHROW: ["EAS_FP_SABERTHROW"],
  MB_ATT_FP_BLIND: ["EAS_FP_BLIND"],
  MB_ATT_FP_DESTRUCTION: ["EAS_FP_DESTRUCTION"],
  MB_ATT_FP_PROJECTION: ["EAS_FP_PROJECTION"],
  MB_ATT_FP_DEADLYSIGHT: ["EAS_FP_DEADLYSIGHT"],
  MB_ATT_FP_STASIS: ["EAS_FP_STASIS"],
  MB_ATT_FP_BATTLEMED: ["EAS_FP_BATTLEMED"],
  MB_ATT_FP_DOMINATION: ["EAS_FP_DOMINATION"],
  MB_ATT_FP_REPULSE: ["EAS_FP_REPULSE"],
  MB_ATT_FP_MIRALUKA: ["EAS_FP_MIRALUKA"],
  MB_ATT_DRONE: ["EAS_HI_SEEKER"],
  MB_ATT_FORCEFIELD: ["EAS_HI_SHIELD"],
  MB_ATT_BACTA: ["EAS_HI_MEDPAC"],
  MB_ATT_BACTA_BIG: ["EAS_HI_MEDPAC_BIG"],
  MB_ATT_BINOCULARS: ["EAS_HI_BINOCULARS"],
  MB_ATT_SENTRY: ["EAS_HI_SENTRY_GUN"],
  MB_ATT_EWEB: ["EAS_HI_EWEB"],
  MB_ATT_CLOAK: ["EAS_HI_CLOAK"],
  MB_ATT_SPAWNER: ["EAS_HI_SPAWNER"],
  MB_ATT_STIMPACK: ["EAS_HI_STIMPACK"],
  MB_ATT_BASESEEKER: ["EAS_HI_BASESEEKER"],
  MB_ATT_SHOCKFIELD: ["EAS_HI_SHOCKFIELD"],
  MB_ATT_DASH: ["EAS_HI_DASH"],
  MB_ATT_STAMINA: ["EAS_HI_SPRINT"],
  MB_ATT_DEXTERITY: ["EAS_HI_DEX"],
  MB_ATT_WOOKIEE_FURY: ["EAS_HI_FURY", "EAS_HI_BARGE"],
  MB_ATT_QUICKTHROW: ["EAS_HI_QUICKTHROW", "EAS_HI_QUICKTOSS"],
  MB_ATT_RECHARGE: ["EAS_HI_RECHARGE", "EAS_HI_SBD_PM"],
  MB_ATT_SHOCKWAVE: ["EAS_HI_SHOCKWAVE"],
  MB_ATT_ROCKET: ["EAS_HI_ROCKET"],
  MB_ATT_WRISTLASER: ["EAS_HI_WRIST"],
  MB_ATT_FLAMETHROWER: ["EAS_HI_FLAME"],
  MB_ATT_THROWER_PLASMA: ["EAS_HI_PLASMA"],
  MB_ATT_THROWER_POISON: ["EAS_HI_POISONTHROWER"],
  MB_ATT_THROWER_ICE: ["EAS_HI_ICE"],
  MB_ATT_POISON_DART: ["EAS_HI_POISON"],
  MB_ATT_TRACKING_DART: ["EAS_HI_TRACKER"],
  MB_ATT_DODGE: ["EAS_HI_DODGE"],
  MB_ATT_FIRE_EXTINGUISHER: ["EAS_HI_EXTINGUISHER"],
  MB_ATT_WHISTLINGBIRD: ["EAS_HI_WHISTLING_BIRDS"],
  MB_ATT_GRAPPLE_HOOK: ["EAS_HI_GRAPPLEHOOK"],
};

/** Four default specials per MBClass from bg_misc.c `classData[]`. */
export const DEFAULT_CLASS_SPECIALS: Record<string, [string, string, string, string]> = {
  MB_CLASS_NOCLASS: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_SOLDIER: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_TROOPER: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_COMMANDER: ["EAS_HI_DODGE", "EAS_HI_SPAWNER", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_ELITETROOPER: ["EAS_HI_DODGE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_SITH: ["EAS_FP_SABERTHROW", "EAS_MELEE", "EAS_FP_GRIP", "EAS_FP_LIGHTNING"],
  MB_CLASS_JEDI: ["EAS_FP_SABERTHROW", "EAS_MELEE", "EAS_FP_SPEED", "EAS_FP_TELEPATHY"],
  MB_CLASS_BOUNTY_HUNTER: ["EAS_HI_POISON", "EAS_HI_TRACKER", "EAS_HI_KICK", "EAS_NONE"],
  MB_CLASS_HERO: ["EAS_HI_DODGE", "EAS_HI_DASH", "EAS_HI_QUICKTHROW", "EAS_NONE"],
  MB_CLASS_SBD: ["EAS_HI_RECHARGE", "EAS_HI_SBD_PM", "EAS_HI_SBD_ZOOM", "EAS_NONE"],
  MB_CLASS_WOOKIE: ["EAS_HI_FURY", "EAS_HI_BARGE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_DROIDEKA: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_CLONETROOPER: ["EAS_HI_SPRINT", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_MANDALORIAN: ["EAS_HI_ROCKET", "EAS_HI_FLAME", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_ARCTROOPER: ["EAS_HI_SPRINT", "EAS_HI_DEX", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_ENFORCER: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_SPY: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_ASTRODROID: ["EAS_HI_HEATDUMP", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_ASTROMECH: ["EAS_HI_HEATDUMP", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_BATTLEDROID: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_JETTROOPER: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_ASSASSINDROID: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_PATROLIAN: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_IMPMEDIC: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_REBMEDIC: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
  MB_CLASS_OBSERVER: ["EAS_NONE", "EAS_NONE", "EAS_NONE", "EAS_NONE"],
};

const SKILL_SLOTS = 45;

function parsePipedTokens(value: string): string[] {
  return value.split("|").map(v => v.trim()).filter(v => v.length > 0 && v !== "0");
}

export function attributeId(token: string): string {
  return token.split(",")[0].trim();
}

export function attributeLevel(token: string, fallback = 1): number {
  const comma = token.indexOf(",");
  if (comma < 0) return fallback;
  const level = Number(token.slice(comma + 1).trim());
  return Number.isFinite(level) ? level : fallback;
}

/**
 * All attributes granted by `attributes` plus custom-build `c_att_skill_N`.
 * Returns attribute id -> highest level.
 */
export function grantedAttributeMap(file: GameFile, entry: FaEntry): Map<string, number> {
  const out = new Map<string, number>();
  const add = (id: string, level: number) => {
    if (!id || id === "-1" || id === "0" || id === "MB_ATT_INVALID") return;
    const key = id.toUpperCase();
    out.set(key, Math.max(out.get(key) ?? 0, level));
  };
  for (const value of getScalarValues(file, entry, "attributes")) {
    for (const token of parsePipedTokens(value)) add(attributeId(token), attributeLevel(token));
  }
  for (let i = 0; i < SKILL_SLOTS; i++) {
    const skill = getScalarValue(file, entry, `c_att_skill_${i}`);
    if (!skill || skill.trim() === "-1") continue;
    add(attributeId(skill), 1);
  }
  return out;
}

/** Bound class specials, including classData defaults when a slot is omitted. */
export function resolveBoundSpecials(file: GameFile, entry: FaEntry): string[] {
  const mbClass = (getScalarValue(file, entry, "MBClass") ?? "MB_CLASS_NOCLASS").toUpperCase();
  const defaults = DEFAULT_CLASS_SPECIALS[mbClass] ?? DEFAULT_CLASS_SPECIALS.MB_CLASS_NOCLASS;
  const bound = new Set<string>();
  const root = file.document.tokens;
  const readExplicit = (key: string): string | undefined => {
    const inScope = findKeyValueTokens(entry.scope, key)[0];
    if (inScope) return inScope.value;
    if (entry.template.entryType === "file" && entry.header) {
      const top = findKeyValueTokens(root, key)[0];
      if (top) return top.value;
    }
    return undefined;
  };
  for (let slot = 0; slot < 4; slot++) {
    const key = `special${slot + 1}`;
    const explicit = readExplicit(key);
    const value = (explicit !== undefined ? explicit : defaults[slot]).trim().toUpperCase();
    if (value && value !== "EAS_NONE") bound.add(value);
  }
  for (let slot = 1; slot <= 4; slot++) {
    const value = readExplicit(`meleeSpecial${slot}`)?.trim().toUpperCase();
    if (value && value !== "EAS_NONE") bound.add(value);
  }
  return [...bound];
}

export interface UnboundSpecial {
  attribute: string;
  requiredSpecials: string[];
  boundSpecials: string[];
  mbClass: string;
}

/** Attributes granted by this class that cannot trigger because no special exposes them. */
export function findUnboundSpecials(file: GameFile, entry: FaEntry): UnboundSpecial[] {
  const granted = grantedAttributeMap(file, entry);
  const bound = resolveBoundSpecials(file, entry);
  const boundSet = new Set(bound);
  const mbClass = (getScalarValue(file, entry, "MBClass") ?? "MB_CLASS_NOCLASS").toUpperCase();
  const results: UnboundSpecial[] = [];
  for (const [attribute] of granted) {
    const required = ATTRIBUTE_SPECIAL_BINDINGS[attribute];
    if (!required) continue;
    if (required.some(special => boundSet.has(special.toUpperCase()))) continue;
    results.push({ attribute, requiredSpecials: [...required], boundSpecials: bound, mbClass });
  }
  return results;
}
