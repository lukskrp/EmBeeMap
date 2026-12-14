// Command palette model (Ctrl+K): fuzzy search over editor actions, navigation,
// place entries, textures, models, and in-map entities. Action labels, hints,
// and descriptions come from the hotkeys registry so the cheat sheet and the
// palette can't drift apart; only the small run() map below is hand-written.
// (A test asserts every actionable ShortcutId has a run mapping.)
import { useProject } from "../store";
import { SHORTCUTS, type ShortcutId } from "./hotkeys";
import { MUSIC_NEXT_EVENT, MUSIC_TOGGLE_EVENT } from "./audio";
import { BSP_IMPORT_EVENT } from "./bsp";
import { BRICK_DEFS, brickRef } from "./bricks";
import { GLASS_DEFS, glassRef } from "./glass";
import { KIT_DEFS, kitRef } from "./kits";
import { searchTextures, searchModels } from "./assets";
import { modelRef } from "./modelPlace";

export type PaletteGroup = "Action" | "Go to" | "Place" | "Texture" | "Model" | "Entity";

export interface PaletteCommand {
  /** Stable id, e.g. "tool:move" or "place:brick:floor". */
  id: string;
  group: PaletteGroup;
  label: string;
  /** Hotkey cap or count detail, shown right-aligned. */
  hint?: string;
  /** Secondary line (sizes, shaders, targetnames). */
  detail?: string;
  /** Extra haystack for fuzzy matching (ids, categories, paths). */
  keywords?: string;
  run: () => void;
}

/** Subsequence fuzzy score: -1 = no match, higher = better. */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase();
  if (!q) return 0;
  let score = 0;
  let ti = 0;
  let consec = 0;
  for (const ch of q) {
    const idx = t.indexOf(ch, ti);
    if (idx === -1) return -1;
    if (idx === ti) {
      score += 10 + consec * 4;
      consec += 1;
    } else {
      if (idx === 0 || /[\s_\-/:]/.test(t[idx - 1])) score += 6; // word-boundary bonus
      else score += 1;
      consec = 0;
    }
    ti = idx + 1;
  }
  return score - t.length * 0.01; // prefer shorter labels on ties
}

function notPlaying(): boolean {
  return !useProject.getState().sim.playing;
}

function toast(text: string): void {
  useProject.getState().showToast(text);
}

/** Shortcut actions with hand-written run() bodies; labels/hints come from the registry. */
const ACTION_RUNS: Partial<Record<ShortcutId, () => void>> = {
  "tool:select": () => { if (notPlaying()) useProject.getState().setTool("select"); },
  "tool:move": () => { if (notPlaying()) useProject.getState().setTool("move"); },
  "tool:box": () => { if (notPlaying()) useProject.getState().setTool("box"); },
  "tool:face": () => { if (notPlaying()) useProject.getState().setTool("face"); },
  "tool:copy": () => {
    const st = useProject.getState();
    if (!st.sim.playing && !st.armCopy()) toast("Select something first — click, Ctrl+click");
  },
  "tool:terraform": () => { if (notPlaying()) useProject.getState().setTool("terraform"); },
  "tool:waypoint": () => { if (notPlaying()) useProject.getState().setTool("waypoint"); },
  "box:toggleMode": () => {
    const st = useProject.getState();
    if (st.sim.playing) return;
    const next = st.boxMode === "build" ? "cut" : "build";
    st.setBoxMode(next);
    if (next === "cut") st.setTool("box");
  },
  "cut:toggleSide": () => {
    const st = useProject.getState();
    if (st.sim.playing) return;
    const next = st.cutMode === "in" ? "out" : "in";
    st.setCutMode(next);
  },
  "selection:delete": () => {
    const st = useProject.getState();
    if (st.sim.playing) return;
    if (st.selectedIds.length) for (const id of [...st.selectedIds]) st.deleteEntity(id);
    if (st.selectedWorld.length) {
      for (const i of [...st.selectedWorld].sort((a, b) => b - a)) st.deleteWorldBrush(i);
    }
  },
  "selection:group": () => {
    const st = useProject.getState();
    if (!st.sim.playing && st.selectedIds.length >= 2) {
      const id = st.createGroup();
      if (id) st.selectGroup(id);
    } else toast("Select 2+ entities to group");
  },
  "selection:mirrorX": () => { if (notPlaying()) useProject.getState().mirrorSelection("x"); },
  "selection:mirrorY": () => { if (notPlaying()) useProject.getState().mirrorSelection("y"); },
  "sim:pauseToggle": () => {
    const st = useProject.getState();
    if (!st.sim.playing) return;
    st.sim.paused ? st.simResume() : st.simPause();
  },
  "edit:undo": () => useProject.getState().undo(),
  "edit:redo": () => useProject.getState().redo(),
  "place:allowOverlap": () => {
    const st = useProject.getState();
    if (st.sim.playing) return;
    st.setAllowOverlap(!st.allowOverlap);
  },
  "place:faceSnap": () => {
    const st = useProject.getState();
    if (st.sim.playing) return;
    st.setFaceSnap(!st.faceSnap);
  },
  "place:repeatLast": () => { if (notPlaying()) useProject.getState().repeatLastDrop(); },
  "music:toggle": () => window.dispatchEvent(new Event(MUSIC_TOGGLE_EVENT)),
  "music:next": () => window.dispatchEvent(new Event(MUSIC_NEXT_EVENT)),
  "bookmark:save": () => { if (notPlaying()) useProject.getState().saveCameraBookmark(); },
  "bookmark:gotoNext": () => { if (notPlaying()) useProject.getState().cycleCameraBookmark(); },
  "view:xray": () => { if (notPlaying()) useProject.getState().setXray(!useProject.getState().xray); },
  "edit:moveBy": () => {
    if (!notPlaying()) return;
    const st = useProject.getState();
    if (st.selectedIds.length === 0 && st.selectedWorld.length === 0) {
      st.showToast("Select something first — click, Ctrl+click");
      return;
    }
    st.setMoveDialogOpen(true);
  },
};

