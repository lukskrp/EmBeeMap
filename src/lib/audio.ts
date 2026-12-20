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

/** A2 playlist: how the header player advances when a scenario track ends. */
export type MusicRepeatMode = "off" | "one" | "all" | "shuffle";
export const MUSIC_REPEAT_MODES: MusicRepeatMode[] = ["off", "one", "all", "shuffle"];

/** DOM event names the header player listens for (palette / hotkey / agent path). */
export const MUSIC_TOGGLE_EVENT = "embeemap:music-toggle";
export const MUSIC_NEXT_EVENT = "embeemap:music-next";

/**
 * Claimed-playback coordination: every preview/player dispatches its owner id
 * before sounding so the others pause — one shared voice, never overlaps.
 * Owners: "music-bar" for the header player, per-row ids for AudioPicker.
 */
export const AUDIO_CLAIM_EVENT = "embeemap:audio-claim";
export function claimAudioPlayback(owner: string): void {
  try {
    const host: unknown = globalThis;
    if (host instanceof EventTarget) {
      host.dispatchEvent(new CustomEvent(AUDIO_CLAIM_EVENT, { detail: { owner } }));
    }
  } catch { /* headless/test — no listeners to notify */ }
}

/** m:ss readout for the player + seek bar (NaN/Infinity-safe). */
export function formatAudioTime(t: number): string {
  if (!Number.isFinite(t) || t < 0) return "–:––";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** localStorage key for the last-picked scenario slot of a project (per map name). */
export function musicLastSlotKey(mapName: string): string {
  const map = (mapName.trim() || "mymap").replace(/[^A-Za-z0-9_-]/g, "") || "mymap";
  return `emmeemap.music.slot.${map}`;
}

/**
 * Next slot for auto/manual advance among SET tracks (panel order, wraps).
 * Shuffle picks a random set slot other than current (a lone track replays).
 * Null when nothing is set. `rand` is injectable for tests.
 */
export function nextScenarioSlot(
  slots: ScenarioAudioSlot[],
  current: string,
  mode: "all" | "shuffle",
  rand: () => number = Math.random,
): string | null {
  const set = slots.filter((s) => s.value.length > 0);
  if (!set.length) return null;
  if (set.length === 1) return set[0].slot;
  if (mode === "all") {
    const i = set.findIndex((s) => s.slot === current);
    return set[(i + 1) % set.length].slot; // unknown current → first set track
  }
  const pool = set.map((s) => s.slot).filter((id) => id !== current);
  const pick = pool.length ? pool : set.map((s) => s.slot);
  return pick[Math.floor(rand() * pick.length) % pick.length];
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

/** Project audio lives under this subfolder of the project dir, mirroring
 * engine layout below it (audio/music/<map>/…). Survives reloads; rescanned
 * whenever Scen. config opens. */
export const PROJECT_AUDIO_SUBDIR = "audio";

/** Sanitize a dropped filename to engine-safe [A-Za-z0-9_.-] (spaces → _). */
export function sanitizeAudioFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "audio";
  const clean = base.replace(/[^A-Za-z0-9_.\-]/g, "_").replace(/_+/g, "_");
  return clean || "audio.mp3";
}

/** Dedupe a disk filename against existing names: boss.mp3 → boss_1.mp3. Pure. */
export function resolveDropDiskName(existing: string[], base: string): string {
  const lower = new Set(existing.map((e) => e.toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  const dot = base.lastIndexOf(".");
  const stem = dot >= 0 ? base.slice(0, dot) : base;
  const ext = dot >= 0 ? base.slice(dot) : "";
  for (let i = 1; ; i++) {
    const cand = `${stem}_${i}${ext}`;
    if (!lower.has(cand.toLowerCase())) return cand;
  }
}

/** Engine key for a project-folder drop: music/<map>/<file>. */
export function engineKeyForAudioFile(dir: "music" | "sound", mapName: string, diskName: string): string {
  const map = (mapName.trim() || "mymap").replace(/[^A-Za-z0-9_-]/g, "") || "mymap";
  return `${dir}/${map}/${diskName}`.toLowerCase();
}
