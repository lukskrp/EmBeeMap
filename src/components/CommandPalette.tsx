// Command palette (Ctrl+K): fuzzy search over actions, navigation, place
// entries, textures, models, and in-map entities. Keyboard-first (↑↓/Enter/
// Esc), mouse-friendly, closes on run. Rendered from App so it works over any
// tab; opened via the palette:open shortcut handled in the viewport.
import { useEffect, useMemo, useRef, useState } from "react";
import { useProject } from "../store";
import { searchPalette, type PaletteCommand } from "../lib/commandPalette";

const GROUP_ORDER = ["Action", "Go to", "Place", "Model", "Texture", "Entity"] as const;

export default function CommandPalette() {
  const setPaletteOpen = useProject((s) => s.setPaletteOpen);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = () => setPaletteOpen(false);

  const results = useMemo(() => searchPalette(query, 50), [query]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Keep the active row visible.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${index}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [index, results]);

  const runAt = (i: number) => {
    const cmd = results[i];
    if (!cmd) return;
    close();
    cmd.run();
  };

  const onKeyDown = (ev: React.KeyboardEvent) => {
    // The global shortcut listener ignores form fields (except Escape), but
    // stop everything here anyway so arrows/enter never leak to the canvas.
    ev.stopPropagation();
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setIndex((v) => Math.min(results.length - 1, v + 1));
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setIndex((v) => Math.max(0, v - 1));
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      runAt(index);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      close();
    }
  };

  let lastGroup: string | null = null;
  const rows: { cmd: PaletteCommand; i: number; header: string | null }[] = [];
  results.forEach((cmd, i) => {
    const header = cmd.group !== lastGroup ? cmd.group : null;
    lastGroup = cmd.group;
    rows.push({ cmd, i, header });
  });
  // Present groups in a stable order regardless of score interleave.
  rows.sort((a, b) => {
    const ga = GROUP_ORDER.indexOf(a.cmd.group as (typeof GROUP_ORDER)[number]);
    const gb = GROUP_ORDER.indexOf(b.cmd.group as (typeof GROUP_ORDER)[number]);
    return ga - gb || a.i - b.i;
  });

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", justifyContent: "center", alignItems: "flex-start", paddingTop: 90, zIndex: 60 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div style={{ width: 560, maxWidth: "92vw", background: "#1e2228", border: "1px solid #3b82f6", borderRadius: 10, overflow: "hidden", boxShadow: "0 12px 48px rgba(0,0,0,.6)" }} onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Type a command, brick, texture, model, or entity…"
          style={{ width: "100%", fontSize: 15, padding: "10px 12px", background: "#14171c", color: "#e5e7eb", border: "none", outline: "none" }}
        />
        <div ref={listRef} style={{ maxHeight: 380, overflowY: "auto", padding: "4px 0 8px" }}>
          {rows.length === 0 && <div style={{ fontSize: 12, color: "#9aa", padding: "8px 12px" }}>No matches.</div>}
          {rows.map(({ cmd, i, header }) => (
            <div key={cmd.id + i}>
              {header && (
                <div style={{ fontSize: 10, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5, padding: "6px 12px 2px" }}>
                  {header}
                </div>
              )}
              <button
                data-idx={i}
                onClick={() => runAt(i)}
                onMouseMove={() => setIndex(i)}
                style={{
                  display: "flex", gap: 8, alignItems: "center", width: "100%", textAlign: "left",
                  fontSize: 13, padding: "5px 12px", background: i === index ? "rgba(59,130,246,.25)" : "transparent",
                  color: "#e5e7eb", border: "none", cursor: "pointer",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cmd.label}</span>
                {cmd.detail && <span style={{ color: "#9aa", fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cmd.detail}</span>}
                {cmd.hint && <span style={{ marginLeft: "auto", color: "#9aa", fontSize: 11, flexShrink: 0 }}>{cmd.hint}</span>}
              </button>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 11, color: "#5b6470", padding: "6px 12px", borderTop: "1px solid #2a2f37" }}>
          ↑↓ navigate · Enter run · Esc close
        </div>
      </div>
    </div>
  );
}