/** ShortcutIds that intentionally have no palette action. */
const ACTION_EXCLUDED: ShortcutId[] = ["escape", "palette:open"];

/** All registry actions runnable from the palette. */
export /** View actions with no hotkey binding (palette + Layers tab only). */
const EXTRA_ACTIONS: PaletteCommand[] = [
  {
    id: "view:planInset", group: "Action", label: "Toggle plan inset", detail: "top-down viewport corner",
    run: () => { const s = useProject.getState(); if (!s.sim.playing) s.setPlanInset(!s.planInset); },
  },
  {
    id: "view:sketch", group: "Action", label: "Toggle sketch view", detail: "architect diagram: paper fills, ink edges",
    keywords: "sketch architect diagram rooms layout",
    run: () => { const s = useProject.getState(); if (!s.sim.playing) s.setSketch(!s.sketch); },
  },
  {
    id: "bsp:import", group: "Action", label: "Import .bsp…", detail: "decompile a compiled map via q3map2, open as project",
    keywords: "bsp decompile convert import compiled map",
    run: () => { if (!useProject.getState().sim.playing) window.dispatchEvent(new Event(BSP_IMPORT_EVENT)); },
  },
];

export function actionCommands(): PaletteCommand[] {
  return SHORTCUTS.filter((s) => !ACTION_EXCLUDED.includes(s.id)).map((s) => ({
    id: s.id,
    group: "Action",
    label: s.label,
    hint: s.hint,
    keywords: s.id,
    run: ACTION_RUNS[s.id] ?? (() => toast(`${s.label} — no palette action yet`)),
  }));
}

/** Ids the registry declares but the palette cannot run (test keeps this honest). */
export function actionlessIds(): ShortcutId[] {
  return SHORTCUTS.filter((s) => !ACTION_EXCLUDED.includes(s.id) && !(s.id in ACTION_RUNS)).map((s) => s.id);
}

const NAV: { id: string; label: string; detail: string; run: () => void }[] = [
  { id: "go:place", label: "Go to Place tab", detail: "toolbox", run: () => useProject.getState().setAsideTab("place") },  { id: "go:textures", label: "Go to Textures tab", detail: "paint buckets", run: () => useProject.getState().setAsideTab("textures") },
  { id: "go:inspector", label: "Go to Inspector tab", detail: "entity keys", run: () => useProject.getState().setAsideTab("inspector") },
  { id: "go:layers", label: "Go to Layers tab", detail: "visibility", run: () => useProject.getState().setAsideTab("layers") },
  { id: "go:pack", label: "Go to Pack tab", detail: "ship the .pk3", run: () => useProject.getState().setAsideTab("pack") },
  { id: "go:scenario", label: "Go to Scen. config tab", detail: "round titles + music", run: () => useProject.getState().setAsideTab("scenario") },
  { id: "go:reference", label: "Go to Reference tab", detail: "overlay image + camera bookmarks", run: () => useProject.getState().setAsideTab("reference") },
  { id: "go:issues", label: "Go to Issues (console)", detail: "validation", run: () => { const s = useProject.getState(); s.setDrawerTab("console"); s.setDrawerOpen(true); } },
  { id: "go:checklist", label: "Go to Workflow checklist", detail: "ten gates", run: () => { const s = useProject.getState(); s.setDrawerTab("checklist"); s.setDrawerOpen(true); } },
  { id: "go:graph", label: "Go to Event graph", detail: "fly to nodes", run: () => { const s = useProject.getState(); s.setDrawerTab("graph"); s.setDrawerOpen(true); } },
];

function armPlace(ref: string): void {
  if (notPlaying()) useProject.getState().armPlacement(ref);
}

