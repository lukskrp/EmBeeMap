// Focused hotkey system (Phase 6): one registry, one listener, in-window scope.
// Shortcuts fire only when the app window has focus and the user is NOT typing
// in a form field (the long-standing isTyping guard, kept — not replaced).
// Held movement keys (WASD…) are polled by the play loop, not dispatched here;
// they are listed for the cheat sheet only. Bindings are user-overridable via
// the hotkey menu (? dialog) and persist in localStorage.
import { useEffect, useRef } from "react";

export type ShortcutId =
  | "tool:select"
  | "tool:move"
  | "tool:box"
  | "tool:face"
  | "tool:copy"
  | "tool:terraform"
  | "tool:waypoint"
  | "box:toggleMode"
  | "cut:toggleSide"
  | "selection:delete"
  | "selection:group"
  | "sim:pauseToggle"
  | "edit:undo"
  | "edit:redo"
  | "place:allowOverlap"
  | "place:faceSnap"
  | "place:repeatLast"
  | "selection:mirrorX"
  | "selection:mirrorY"
  | "view:xray"
  | "edit:moveBy"
  | "music:toggle"
  | "music:next"
  | "bookmark:save"
  | "bookmark:gotoNext"
  | "palette:open"
  | "escape";

export interface KeyBinding {
  /** KeyboardEvent.key (single chars compare case-insensitively). */
  key: string;
  ctrl: boolean;
  shift: boolean;
  /**
   * When false, modifiers are ignored (bare key always wins) — preserves the
   * historical behavior of tool keys, pause, and Escape.
   */
  strict: boolean;
}

export interface ShortcutDef {
  id: ShortcutId;
  /** Human label for the cheat sheet / hotkey menu. */
  label: string;
  /** Keycap text for tooltips when unmodified, e.g. "1", "Ctrl+G", "Del", "P", "Esc". */
  hint: string;
  description: string;
  /** Factory defaults; overridden per action via the hotkey menu. */
  defaults: KeyBinding[];
}

