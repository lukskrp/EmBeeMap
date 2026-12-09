import { describe, expect, it } from "vitest";
import { HELD_KEYS, matchesAction, SHORTCUTS, clearBindings, findBindingConflict, getBindings, getRotateKey, resetRotateKey, setBinding, setRotateKey, type KeyLike, type ShortcutId } from "../hotkeys";

const k = (key: string, ctrl = false, shift = false): KeyLike => ({ key, ctrlKey: ctrl, metaKey: false, shiftKey: shift });

describe("hotkey registry", () => {
  it("matches the documented default set", () => {
    expect(matchesAction("tool:select", k("1"))).toBe(true);
    expect(matchesAction("tool:move", k("v"))).toBe(true);
    expect(matchesAction("tool:move", k("V"))).toBe(true);
    expect(matchesAction("tool:move", k("1"))).toBe(false);
    expect(matchesAction("tool:box", k("2"))).toBe(true);
    expect(matchesAction("tool:face", k("3"))).toBe(true);
    expect(matchesAction("tool:copy", k("c"))).toBe(true);
    expect(matchesAction("tool:copy", k("C"))).toBe(true);
    expect(matchesAction("tool:copy", k("c", true))).toBe(true); // modifiers don't block
    expect(matchesAction("tool:copy", k("1"))).toBe(false);
    expect(matchesAction("tool:select", k("2"))).toBe(false);
    expect(matchesAction("selection:delete", k("Delete"))).toBe(true);
    expect(matchesAction("selection:delete", k("Backspace"))).toBe(true);
    expect(matchesAction("selection:delete", k("d"))).toBe(false);
    expect(matchesAction("selection:group", k("g", true))).toBe(true);
    expect(matchesAction("selection:group", k("G", true))).toBe(true);
    expect(matchesAction("selection:group", k("g"))).toBe(false); // bare G does nothing
    expect(matchesAction("sim:pauseToggle", k("p"))).toBe(true);
    expect(matchesAction("sim:pauseToggle", k("P"))).toBe(true);
    expect(matchesAction("sim:pauseToggle", k("p", true))).toBe(true); // modifiers don't block
    expect(matchesAction("edit:undo", k("z", true))).toBe(true);
    expect(matchesAction("place:repeatLast", k("d"))).toBe(true);
    expect(matchesAction("place:repeatLast", k("D"))).toBe(true);
    expect(matchesAction("selection:mirrorX", k("m"))).toBe(true);
    expect(matchesAction("selection:mirrorX", k("m", false, true))).toBe(true); // non-strict: shift ignored
    expect(matchesAction("selection:mirrorY", k("m", false, true))).toBe(true);
    expect(matchesAction("selection:mirrorY", k("m"))).toBe(false); // bare M is the X mirror
    expect(matchesAction("edit:undo", k("Z", true))).toBe(true);
    expect(matchesAction("edit:undo", k("z", true, true))).toBe(false); // that's redo
    expect(matchesAction("edit:undo", k("z"))).toBe(false); // no modifier, no undo
    expect(matchesAction("edit:redo", k("z", true, true))).toBe(true);
    expect(matchesAction("edit:redo", k("y", true))).toBe(true);
    expect(matchesAction("edit:redo", k("y"))).toBe(false);
    expect(matchesAction("escape", k("Escape"))).toBe(true);
    expect(matchesAction("escape", k("Esc"))).toBe(false);
  });

  it("documents every shortcut with a label, keycap hint, and defaults", () => {
    const ids = new Set<ShortcutId>(SHORTCUTS.map((s) => s.id));
    expect(ids).toEqual(new Set<ShortcutId>([
      "tool:select", "tool:move", "tool:box", "tool:face", "tool:copy", "tool:terraform", "tool:waypoint",
      "box:toggleMode", "cut:toggleSide",
      "selection:delete", "selection:group", "selection:mirrorX", "selection:mirrorY",
      "sim:pauseToggle", "edit:undo", "edit:redo", "place:allowOverlap", "place:faceSnap", "place:repeatLast",
      "view:xray", "edit:moveBy", "music:toggle", "music:next",
      "bookmark:save", "bookmark:gotoNext", "palette:open", "escape"
    ]));
    for (const s of SHORTCUTS) {
      expect(s.label.length).toBeGreaterThan(0);
      expect(s.hint.length).toBeGreaterThan(0);
      expect(s.description.length).toBeGreaterThan(0);
      expect(s.defaults.length).toBeGreaterThan(0);
    }
    expect(HELD_KEYS.length).toBeGreaterThan(0);
    expect(getRotateKey()).toBe("r");
  });

  it("binds the overlap toggle to O", () => {    expect(matchesAction("place:allowOverlap", k("o"))).toBe(true);
    expect(matchesAction("place:allowOverlap", k("O"))).toBe(true);
    expect(matchesAction("place:allowOverlap", k("o", true))).toBe(true); // non-strict: modifiers ignored
    expect(matchesAction("place:allowOverlap", k("p"))).toBe(false);
    expect(matchesAction("place:faceSnap", k("f"))).toBe(true);
    expect(matchesAction("place:faceSnap", k("F"))).toBe(true);
    expect(matchesAction("place:faceSnap", k("o"))).toBe(false);
    expect(matchesAction("view:xray", k("h"))).toBe(true);
    expect(matchesAction("view:xray", k("H"))).toBe(true);
    expect(matchesAction("edit:moveBy", k("n"))).toBe(true);
    expect(matchesAction("edit:moveBy", k("N"))).toBe(true);
    expect(matchesAction("edit:moveBy", k("m"))).toBe(false);
  });

  it("binds music play/stop to J and next to Shift+J", () => {
    expect(matchesAction("music:toggle", k("j"))).toBe(true);
    expect(matchesAction("music:toggle", k("J"))).toBe(true);
    expect(matchesAction("music:toggle", k("j", false, true))).toBe(true); // non-strict: shift ignored (next is listed first)
    expect(matchesAction("music:next", k("j", false, true))).toBe(true);
    expect(matchesAction("music:next", k("j"))).toBe(false); // bare J is play/stop
    expect(matchesAction("music:toggle", k("m"))).toBe(false);
    expect(matchesAction("tool:copy", k("j"))).toBe(false); // J is free of collisions
  });

  it("binds the waypoint tool to W", () => {
    expect(matchesAction("tool:waypoint", k("w"))).toBe(true);
    expect(matchesAction("tool:waypoint", k("W"))).toBe(true);
    expect(matchesAction("tool:waypoint", k("1"))).toBe(false);
  });

  it("binds bookmark save to B and next to Shift+B", () => {
    expect(matchesAction("bookmark:save", k("b"))).toBe(true);
    expect(matchesAction("bookmark:save", k("B"))).toBe(true);
    expect(matchesAction("bookmark:save", k("b", false, true))).toBe(true); // non-strict: shift ignored (goto is listed first)
    expect(matchesAction("bookmark:gotoNext", k("b", false, true))).toBe(true);
    expect(matchesAction("bookmark:gotoNext", k("b"))).toBe(false); // bare B is save
    expect(matchesAction("bookmark:save", k("m"))).toBe(false);
    expect(matchesAction("tool:copy", k("b"))).toBe(false); // B is free of collisions
  });

  it("overrides, conflicts, and resets round-trip", () => {
    clearBindings();
    expect(getBindings("tool:copy").map((b) => b.key)).toEqual(["c"]);
    setBinding("tool:copy", { key: "u", ctrl: false, shift: false });
    expect(matchesAction("tool:copy", k("u"))).toBe(true);
    expect(matchesAction("tool:copy", k("c"))).toBe(false);
    // u is now taken: conflicts are found, self excluded
    expect(findBindingConflict({ key: "u", ctrl: false, shift: false })).toBe("tool:copy");
    expect(findBindingConflict({ key: "u", ctrl: false, shift: false }, "tool:copy")).not.toBe("tool:copy");
    // modifiers matter only where the factory binding is strict
    setBinding("tool:move", { key: "v", ctrl: true, shift: false });
    expect(matchesAction("tool:move", k("v", true))).toBe(true);
    expect(matchesAction("tool:move", k("V"))).toBe(true); // tools ignore modifiers
    clearBindings();
    expect(matchesAction("tool:copy", k("c"))).toBe(true);
    expect(findBindingConflict({ key: "u", ctrl: false, shift: false })).toBeNull();
  });

  it("rotate modifier defaults to R and accepts single plain keys", () => {
    expect(getRotateKey()).toBe("r");
    setRotateKey("T");
    expect(getRotateKey()).toBe("t");
    resetRotateKey();
    expect(getRotateKey()).toBe("r");
  });
});