export function placeMatches(q: string, limit = 24): PaletteCommand[] {
  const out: { cmd: PaletteCommand; hay: string }[] = [];
  for (const b of BRICK_DEFS) {
    out.push({
      cmd: { id: `place:brick:${b.id}`, group: "Place", label: `${b.label} (brick)`, detail: `${b.size.join("×")} · ${b.description}`, run: () => armPlace(brickRef(b.id)) },
      hay: `${b.label} ${b.id} brick ${b.description} ${b.group}`,
    });
  }
  for (const g of GLASS_DEFS) {
    out.push({
      cmd: { id: `place:glass:${g.id}`, group: "Place", label: `${g.label} (glass)`, detail: `${g.size.join("×")} · ${g.classname}`, run: () => armPlace(glassRef(g.id)) },
      hay: `${g.label} ${g.id} glass ${g.classname} ${g.description}`,
    });
  }
  for (const k of KIT_DEFS) {
    out.push({
      cmd: { id: `place:kit:${k.id}`, group: "Place", label: `${k.label} (kit)`, detail: k.description, run: () => armPlace(kitRef(k.id)) },
      hay: `${k.label} ${k.id} kit objective ${k.description}`,
    });
  }
  for (const m of modelMatches(q || "models", 40)) {
    out.push({ cmd: m, hay: `${m.label} ${m.id} model` });
  }
  return rank(out, q, limit);
}

export function modelMatches(q: string, limit = 24): PaletteCommand[] {
  const out = searchModels(q || "models", 40).map((m) => ({
    cmd: {
      id: `place:model:${m.key}`, group: "Model" as const,
      label: `${m.key.split("/").pop()} (model)`, detail: `${m.format} · ${m.refs[0]?.pk3 ?? ""}`,
      run: () => armPlace(modelRef(m.key)),
    },
    hay: `${m.key} ${m.format} model`,
  }));
  return rank(out, q, limit);
}

export function textureMatches(q: string, limit = 12): PaletteCommand[] {
  const out = searchTextures(q, 100).slice(0, limit).map((h) => ({
    cmd: {
      id: `texture:${h.key}`, group: "Texture" as const, label: h.key,
      detail: h.shader ? "shader" : `${h.refs.length} file${h.refs.length === 1 ? "" : "s"}`,
      run: () => {
        const s = useProject.getState();
        if (notPlaying()) { s.setPaintTexture(h.key); s.setTool("face"); }
      },
    },
    hay: h.key,
  }));
  return rank(out, q, limit);
}

export function entityMatches(q: string, limit = 12): PaletteCommand[] {
  const st = useProject.getState();
  const qq = q.trim().toLowerCase();
  const list = st.mapDoc.entities
    .filter((e) => !qq || e.classname.toLowerCase().includes(qq) || e.id.toLowerCase().includes(qq) || (e.fields["targetname"] ?? "").toLowerCase().includes(qq))
    .slice(0, limit)
    .map((e) => ({
      cmd: {
        id: `goto:entity:${e.id}`, group: "Entity" as const,
        label: `${e.classname} · ${e.id}`,
        detail: e.fields["targetname"] ? `targetname ${e.fields["targetname"]}` : "",
        run: () => {
          const s = useProject.getState();
          s.selectMultiple([e.id]);
          s.setAsideTab("inspector");
          if (e.origin) s.requestCameraJump(e.origin);
        },
      },
      hay: `${e.classname} ${e.id} ${e.fields["targetname"] ?? ""}`,
    }));
  return rank(list.map((x) => ({ cmd: x.cmd, hay: x.hay })), q, limit);
}

function rank(items: { cmd: PaletteCommand; hay: string }[], q: string, limit: number): PaletteCommand[] {
  const qq = q.trim();
  if (!qq) return items.slice(0, limit).map((x) => x.cmd);
  return items
    .map((x) => ({ cmd: x.cmd, score: fuzzyScore(qq, x.cmd.label + " " + x.hay) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.cmd);
}

/** Full palette search: actions + navigation + place + textures (+entities when the query looks like one). */
export function searchPalette(q: string, limit = 50): PaletteCommand[] {
  const qq = q.trim();
  const staticCmds: PaletteCommand[] = [
    ...actionCommands(),
    ...EXTRA_ACTIONS,
    ...NAV.map((n) => ({ id: n.id, group: "Go to" as const, label: n.label, detail: n.detail, keywords: n.id, run: n.run })),
  ];
  const stat = rank(staticCmds.map((cmd) => ({ cmd, hay: `${cmd.label} ${cmd.keywords ?? ""} ${cmd.detail ?? ""}` })), qq, limit);
  if (stat.length >= limit) return stat.slice(0, limit);
  const rest = limit - stat.length;
  const place = placeMatches(qq, Math.min(16, rest));
  const tex = textureMatches(qq || "textures/", Math.min(10, Math.max(0, rest - place.length)));
  const ents = entityMatches(qq, Math.min(8, Math.max(0, rest - place.length - tex.length)));
  return [...stat, ...place, ...tex, ...ents].slice(0, limit);
}