export const SHORTCUTS: ShortcutDef[] = [
  { id: "tool:select", label: "Select tool", hint: "1", description: "Click to select for inspection. Never moves anything.", defaults: [{ key: "1", ctrl: false, shift: false, strict: false }] },
  { id: "tool:move", label: "Move tool", hint: "V", description: "Gizmo-drag the selection with grid snap.", defaults: [{ key: "v", ctrl: false, shift: false, strict: false }] },
  { id: "tool:box", label: "Box paint tool", hint: "2", description: "Drag out world brushes on the grid.", defaults: [{ key: "2", ctrl: false, shift: false, strict: false }] },
  { id: "tool:face", label: "Face paint tool", hint: "3", description: "Click faces to paint the armed texture.", defaults: [{ key: "3", ctrl: false, shift: false, strict: false }] },
  { id: "tool:copy", label: "Copy (stamp) tool", hint: "C", description: "Pick up the selection; every click stamps a clone. Esc puts it down.", defaults: [{ key: "c", ctrl: false, shift: false, strict: false }] },
  { id: "tool:terraform", label: "Terraform tool", hint: "4", description: "Raise, lower, smooth, flatten, or slope ground-slab tops into terrain.", defaults: [{ key: "4", ctrl: false, shift: false, strict: false }] },
  { id: "tool:waypoint", label: "Waypoint tool", hint: "W", description: "Drop, drag, and link bot-route waypoints.", defaults: [{ key: "w", ctrl: false, shift: false, strict: false }] },
  { id: "box:toggleMode", label: "Box Build/Cut toggle", hint: "X", description: "Box tool: switch between Build blocks and rectangle Cut.", defaults: [{ key: "x", ctrl: false, shift: false, strict: false }] },
  { id: "cut:toggleSide", label: "Cut In/Out toggle", hint: "T", description: "Cut rect: In keeps only the rect, Out removes it.", defaults: [{ key: "t", ctrl: false, shift: false, strict: false }] },
  { id: "selection:delete", label: "Delete selection", hint: "Del", description: "Deletes every selected entity.", defaults: [{ key: "Delete", ctrl: false, shift: false, strict: true }, { key: "Backspace", ctrl: false, shift: false, strict: true }] },
  { id: "selection:group", label: "Group selection", hint: "Ctrl+G", description: "Groups 2+ selected entities (move together).", defaults: [{ key: "g", ctrl: true, shift: false, strict: true }] },
  { id: "sim:pauseToggle", label: "Pause / resume sim", hint: "P", description: "Freezes play to tweak the map, resumes intact.", defaults: [{ key: "p", ctrl: false, shift: false, strict: false }] },
  { id: "edit:undo", label: "Undo edit", hint: "Ctrl+Z", description: "Steps back through map edits (typing bursts collapse to one step).", defaults: [{ key: "z", ctrl: true, shift: false, strict: true }] },
  { id: "edit:redo", label: "Redo edit", hint: "Ctrl+Shift+Z", description: "Re-applies an undone edit. Any new edit clears the redo stack.", defaults: [{ key: "y", ctrl: true, shift: false, strict: true }, { key: "z", ctrl: true, shift: true, strict: true }] },
  { id: "place:allowOverlap", label: "Toggle Allow overlaps", hint: "O", description: "Lets new drops interpenetrate existing solids (default off: drops snap flush, overlaps block).", defaults: [{ key: "o", ctrl: false, shift: false, strict: false }] },
  { id: "place:faceSnap", label: "Toggle Face snap", hint: "F", description: "Drops starting on a face seat flush against it (default on: side faces dock, off: center on hit).", defaults: [{ key: "f", ctrl: false, shift: false, strict: false }] },
  { id: "place:repeatLast", label: "Repeat last drop", hint: "D", description: "Re-arms whatever landed last, with its texture.", defaults: [{ key: "d", ctrl: false, shift: false, strict: false }] },
  { id: "view:xray", label: "X-ray (see through world)", hint: "H", description: "World brushes go translucent so entity markers read through.", defaults: [{ key: "h", ctrl: false, shift: false, strict: false }] },
  { id: "edit:moveBy", label: "Move selection by…", hint: "N", description: "Type exact dx/dy/dz offsets for the current selection.", defaults: [{ key: "n", ctrl: false, shift: false, strict: false }] },
  { id: "selection:mirrorX", label: "Mirror-copy selection across X", hint: "M", description: "Duplicates the selection mirrored across its X center (fresh ids, remapped links).", defaults: [{ key: "m", ctrl: false, shift: false, strict: false }] },
  { id: "selection:mirrorY", label: "Mirror-copy selection across Y", hint: "Shift+M", description: "Duplicates the selection mirrored across its Y center.", defaults: [{ key: "m", ctrl: false, shift: true, strict: true }] },
  { id: "view:xray", label: "X-ray (see through world)", hint: "H", description: "World brushes go translucent so entity markers read through.", defaults: [{ key: "h", ctrl: false, shift: false, strict: false }] },
  { id: "edit:moveBy", label: "Move selection by…", hint: "N", description: "Type exact dx/dy/dz offsets for the current selection.", defaults: [{ key: "n", ctrl: false, shift: false, strict: false }] },
  { id: "music:toggle", label: "Music: play/stop", hint: "J", description: "Plays or pauses the map's own scenario track (header player).", defaults: [{ key: "j", ctrl: false, shift: false, strict: false }] },
  { id: "music:next", label: "Music: next track", hint: "Shift+J", description: "Advances the header player to the next set scenario track.", defaults: [{ key: "j", ctrl: false, shift: true, strict: true }] },
  // Shift+B first: non-strict B matches Shift+B too, and the first handler wins
  // (same ordering rule as music next-before-toggle). Bookmarks persist in
  // MapDoc so sketch + playtest reuse the same framing.
  { id: "bookmark:gotoNext", label: "Camera: next bookmark", hint: "Shift+B", description: "Fly the camera to the next saved bookmark, in order.", defaults: [{ key: "b", ctrl: false, shift: true, strict: true }] },
  { id: "bookmark:save", label: "Camera: save bookmark", hint: "B", description: "Save the current camera as a bookmark (auto-named View N).", defaults: [{ key: "b", ctrl: false, shift: false, strict: false }] },
  { id: "palette:open", label: "Command palette", hint: "Ctrl+K", description: "Fuzzy-search every action, tab, place entry, texture, model, and entity.", defaults: [{ key: "k", ctrl: true, shift: false, strict: true }] },
  { id: "escape", label: "Cancel / exit", hint: "Esc", description: "Closes menu, cancels drag/armed tool, clears selection — or exits play.", defaults: [{ key: "Escape", ctrl: false, shift: false, strict: false }] },
];

/** Cheat-sheet rows for held (polled, not dispatched) play keys. */
export const HELD_KEYS: { hint: string; description: string }[] = [
  { hint: "W A S D", description: "Fly (camera-relative)." },
  { hint: "Q / C", description: "Fly down." },
  { hint: "E / Space", description: "Fly up — or hold to hack inside a USE trigger." },
  { hint: "Shift", description: "Sprint." },
  { hint: "Arrow keys", description: "Pan across the map (editor, Shift = fast)." },
];

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** Pure matcher — every shortcut decision lives here (unit-tested). */
export function matchesAction(id: ShortcutId, ev: KeyLike): boolean {
  const bindings = getBindings(id);
  return bindings.some((b) => {
    const keyOk = b.key.length === 1 && ev.key.length === 1
      ? ev.key.toLowerCase() === b.key.toLowerCase()
      : ev.key === b.key;
    if (!keyOk) return false;
    if (!b.strict) return true;
    return (ev.ctrlKey || ev.metaKey) === b.ctrl && ev.shiftKey === b.shift;
  });
}

