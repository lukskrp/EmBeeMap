import type { LayoutOptions, Preset } from "./layout-options";

export const DETAIL_CHOICES = {
  level: ["decorated", "blockout", "standard", "ornate"],
  corridorProfile: ["auto", "rectangular", "chamfered", "vaulted", "reinforced", "industrial", "arched"],
  corridorWidth: ["auto", "narrow", "medium", "wide"],
  pillars: ["auto", "none", "single", "paired"],
  ceilingRibs: ["auto", "none", "low", "medium", "high"],
  utilityDetail: ["auto", "none", "low", "medium", "high"],
  lightingStyle: ["auto", "neutral", "industrial", "emergency", "ceremonial"],
} as const;

export type DetailOptions = {
  -readonly [K in keyof typeof DETAIL_CHOICES]: (typeof DETAIL_CHOICES)[K][number];
};
type ResolvedDetail = { [K in keyof DetailOptions]: Exclude<DetailOptions[K], "auto"> };

export const BLOCKOUT = {
  corridorProfile: "rectangular", pillars: "none", ceilingRibs: "none",
  utilityDetail: "none", lightingStyle: "neutral",
} as const;

const profiles: Record<Preset, ResolvedDetail["corridorProfile"]> = {
  "imperial-facility": "reinforced",
  "underground-bunker": "chamfered",
  "spaceship-interior": "chamfered",
  "industrial-complex": "industrial",
  "reactor-complex": "vaulted",
  "research-laboratory": "rectangular",
  "temple-interior": "arched",
  "sewer-network": "vaulted",
  "hangar-complex": "reinforced",
  "vertical-stronghold": "arched",
};

export function resolveDetail(o: LayoutOptions, role: "main" | "alternative" | "maintenance"): ResolvedDetail {
  const { preset, detailing: d } = o;
  const { level } = d;
  const wide = preset === "reactor-complex" || preset === "industrial-complex" || preset === "hangar-complex";
  const corridorWidth = d.corridorWidth !== "auto" ? d.corridorWidth
    : role === "main" ? (wide ? "wide" : "medium")
    : role === "maintenance" && o.water > 0 ? "medium" : "narrow";
  if (level === "blockout") return { level, corridorWidth, ...BLOCKOUT };

  const paired = preset === "imperial-facility" || preset === "reactor-complex";
  const industrial = wide || preset === "spaceship-interior" || preset === "sewer-network";
  return {
    level, corridorWidth,
    corridorProfile: d.corridorProfile !== "auto" ? d.corridorProfile
      : role === "maintenance" && preset === "reactor-complex" ? "chamfered" : profiles[preset],
    pillars: d.pillars !== "auto" ? d.pillars : paired && role === "main" ? "paired" : "single",
    ceilingRibs: d.ceilingRibs !== "auto" ? d.ceilingRibs
      : level === "standard" ? "none" : level === "ornate" || preset === "spaceship-interior" ? "high" : "medium",
    utilityDetail: d.utilityDetail !== "auto" ? d.utilityDetail
      : level === "standard" ? "none" : level === "ornate" ? "high" : industrial ? "medium" : "low",
    lightingStyle: d.lightingStyle !== "auto" ? d.lightingStyle
      : preset === "temple-interior" ? "ceremonial" : industrial ? "industrial" : "neutral",
  };
}
