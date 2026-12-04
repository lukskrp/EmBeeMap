// Hotkey menu (was a static cheat sheet): every action rebindable, click a row
// and press the new keys. Overrides persist in localStorage; Escape stays fixed
// (losing your cancel key is a trap). Held play keys are polled, not dispatched,
// so they are listed for reference only and can't be rebound.
import { useEffect, useState, type ReactNode } from "react";
import {
  findBindingConflict, getAllBindings, getRotateKey, HELD_KEYS, setBinding, setRotateKey, clearBindings, resetRotateKey,
  SHORTCUTS, type ShortcutId
} from "../lib/hotkeys";

function keycap(binding: { key: string; ctrl: boolean; shift: boolean }): string {
  const k = binding.key.length === 1 ? binding.key.toUpperCase() : binding.key;
  return `${binding.ctrl ? "Ctrl+" : ""}${binding.shift ? "Shift+" : ""}${k}`;
}

export default function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [, setTick] = useState(0);
  const [capturing, setCapturing] = useState<ShortcutId | "rotate" | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const refresh = () => setTick((t) => t + 1);

  useEffect(() => {
    if (!capturing) return;
    const onKey = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === "Escape") { setCapturing(null); setConflict(null); return; } // cancel, don't rebind
      if (["Control", "Shift", "Alt", "Meta"].includes(ev.key)) return; // modifiers alone don't count
      const binding = { key: ev.key.length === 1 ? ev.key.toLowerCase() : ev.key, ctrl: ev.ctrlKey || ev.metaKey, shift: ev.shiftKey };
      if (capturing === "rotate") {
        if (binding.ctrl || binding.shift || binding.key.length !== 1) {
          setConflict("Rotate takes a single plain key (e.g. R).");
          return;
        }
        const clash = findBindingConflict(binding);
        if (clash) {
          const label = SHORTCUTS.find((s) => s.id === clash)?.label ?? clash;
          setConflict(`That key is already ${label} — pick another.`);
          return;
        }
        setRotateKey(binding.key);
        setCapturing(null);
        setConflict(null);
        refresh();
        return;
      }
      const clash = findBindingConflict(binding, capturing);
      if (clash) {
        const label = SHORTCUTS.find((s) => s.id === clash)?.label ?? clash;
        setConflict(`That combo is already ${label} — pick another or reset.`);
        return;
      }
      setBinding(capturing, binding);
      setCapturing(null);
      setConflict(null);
      refresh();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing]);

  const locked = (id: ShortcutId) => id === "escape";
  const row = (
    key: string,
    label: ReactNode,
    hint: string,
    desc: string,
    active: boolean,
    onClick: (() => void) | null,
    overridden?: boolean
  ) => (
    <div key={key} style={{ display: "flex", gap: 10, alignItems: "center", padding: "3px 0", fontSize: 12 }}>
      <code style={{ minWidth: 72, textAlign: "right", color: active ? "#fbbf24" : "#93c5fd" }}>
        {active ? "press keys…" : hint}
      </code>
      <span style={{ flex: 1 }}><b>{label}</b>{overridden ? <span style={{ color: "#fbbf24" }}> ●</span> : null} <span style={{ color: "#9aa" }}>— {desc}</span></span>
      {onClick && <button className="secondary" style={{ fontSize: 11 }} onClick={onClick}>{active ? "cancel" : "rebind"}</button>}
      {!onClick && <span style={{ fontSize: 11, color: "#5b6470" }}>fixed</span>}
    </div>
  );

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={onClose}>
      <div style={{ background: "#1a1e24", border: "1px solid #2a2f37", borderRadius: 10, width: "min(520px, 94vw)", maxHeight: "84vh", overflowY: "auto", padding: "16px 20px" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
          <b>Keyboard shortcuts</b>
          <span style={{ flex: 1 }} />
          <button className="secondary" onClick={() => { clearBindings(); resetRotateKey(); refresh(); }}>Reset all</button>
          <button className="secondary" style={{ marginLeft: 6 }} onClick={onClose}>Close</button>
        </div>
        <div style={{ fontSize: 12, color: "#9aa", marginBottom: 8 }}>
          Shortcuts work whenever the app window has focus and you are not typing in a field.
          Click rebind, then press the new keys. ● marks a custom binding.
        </div>
        {conflict && <div style={{ fontSize: 12, color: "#fbbf24", marginBottom: 8 }}>{conflict}</div>}
        {getAllBindings().map(({ id, bindings, overridden }) => {
          const s = SHORTCUTS.find((x) => x.id === id)!;
          return row(id, s.label, keycap(bindings[0]), s.description, capturing === id, locked(id) ? null : () => { setCapturing(id); setConflict(null); }, overridden);
        })}
        <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5, margin: "10px 0 4px" }}>Placement modifiers</div>
        {row("rotate", "Rotate drop", getRotateKey().toUpperCase(), "Hold + mouse wheel: yaw the armed brick or picked-up copy in 30° steps.", capturing === "rotate", () => { setCapturing("rotate"); setConflict(null); }, getRotateKey() !== "r")}
        <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5, margin: "10px 0 4px" }}>Held play keys (no remap, shown for reference)</div>
        {HELD_KEYS.map((h) => (
          <div key={h.hint} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "3px 0", fontSize: 12 }}>
            <code style={{ minWidth: 72, textAlign: "right", color: "#93c5fd" }}>{h.hint}</code>
            <span style={{ color: "#9aa" }}>{h.description}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