const OVERRIDE_KEY = "emmeemap.hotkeys";
const ROTATE_KEY = "emmeemap.hotkeys.rotate";

/** Stored binding (strictness comes from the factory defaults, never the file). */
export interface StoredBinding { key: string; ctrl: boolean; shift: boolean }

// localStorage with an in-memory mirror: headless/node has no storage file,
// private mode throws — in both cases the mirror keeps the session working.
const memMirror = new Map<string, string>();
function lsGet(k: string): string | null {
  try {
    const v = localStorage.getItem(k);
    if (v !== null) return v;
  } catch { /* fall through to the mirror */ }
  return memMirror.get(k) ?? null;
}
function lsSet(k: string, v: string): void {
  try { localStorage.setItem(k, v); } catch { /* mirror still takes it */ }
  memMirror.set(k, v);
}
function lsDel(k: string): void {
  try { localStorage.removeItem(k); } catch { /* ignore */ }
  memMirror.delete(k);
}

function readOverrides(): Partial<Record<ShortcutId, StoredBinding>> {
  const raw = lsGet(OVERRIDE_KEY);
  if (!raw) return {};
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<Record<ShortcutId, StoredBinding>> = {};
    for (const s of SHORTCUTS) {
      const v = p[s.id] as { key?: unknown; ctrl?: unknown; shift?: unknown } | undefined;
      if (v && typeof v.key === "string" && v.key.length > 0) {
        out[s.id] = { key: v.key, ctrl: v.ctrl === true, shift: v.shift === true };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Effective bindings: the user's override, else the factory defaults. */
export function getBindings(id: ShortcutId): KeyBinding[] {
  const over = readOverrides()[id];
  if (over) {
    const def = SHORTCUTS.find((s) => s.id === id)!;
    return [{ ...over, strict: def.defaults[0]?.strict ?? true }];
  }
  return SHORTCUTS.find((s) => s.id === id)!.defaults;
}

/** Effective bindings for every action (for the menu). */
export function getAllBindings(): { id: ShortcutId; bindings: KeyBinding[]; overridden: boolean }[] {
  const over = readOverrides();
  return SHORTCUTS.map((s) => ({
    id: s.id,
    bindings: over[s.id] ? [{ ...over[s.id]!, strict: s.defaults[0]?.strict ?? true }] : s.defaults,
    overridden: !!over[s.id]
  }));
}

export function setBinding(id: ShortcutId, binding: StoredBinding): void {
  const over = readOverrides();
  over[id] = binding;
  lsSet(OVERRIDE_KEY, JSON.stringify(over));
}

export function clearBindings(): void {
  lsDel(OVERRIDE_KEY);
}

/** Find the action (if any) already using this exact key+mods. */
export function findBindingConflict(binding: { key: string; ctrl: boolean; shift: boolean }, except?: ShortcutId): ShortcutId | null {
  const norm = (k: string) => (k.length === 1 ? k.toLowerCase() : k);
  for (const { id, bindings } of getAllBindings()) {
    if (id === except) continue;
    if (bindings.some((b) => norm(b.key) === norm(binding.key) && !!b.ctrl === !!binding.ctrl && !!b.shift === !!binding.shift)) {
      return id;
    }
  }
  return null;
}

/** Placement rotate modifier (hold + wheel). Rebindable; defaults to R. */
export function getRotateKey(): string {
  const v = lsGet(ROTATE_KEY);
  if (v && v.length === 1) return v.toLowerCase();
  return "r";
}

export function setRotateKey(key: string): void {
  if (key && key.length === 1) lsSet(ROTATE_KEY, key.toLowerCase());
}

export function resetRotateKey(): void {
  lsDel(ROTATE_KEY);
}

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
}

/**
 * Single window keydown listener for editor shortcuts. Handlers are ref-mirrored
 * (always fresh, listener registered once). Guard order: typing → window focus →
 * first matching action wins (object insertion order).
 */
export function useHotkeys(handlers: Partial<Record<ShortcutId, (ev: KeyboardEvent) => void>>) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      // Escape is universal cancel (menus, armed tools, selection): it fires
      // even from form fields. All other shortcuts stay typing-guarded so
      // search boxes and dialogs keep their keys. (Capture-phase rebind in
      // the shortcuts dialog stopPropagation()s first, so it still wins.)
      if (isTypingTarget(ev.target) && ev.key !== "Escape") return;
      if (typeof document !== "undefined" && !document.hasFocus()) return;
      const h = ref.current;
      for (const id of Object.keys(h) as ShortcutId[]) {
        const fn = h[id];
        if (fn && matchesAction(id, ev)) { fn(ev); return; }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
