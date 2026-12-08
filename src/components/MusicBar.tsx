// A1 music player: thin now-playing strip for the five scenario audio slots.
// Reuses scenarioAudioSlots + getAudioUrl (extension fallback included), so it
// hears exactly what the pack step ships. One HTMLAudioElement, no autoplay.
import { useEffect, useMemo, useRef, useState } from "react";
import { useProject } from "../store";
import { scenarioAudioSlots } from "../lib/audio";
import { getAudioUrl } from "../lib/assets";

/** Palette / future hotkeys toggle playback without reaching into React state. */
export const MUSIC_TOGGLE_EVENT = "embeemap:music-toggle";

export default function MusicBar() {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const setAsideTab = useProject((s) => s.setAsideTab);
  const showToast = useProject((s) => s.showToast);
  const slots = useMemo(() => scenarioAudioSlots(mapDoc, siege), [mapDoc, siege]);
  const [slot, setSlot] = useState("music");
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [note, setNote] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);

  const active = slots.find((s) => s.slot === slot) ?? slots[0];
  const trackKey = active?.value.trim() ?? "";

  // Slot edits stop stale audio (the path it played no longer exists).
  useEffect(() => {
    try { player.current?.pause(); } catch { /* noop */ }
    setPlaying(false);
    setNote("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);

  useEffect(() => {
    if (!player.current) player.current = new Audio();
    player.current.volume = volume;
    player.current.muted = muted;
  }, [volume, muted]);

  useEffect(() => () => { try { player.current?.pause(); } catch { /* noop */ } }, []);

  const stop = () => {
    try { player.current?.pause(); } catch { /* noop */ }
    if (player.current) player.current.currentTime = 0;
    setPlaying(false);
  };

  const toggle = async () => {
    if (playing) {
      try { player.current?.pause(); } catch { /* noop */ }
      setPlaying(false);
      return;
    }
    if (!trackKey) {
      setNote("no track set — pick one in scen. config");
      return;
    }
    try {
      const url = await getAudioUrl(trackKey);
      if (!url) {
        setNote("unresolvable — index it via Textures/scen. config");
        showToast(`music: can't resolve ${trackKey}`);
        return;
      }
      if (!player.current) player.current = new Audio();
      player.current.src = url;
      player.current.volume = volume;
      player.current.muted = muted;
      player.current.onended = () => setPlaying(false);
      await player.current.play();
      setPlaying(true);
      setNote("");
    } catch {
      setNote("playback blocked — press play again");
      setPlaying(false);
    }
  };

  // Agent/palette path: `window.dispatchEvent(new Event(MUSIC_TOGGLE_EVENT))`.
  useEffect(() => {
    const onToggle = () => void toggle();
    window.addEventListener(MUSIC_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(MUSIC_TOGGLE_EVENT, onToggle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, trackKey, volume, muted]);

  return (
    <span
      data-testid="music-bar"
      style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12, whiteSpace: "nowrap", flexShrink: 0 }}
    >
      <span title="plays the map's own scenario audio (worldspawn.music + round sounds)" style={{ flexShrink: 0 }}>♫</span>
      <select
        aria-label="music track"
        value={slot}
        onChange={(e) => setSlot(e.target.value)}
        title="scenario track to audition"
        style={{ maxWidth: 150 }}
      >
        {slots.map((s) => (
          <option key={s.slot} value={s.slot}>
            {s.label}{s.value.trim() ? ` — ${s.value.trim()}` : " — (unset)"}
          </option>
        ))}
      </select>
      <button className="secondary" onClick={() => void toggle()} title={playing ? "pause" : "play the selected scenario track"}>
        {playing ? "❚❚ pause" : "▶ play"}
      </button>
      <button className="secondary" onClick={stop} title="stop and rewind">■ stop</button>
      <label style={{ display: "flex", flexDirection: "row", gap: 4, alignItems: "center", flexShrink: 0, margin: 0 }}>
        vol
        <input
          type="range" min={0} max={1} step={0.05} value={volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          style={{ width: 60 }} aria-label="music volume"
        />
      </label>
      <button className="secondary" onClick={() => setMuted((m) => !m)} title={muted ? "unmute" : "mute"}>
        {muted ? "unmute" : "mute"}
      </button>
      {note && <span style={{ color: "#fbbf24", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>{note}</span>}
      <button className="secondary" onClick={() => setAsideTab("scenario")} title="open scen. config to change tracks">
        tracks…
      </button>
    </span>
  );
}
