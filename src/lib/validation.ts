// Cross-model validators E1-E16 + W107 (specs/REVIEW.md + follow-up specs). Pure functions for UI + pre-compile gate.
import type { MapDoc } from "../types/entities";
import type { SiegeDef } from "../types/siege";
import type { IcarusScript } from "../types/icarus";
import type { Preset } from "../types/presets";
import { validateScriptRefs } from "./icarus";
import { assetIndex, normalizeModelKey, normalizeTexKey } from "./assetIndex";
import { resolveAudioKey } from "./audio";
import { findCoplanarPairs } from "./overlap";
import { skyShaderName } from "../types/sky";
import type { GeneratedSky } from "../types/sky";
import { isKnownSky } from "./sky";

export interface Issue { code: string; severity: "error" | "warn" | "confirm"; message: string; fix?: IssueFix }

/** One-click fix descriptors: data only (no store access), so validation stays
 * pure/headless. The editor applies them via applyValidationFix + a journaled
 * store set; fixes needing a texture read the armed paint texture at apply
 * time. Codes without a safe automatic resolution carry no fix. */
export type FixKind =
  | "add-intermission"
  | "top-up-spawns"
  | "clear-target"
  | "repoint-faces"
  | "retrigger-faces"
  | "repoint-preset";

export interface IssueFix {
  kind: FixKind;
  /** Button label, e.g. "re-point 12 faces". */
  label: string;
  /** Dry-run preview shown as the button tooltip. */
  preview: string;
  /** When true the apply step needs an armed paint texture. */
  needsPaintTexture?: boolean;
  payload: Record<string, string | number>;
}

