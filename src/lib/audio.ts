// Scenario audio helpers (pure, headless-safe): the five music entries behind
// the Scen. config tab — one constant worldspawn.music plus per-side
// victory/defeat .siege tracks — and engine-style extension fallback.
import { assetIndex } from "./assetIndex";
import type { MapDoc } from "../types/entities";
import type { SiegeDef } from "../types/siege";

/** Engine-readable scenario audio. Mirrors the Tauri scan rule (main.rs). */
export const AUDIO_EXTENSIONS = [".mp3", ".ogg", ".wav"] as const;

const AUDIO_DIRS = ["music/", "sound/"] as const;

/** Indexable scenario audio path (forward slashes, engine dirs + extensions). */
export function isAudioPath(p: string): boolean {
  const low = p.replace(/\\/g, "/").toLowerCase();
  return AUDIO_DIRS.some((d) => low.startsWith(d)) &&
    (AUDIO_EXTENSIONS as readonly string[]).some((x) => low.endsWith(x));
}

export interface ScenarioAudioSlot {
  /** Stable slot id: "music" | "team1:wewon" | "team1:welost" | ... */
  slot: string;
  /** Human label for the picker row. */
  label: string;
  /** Currently assigned path (may be unset or unresolvable). */
  value: string;
}

/** The five scenario music entries, in panel order. No store access (pure). */
export function scenarioAudioSlots(mapDoc: MapDoc, siege: SiegeDef): ScenarioAudioSlot[] {
  const bn1 = siege.teams.team1;
  const bn2 = siege.teams.team2;
  const b1 = siege.blocks[bn1];
  const b2 = siege.blocks[bn2];
  return [
    { slot: "music", label: "Background music (worldspawn.music, constant)", value: (mapDoc.worldspawn.music ?? "").trim() },
    { slot: "team1:wewon", label: "Side 1 victory (roundover_sound_wewon)", value: (b1?.roundover_sound_wewon ?? "").trim() },
    { slot: "team1:welost", label: "Side 1 defeat (roundover_sound_welost)", value: (b1?.roundover_sound_welost ?? "").trim() },
    { slot: "team2:wewon", label: "Side 2 victory (roundover_sound_wewon)", value: (b2?.roundover_sound_wewon ?? "").trim() },
    { slot: "team2:welost", label: "Side 2 defeat (roundover_sound_welost)", value: (b2?.roundover_sound_welost ?? "").trim() },
  ];
}

/** Distinct non-empty scenario audio paths (for validation + pack). */
export function scenarioAudioKeys(mapDoc: MapDoc, siege: SiegeDef): string[] {
  return [...new Set(scenarioAudioSlots(mapDoc, siege).map((s) => s.value).filter((v) => v.length > 0))];
}

/**
 * Resolve a scenario audio path against the index, engine-style: exact match
 * first, then the same stem with any indexed audio extension (JKA maps often
 * store extensionless `music/mus_x` values). Null when unresolvable — and for
 * "@"-prefixed striped references, which are menu text, not file paths.
 */
export function resolveAudioKey(key: string): string | null {
  const clean = key.replace(/\\/g, "/").trim();
  if (!clean || clean.startsWith("@")) return null;
  const low = clean.toLowerCase();
  if ((assetIndex.audio[low] ?? []).length > 0) return low;
  if ((AUDIO_EXTENSIONS as readonly string[]).some((x) => low.endsWith(x))) return null;
  for (const ext of AUDIO_EXTENSIONS) {
    if ((assetIndex.audio[`${low}${ext}`] ?? []).length > 0) return `${low}${ext}`;
  }
  return null;
}
