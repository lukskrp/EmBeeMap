// Scenario audio picker: type a path or browse the indexed music/sound
// files, audition with preview, clear, and toggle .pk3 packing per track.
// Mirrors the Place-panel imported-models pattern (search + pack toggle).
import { useEffect, useMemo, useRef, useState } from "react";
import { useProject } from "../store";
import { assetIndex, getAudioUrl, searchAudio } from "../lib/assets";

export default function AudioPicker({
  label,
  value,
  onPick,
  onClear,
  hint,
}: {
  label: string;
  value: string;
  onPick: (path: string) => void;
  onClear: () => void;
  hint?: string;
}) {
  const assetVersion = useProject((s) => s.assetVersion);
  const audioPack = useProject((s) => s.audioPack);
  const setAudioPack = useProject((s) => s.setAudioPack);
  const [query, setQuery] = useState("");
  const [previewing, setPreviewing] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { try { player.current?.pause(); } catch { /* noop */ } }, []);

  const indexed = useMemo(() => {
    void assetVersion;
    return Object.keys(assetIndex.audio).length;
  }, [assetVersion]);

  const hits = useMemo(() => {
    void assetVersion;
    return searchAudio(query, 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, assetVersion]);

  const togglePreview = async (key: string) => {
    if (previewing === key) {
      try { player.current?.pause(); } catch { /* noop */ }
      setPreviewing(null);
      return;
    }
    try { player.current?.pause(); } catch { /* noop */ }
    const url = await getAudioUrl(key);
    if (!url) return;
    if (!player.current) player.current = new Audio();
    player.current.src = url;
    player.current.onended = () => setPreviewing(null);
    try {
      await player.current.play();
      setPreviewing(key);
    } catch {
      setPreviewing(null);
    }
  };

  const packOn = audioPack[value.trim()] !== false;

  return (
    <div style={{ marginBottom: 8 }}>
      <label>{label}
        <span style={{ display: "flex", gap: 4 }}>
          <input
            value={value}
            placeholder="music/mus_win.mp3"
            title={hint ?? "engine audio path (music/ or sound/); browse below or type it"}
            onChange={(e) => onPick(e.target.value)}
            style={{ flex: 1 }}
          />
          {value.trim() && (
            <button className="secondary" style={{ fontSize: 11, flexShrink: 0 }} title="clear (unset)" onClick={onClear}>×</button>
          )}
        </span>
      </label>
      {value.trim() !== "" && (
        <div style={{ display: "flex", gap: 4, margin: "2px 0 4px", flexWrap: "wrap" }}>
          <button className="secondary" style={{ fontSize: 11 }} title="audition the picked track" onClick={() => togglePreview(value.trim())}>
            {previewing === value.trim() ? "■ stop" : "▶ preview"}
          </button>
          <button
            className="secondary"
            style={{ fontSize: 11 }}
            title={packOn ? "packed into the .pk3 — click to exclude" : "excluded from the .pk3 — click to include"}
            onClick={() => setAudioPack(value.trim(), !packOn)}
          >
            pack:{packOn ? "on" : "off"}
          </button>
        </div>
      )}
      <input
        placeholder={indexed ? `search ${indexed} indexed audio files…` : "search audio… (scan GameData or pick a .pk3 first)"}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ fontSize: 12 }}
      />
      {hits.length > 0 && (
        <div style={{ maxHeight: 140, overflowY: "auto", marginTop: 4, border: "1px solid #2a2f37", borderRadius: 6, padding: 4 }}>
          {hits.map((h) => (
            <div key={h.key} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 2 }}>
              <button
                className={value.trim().toLowerCase() === h.key ? "" : "secondary"}
                style={{ flex: 1, minWidth: 0, textAlign: "left", fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                title={`use ${h.key}`}
                onClick={() => { onPick(h.key); setQuery(""); }}
              >
                {h.key}
              </button>
              <button className="secondary" style={{ fontSize: 11, flexShrink: 0 }} title={`audition ${h.key}`} onClick={() => togglePreview(h.key)}>
                {previewing === h.key ? "■" : "▶"}
              </button>
            </div>
          ))}
        </div>
      )}
      {query.trim() !== "" && hits.length === 0 && (
        <div style={{ fontSize: 11, color: "#9aa", marginTop: 2 }}>No indexed audio matches — scan GameData (Textures tab) or pick the owning .pk3.</div>
      )}
    </div>
  );
}