export function validateProject(doc: MapDoc, siege: SiegeDef, scripts: IcarusScript[] = [], presets: Preset[] = [], generatedSkies: GeneratedSky[] = []): Issue[] {
  const issues: Issue[] = [];
  const byClass = (c: string) => doc.entities.filter((e) => e.classname === c);

  // E1 intermission
  if (byClass("info_player_intermission").length + byClass("info_player_intermission_red").length + byClass("info_player_intermission_blue").length === 0) {
    issues.push({
      code: "E1", severity: "error", message: "Missing info_player_intermission (need >=1).",
      fix: { kind: "add-intermission", label: "add intermission", preview: "adds info_player_intermission at 0 -400 64", payload: {} }
    });
  }
  // E2 spawns
  const t1 = byClass("info_player_siegeteam1").length + byClass("info_player_siegeteam1_authentic").length;
  const t2 = byClass("info_player_siegeteam2").length + byClass("info_player_siegeteam2_authentic").length;
  const spawnFix = (side: "1" | "2", have: number): IssueFix => ({
    kind: "top-up-spawns",
    label: `top up Team ${side} to 16`,
    preview: `adds ${16 - have} spawn(s) in a row at y=${side === "1" ? -440 : 440} — reposition with Move`,
    payload: { side, have, want: 16 }
  });
  if (t1 === 0) issues.push({ code: "E2", severity: "error", message: "No info_player_siegeteam1 spawns.", fix: spawnFix("1", t1) });
  else if (t1 < 16) issues.push({ code: "E2", severity: "warn", message: `Only ${t1} Team1 spawns (recommend 32, min 16).`, fix: spawnFix("1", t1) });
  if (t2 === 0) issues.push({ code: "E2", severity: "error", message: "No info_player_siegeteam2 spawns.", fix: spawnFix("2", t2) });
  else if (t2 < 16) issues.push({ code: "E2", severity: "warn", message: `Only ${t2} Team2 spawns (recommend 32, min 16).`, fix: spawnFix("2", t2) });

  // Build targetname set (roundbegin/over excluded from dangling check)
  const names = new Set<string>();
  for (const e of doc.entities) { const n = e.fields["targetname"]; if (n) names.add(n); }

  // E3/E6 objective coherence
  const siegeIdx = new Map<string, Set<number>>();
  for (const bn of Object.keys(siege.blocks)) {
    siegeIdx.set(bn, new Set(siege.blocks[bn].Objectives.map((o) => o.index)));
  }
  const blockForSide = (side: string) => {
    if (side === "1") return siege.teams.team1;
    if (side === "2") return siege.teams.team2;
    return null;
  };
  for (const e of [...byClass("info_siege_objective"), ...byClass("info_siege_decomplete")]) {
    const side = e.fields["side"], obj = Number(e.fields["objective"]);
    if (side !== "1" && side !== "2") {
      issues.push({ code: "E6", severity: "error", message: `${e.classname} ${e.id}: side must be 1|2 (got "${side}").` });
      continue;
    }
    if (!Number.isInteger(obj) || obj < 1) {
      issues.push({ code: "E3", severity: "error", message: `${e.classname} ${e.id}: bad objective "${e.fields["objective"]}".` });
      continue;
    }
    const bn = blockForSide(side)!;
    if (!siegeIdx.get(bn)?.has(obj)) {
      issues.push({ code: "E3", severity: "error", message: `${e.classname} side ${side} objective ${obj} has no Objective${obj} in .siege block ${bn}.` });
    }
  }

  // E5 dangling targets
  for (const e of doc.entities) {
    const t = e.fields["target"];
    if (t && !names.has(t) && t !== "siegeend") {
      // roundover_target="siegeend" conventionally maps to target_siege_end entity; flag only if no such entity
      const hasSiegeEnd = byClass("target_siege_end").length > 0;
      if (!(t === "siegeend" && hasSiegeEnd)) {
        issues.push({
          code: "E5", severity: "error", message: `${e.classname} ${e.id}: target "${t}" matches no targetname in map.`,
          fix: { kind: "clear-target", label: "clear dangling target", preview: `removes target "${t}" from ${e.id}`, payload: { entityId: e.id } }
        });
      }
    }
  }

  // E11/E12 usetime sanity
  for (const e of doc.entities) {
    const u = e.fields["usetime"];
    if (u !== undefined && u !== "") {
      const v = Number(u);
      if (Number.isFinite(v) && v > 0 && v < 1000) {
        issues.push({ code: "E11", severity: "warn", message: `${e.classname} ${e.id}: usetime=${v}ms (<1s). Did you mean seconds? 5000 = 5s.` });
      }
      const useBtn = Number(e.fields["spawnflags"] ?? 0) & (1 << 2);
      if (e.classname === "trigger_once" && v > 0 && !useBtn && (e.fields["usetime"] !== undefined)) {
        issues.push({ code: "E12", severity: "confirm", message: `${e.id}: trigger_once usetime>0 without USE_BUTTON — fires on touch, not hold-to-hack. Confirm?` });
      }
    }
  }
  // E13 missing textures + W107 trigger-face check (index holds builtins from first
  // launch, so this is live immediately; a truly empty index still skips quietly).
  if (Object.keys(assetIndex.textures).length > 0 || Object.keys(assetIndex.shaders).length > 0) {
    const faceTextures = new Map<string, number>();
    const addFaces = (brushes: { planes: { texture: string }[] }[] | undefined) => {
      for (const b of brushes ?? []) for (const p of b.planes) {
        faceTextures.set(p.texture, (faceTextures.get(p.texture) ?? 0) + 1);
      }
    };
    addFaces(doc.worldBrushes.map((b) => ({ planes: b.planes })));
    for (const e of doc.entities) addFaces(e.brushes);
    for (const [tex, n] of faceTextures) {
      const k = normalizeTexKey(tex);
      if (!assetIndex.textures[k] && !assetIndex.shaders[k]) {
        issues.push({
          code: "E13", severity: "warn", message: `Texture "${tex}" not found in asset index — attach it in the Pack tab or re-texture.`,
          fix: { kind: "repoint-faces", label: `re-point ${n} face${n === 1 ? "" : "s"}`, preview: `"${tex}" → armed paint texture (${n} face${n === 1 ? "" : "s"})`, needsPaintTexture: true, payload: { from: tex, count: n } }
        });
      }
    }
  }
  for (const e of doc.entities) {
    if ((e.classname === "trigger_once" || e.classname === "trigger_multiple" || e.classname === "trigger_capture") && e.brushes) {
      const nonTrigger = e.brushes.flatMap((b) => b.planes).filter((p) => p.texture !== "system/trigger");
      if (nonTrigger.length > 0) {
        issues.push({
          code: "W107", severity: "warn", message: `${e.classname} ${e.id}: ${nonTrigger.length} face(s) not system/trigger (found ${[...new Set(nonTrigger.map((p) => p.texture))].slice(0, 3).join(", ")}).`,
          fix: { kind: "retrigger-faces", label: `repaint ${nonTrigger.length} faces system/trigger`, preview: `${e.id}: ${nonTrigger.length} face(s) → system/trigger`, payload: { entityId: e.id, count: nonTrigger.length } }
        });
      }
    }
  }
  for (const s of validateScriptRefs(doc, scripts)) {
    issues.push({ code: s.code, severity: s.severity, message: s.message });
  }
  // E16: auto-pack presets whose textures aren't in the scanned index.
  // Warn only — the mapper may point them at assets later, or hand-pack instead.
  if (Object.keys(assetIndex.textures).length > 0 || Object.keys(assetIndex.shaders).length > 0) {
    for (const p of presets) {
      if (!p.autoPack) continue;
      for (const t of p.textures) {
        const k = normalizeTexKey(t);
        const isBase = k.startsWith("textures/") && !k.includes("kashyyyk") && !k.includes("mymap") && !k.includes("custom") && !k.includes("embeemap_starter");
        if (!assetIndex.textures[k] && !assetIndex.shaders[k]) {
          issues.push({
            code: "E16", severity: "warn", message: `Preset "${p.name}": "${t}" not in asset index — scan the owning assets${isBase ? " (base-game path; redistributing base assets needs a license check)" : ""} or re-point the preset`,
            fix: { kind: "repoint-preset", label: "re-point preset", preview: `preset "${p.name}": "${t}" → armed paint texture`, needsPaintTexture: true, payload: { presetId: p.id, from: t } }
          });
        }
      }
    }
  }
  // E17 skybox: unset/unknown sky renders as a void. Warning (a draft still compiles).
  const sky = doc.worldspawn.sky;
  if (!sky) {
    issues.push({ code: "E17", severity: "warn", message: "No worldspawn.sky — the skybox will be empty. Set it in Map Setup → World (or CLI sky_set)." });
  } else if (!isKnownSky(sky, generatedSkies, assetIndex.shaders)) {
    const known = generatedSkies.length ? `generated skies: ${generatedSkies.map((s) => skyShaderName(s)).join(", ")}` : "scanned/base skies";
    issues.push({ code: "E17", severity: "warn", message: `worldspawn.sky "${sky}" is not in ${known} — pick another sky or generate one (CLI sky_generate).` });
  }
  // E18 imported models: misc_model-style `model` paths that resolve to nothing
  // in the session index ship broken. Warn only — re-pick the .pk3 (session),
  // enable pack, or hand-pack the file.
  const hasModelIndex = Object.keys(assetIndex.models).length > 0;
  for (const e of doc.entities) {
    const m = e.fields["model"];
    if (typeof m !== "string" || !m.trim()) {
      if (e.classname === "misc_model") {
        issues.push({ code: "E18", severity: "warn", message: `${e.classname} ${e.id}: no model path — pick one in the Inspector (embee-models) or re-drop from Place → Imported models.` });
      }
      continue;
    }
    if (hasModelIndex && !assetIndex.models[normalizeModelKey(m.trim())]) {
      issues.push({ code: "E18", severity: "warn", message: `${e.classname} ${e.id}: model "${m.trim()}" not in the session asset index — re-pick the owning .pk3, enable pack, or hand-pack it.` });
    }
  }
  // E19 round titles: an objective ending without wonround/lostround feels
  // empty in-game (native MB2 prints these). Warn only — drafts still compile.
  for (const side of ["1", "2"] as const) {
    const bn = side === "1" ? siege.teams.team1 : siege.teams.team2;
    const b = siege.blocks[bn];
    if (!b) continue;
    if (!b.wonround?.trim()) {
      issues.push({ code: "E19", severity: "warn", message: `Side ${side} (${bn}): wonround is empty — winners will see no title. Set it in the Scen. config tab.` });
    }
    if (!b.lostround?.trim()) {
      issues.push({ code: "E19", severity: "warn", message: `Side ${side} (${bn}): lostround is empty — losers will see no title. Set it in the Scen. config tab.` });
    }
  }
  // E20 scenario audio: set-but-unresolvable music/roundover paths ship silent.
  // Warn only when something is actually indexed (same guard as E13/E16), and
  // never for "@"-prefixed striped references. Empty (unset) stays silent.
  if (Object.keys(assetIndex.audio).length > 0) {
    const music = (doc.worldspawn.music ?? "").trim();
    if (music && !music.startsWith("@") && !resolveAudioKey(music)) {
      issues.push({ code: "E20", severity: "warn", message: `worldspawn.music "${music}" is not in the asset index — pick a scanned file in Scen. config or hand-pack it.` });
    }
    for (const side of ["1", "2"] as const) {
      const bn = side === "1" ? siege.teams.team1 : siege.teams.team2;
      const b = siege.blocks[bn];
      if (!b) continue;
      for (const k of ["roundover_sound_wewon", "roundover_sound_welost"] as const) {
        const v = (b[k] ?? "").trim();
        if (v && !v.startsWith("@") && !resolveAudioKey(v)) {
          issues.push({ code: "E20", severity: "warn", message: `Side ${side} (${bn}): ${k} "${v}" is not in the asset index — pick a scanned file in Scen. config or hand-pack it.` });
        }
      }
    }
  }
  // W108 z-fighting: same-facing coplanar faces with real area overlap shimmer
  // in-game (motion-sickness trigger). Stacked slabs stay quiet (opposite
  // normals); triggers/caulk/system faces never render. Move or delete one
  // of the pair — the overlap rule already blocks new interpenetrations.
  for (const pair of findCoplanarPairs(doc.worldBrushes)) {
    issues.push({ code: "W108", severity: "warn", message: `World brushes #${pair.a} + #${pair.b}: coplanar same-facing faces overlap ~${pair.area}u² near [${pair.at.join(", ")}] — z-fighting shimmer in-game. Move or delete one.` });
  }
  return issues;
}
