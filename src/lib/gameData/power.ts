// Point-buy accounting and the labeled heuristic power estimate for .mbch classes.
// Point-buy source: g_client.c G_LegalizeCustomFA and bg_saga.c custom-build fields.
// The heuristic is an estimate only (weights are configurable).
import type { FaDocument } from "../fa/document";
import { getScalarValuesInTokens } from "./format";

export const DEFAULT_SLOTS_PER_ARCHETYPE = 15;
export const DEFAULT_MAX_ARCHETYPES = 3;
export const MAX_CUSTOM_SPECS = 3;
export const CUSTOM_BUILD_SKILL_SLOTS = 45;

function getValue(document: FaDocument, key: string): string | undefined {
  const header = document.findBlock("ClassInfo");
  const inHeader = header ? getScalarValuesInTokens(header.children, key)[0] : undefined;
  return inHeader ?? getScalarValuesInTokens(document.tokens, key)[0];
}

function getInt(document: FaDocument, key: string, fallback = 0): number {
  const raw = getValue(document, key);
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function getFloat(document: FaDocument, key: string, fallback: number): number {
  const raw = getValue(document, key);
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export interface CustomBuildSlot {
  index: number;
  skill: string;
  name: string;
  ranks: number[];
  maxSpend: number;
}

export interface PointBuyResult {
  isCustomBuild: boolean;
  pointsTotal: number;
  pointsSpent: number;
  pointsRemaining: number;
  slotsUsed: number;
  archetypes: number;
  slots: CustomBuildSlot[];
  overBudget: boolean;
}

function parseRankCosts(value: string | undefined): number[] {
  if (!value) return [];
  return value.split(",").map(part => Number(part.trim())).filter(n => Number.isFinite(n));
}

/** Maximum spend across the authored custom-build slots compared with mbPoints. */
export function computePointBuy(document: FaDocument): PointBuyResult {
  const isCustomBuild = getInt(document, "isCustomBuild") > 0;
  const pointsTotal = getInt(document, "mbPoints");
  const hasCustomSpec = getInt(document, "hasCustomSpec");
  const archetypes = hasCustomSpec >= 2 && hasCustomSpec <= DEFAULT_MAX_ARCHETYPES
    ? hasCustomSpec
    : 1;
  const slotCount = archetypes * DEFAULT_SLOTS_PER_ARCHETYPE;
  const slots: CustomBuildSlot[] = [];
  let pointsSpent = 0;
  let slotsUsed = 0;
  if (isCustomBuild) {
    for (let i = 0; i < slotCount; i++) {
      const skill = (getValue(document, `c_att_skill_${i}`) ?? "").trim();
      if (!skill || skill === "-1") continue;
      const name = (getValue(document, `c_att_names_${i}`) ?? "").trim();
      const ranks = parseRankCosts(getValue(document, `c_att_ranks_${i}`));
      const maxSpend = ranks.reduce((sum, n) => sum + (n > 0 ? n : 0), 0);
      slots.push({ index: i, skill, name, ranks, maxSpend });
      pointsSpent += maxSpend;
      slotsUsed++;
    }
  }
  return {
    isCustomBuild,
    pointsTotal,
    pointsSpent,
    pointsRemaining: pointsTotal - pointsSpent,
    slotsUsed,
    archetypes,
    slots,
    overBudget: isCustomBuild && pointsSpent > pointsTotal,
  };
}

export type PowerComponentId =
  | "maxhealth" | "maxarmor" | "forcepool" | "forceregen" | "weapons"
  | "holdables" | "powerups" | "forcepowers" | "attributes" | "classflags"
  | "APmultiplier" | "BPmultiplier";

export interface PowerComponent {
  id: PowerComponentId;
  label: string;
  kind: "stat" | "statFloat" | "count" | "levels" | "multiplier";
  weight: number;
  cap: number | null;
  defaultLevel: number;
}

export const DEFAULT_POWER_PROFILE: PowerComponent[] = [
  { id: "maxhealth", label: "Max health", kind: "stat", weight: 0.10, cap: 500, defaultLevel: 0 },
  { id: "maxarmor", label: "Max armor", kind: "stat", weight: 0.08, cap: 400, defaultLevel: 0 },
  { id: "forcepool", label: "Force pool", kind: "stat", weight: 0.20, cap: 300, defaultLevel: 0 },
  { id: "forceregen", label: "Force regen", kind: "statFloat", weight: 10, cap: 10, defaultLevel: 0 },
  { id: "weapons", label: "Weapons (per entry)", kind: "count", weight: 12, cap: null, defaultLevel: 0 },
  { id: "holdables", label: "Holdables (per entry)", kind: "count", weight: 6, cap: null, defaultLevel: 0 },
  { id: "powerups", label: "Powerups (per entry)", kind: "count", weight: 4, cap: null, defaultLevel: 0 },
  { id: "forcepowers", label: "Force powers (per level)", kind: "levels", weight: 14, cap: null, defaultLevel: 3 },
  { id: "attributes", label: "Attributes (per level)", kind: "levels", weight: 8, cap: null, defaultLevel: 1 },
  { id: "classflags", label: "Class flags (per entry)", kind: "count", weight: 5, cap: null, defaultLevel: 0 },
  { id: "APmultiplier", label: "AP multiplier (per +1)", kind: "multiplier", weight: 30, cap: null, defaultLevel: 0 },
  { id: "BPmultiplier", label: "BP multiplier (per +1)", kind: "multiplier", weight: 25, cap: null, defaultLevel: 0 },
];

function splitPipe(value: string | undefined): string[] {
  if (!value) return [];
  return value.split("|").map(v => v.trim())
    .filter(v => v.length > 0 && v !== "0" && v.toLowerCase() !== "wp_none");
}

function parseLevel(token: string, fallback: number): number {
  const comma = token.indexOf(",");
  if (comma < 0) return fallback;
  const level = Number(token.slice(comma + 1).trim());
  return Number.isFinite(level) && level > 0 ? level : fallback;
}

export interface PowerContribution {
  id: PowerComponentId;
  raw: number;
  contribution: number;
}

/**
 * Weighted heuristic score for UI comparison only. Not a game rule and never a
 * validation error by itself.
 */
export function computeHeuristicPower(
  document: FaDocument,
  profile: PowerComponent[] = DEFAULT_POWER_PROFILE,
): { score: number; components: PowerContribution[] } {
  const components: PowerContribution[] = [];
  let total = 0;

  for (const component of profile) {
    let raw = 0;
    if (component.kind === "stat") {
      raw = Math.min(getInt(document, component.id), component.cap ?? Infinity);
    } else if (component.kind === "statFloat") {
      raw = Math.min(getFloat(document, component.id, 1), component.cap ?? Infinity);
    } else if (component.kind === "count") {
      raw = Math.min(splitPipe(getValue(document, component.id)).length, component.cap ?? Infinity);
    } else if (component.kind === "levels") {
      const fallback = component.defaultLevel;
      for (const token of splitPipe(getValue(document, component.id))) {
        raw += Math.min(parseLevel(token, fallback), component.cap ?? Infinity);
      }
    } else {
      raw = Math.min(getFloat(document, component.id, 1), component.cap ?? Infinity) - 1;
    }
    const weight = profile.find(c => c.id === component.id)?.weight ?? component.weight;
    const contribution = raw * weight;
    total += contribution;
    components.push({ id: component.id, raw, contribution });
  }
  return { score: Math.round(total), components };
}

export const computePowerEstimate = computeHeuristicPower;
