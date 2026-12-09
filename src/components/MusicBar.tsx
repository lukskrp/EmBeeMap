// A2 music player: playlist header strip for the five scenario audio slots.
// Reuses scenarioAudioSlots + getAudioUrl (extension fallback included), so it
// hears exactly what the pack step ships. One HTMLAudioElement, no autoplay:
// playback always starts from a user gesture, then auto-advances per the
// repeat mode. Last-picked slot persists per project (localStorage).
// A3: seek bar + time, per-track pack toggle, and claimed-playback
// coordination with AudioPicker previews (one voice at a time — claiming
// pauses the other side instead of layering).
import { useEffect, useMemo, useRef, useState } from "react";
import { useProject } from "../store";
import {
  AUDIO_CLAIM_EVENT,
  MUSIC_NEXT_EVENT,
  MUSIC_TOGGLE_EVENT,
  claimAudioPlayback,
  formatAudioTime,
  musicLastSlotKey,
  nextScenarioSlot,
  scenarioAudioSlots,
  type MusicRepeatMode,
} from "../lib/audio";
import { getAudioUrl } from "../lib/assets";

/** Claim owner id for the header player (AudioPicker rows use per-row ids). */
const MUSIC_BAR_OWNER = "music-bar";

export default function MusicBar() {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const setAsideTab = useProject((s) => s.setAsideTab);
  const showToast = useProject((s) => s.showToast);
  const audioPack = useProject((s) => s.audioPack);
  const setAudioPack = useProject((s) => s.setAudioPack);
  const mapName = mapDoc.mapName;
  const slots = useMemo(() => scenarioAudioSlots(mapDoc, siege), [mapDoc, siege]);
  const [slot, setSlot] = useState("music");
  const [mode, setMode] = useState<MusicRepeatMode>("all");
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [note, setNote] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);
  // Async race guard: a superseded resolve must not hijack the element.
  const playToken = useRef(0);
  // Set before every player-driven setSlot so the stale-audio effect below can
  // tell our own advances apart from outside scen. config edits.
  const ownChange = useRef(false);

  const active = slots.find((s) => s.slot === slot) ?? slots[0];
  const trackKey = active?.value.trim() ?? "";
  const packOn = audioPack[trackKey] !== false;

  /** Persist the pick per project; restores on reload via the mapName effect. */
  const choose = (id: string) => {
    setSlot(id);
    try { localStorage.setItem(musicLastSlotKey(mapName), id); } catch { /* private mode — session only */ }
  };

  const stopAudio = (rewind: boolean) => {
    playToken.current++; // invalidate in-flight resolves
    try { player.current?.pause(); } catch { /* noop */ }
    if (rewind && player.current) player.current.currentTime = 0;
    if (rewind) setPosition(0);
    setPlaying(false);
  };

  /** Load a track key into the single element and play it. Single element =
   *  the old track stops the moment src swaps: stop + play, never overlap. */
  const playKey = async (key: string): Promise<boolean> => {
    const my = ++playToken.current;
    if (!key) {
      setNote("no track set — pick one in scen. config");
      setPlaying(false);
      return false;
    }
    try {
      const url = await getAudioUrl(key);
      if (my !== playToken.current) return false; // superseded by a newer pick
      if (!url) {
        setNote("unresolvable — index it via Textures/scen. config");
        showToast(`music: can't resolve ${key}`);
        setPlaying(false);
        return false;
      }
      if (!player.current) player.current = new Audio();
      const el = player.current;
      try { el.pause(); } catch { /* noop */ }
      claimAudioPlayback(MUSIC_BAR_OWNER); // silence AudioPicker previews first
      el.src = url;
      el.volume = volume;
      el.muted = muted;
      el.onended = () => void endedRef.current();
      await el.play();
      if (my !== playToken.current) { try { el.pause(); } catch { /* noop */ } return false; }
      setPlaying(true);
      setNote("");
      return true;
    } catch {
      if (my !== playToken.current) return false;
      setNote("playback blocked — press play again");
      setPlaying(false);
      return false;
    }
  };

  const playSlot = (id: string) => {
    const target = slots.find((s) => s.slot === id) ?? slots[0];
    if (!target) return;
    ownChange.current = true;
    choose(id);
    setPosition(0);
    setDuration(0);
    void playKey(target.value.trim());
  };

  const toggle = () => {
    if (playing) { stopAudio(false); return; }
    void playSlot(slot);
  };

  /** Advance among SET tracks; manual jumps move even in off/one modes. */
  const advance = (manual: boolean) => {
    const effMode = mode === "off" || mode === "one" ? "all" : mode;
    const next = nextScenarioSlot(slots, slot, effMode);
    if (!next) {
      setNote("no tracks set — pick one in scen. config");
      stopAudio(true);
      return;
    }
    if (!playing && !manual) return;
    if (!playing) { ownChange.current = true; choose(next); return; }
    playSlot(next);
  };
  // onended fires long after the closure that installed it (repeat mode or
  // picker may change mid-track), so playKey dispatches through this ref,
  // which always points at the latest handleEnded (assigned below it).
  const endedRef = useRef<() => void>(() => {});

  const handleEnded = () => {
    if (mode === "off") { setPlaying(false); return; }
    if (mode === "one") {
      const el = player.current;
      if (!el) { setPlaying(false); return; }
      try {
        el.currentTime = 0;
        void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      } catch { setPlaying(false); }
      return;
    }
    advance(false);
  };
  endedRef.current = handleEnded;

  // Outside edits (scen. config changes the picked path, or a new project
  // loads): stop rather than play a file the panel no longer names.
  useEffect(() => {
    if (ownChange.current) { ownChange.current = false; return; }
    try { player.current?.pause(); } catch { /* noop */ }
    setPlaying(false);
    setNote("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);

  // Project switch: full stop + restore this map's last-picked slot.
  useEffect(() => {
    try { player.current?.pause(); } catch { /* noop */ }
    setPlaying(false);
    setNote("");
    setPosition(0);
    setDuration(0);
    let saved: string | null = null;
    try { saved = localStorage.getItem(musicLastSlotKey(mapName)); } catch { /* ignore */ }
    const next = saved && slots.some((s) => s.slot === saved) ? saved : "music";
    // Only flag an own-change when the slot actually moves; otherwise a
    // later genuine edit would find a stale flag and skip its stop.
    if (next !== slot) { ownChange.current = true; setSlot(next); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapName]);

  useEffect(() => {
    if (!player.current) player.current = new Audio();
    const el = player.current;
    el.volume = volume;
    el.muted = muted;
    el.ontimeupdate = () => setPosition(el.currentTime || 0);
    el.onloadedmetadata = () => setDuration(Number.isFinite(el.duration) ? el.duration : 0);
  }, [volume, muted]);

  useEffect(() => () => { try { player.current?.pause(); } catch { /* noop */ } }, []);

  // Agent / palette / hotkey path + foreign-claim coordination. Re-registered
  // per render so closures stay fresh — cheap for window listeners.
  useEffect(() => {
    const onToggle = () => toggle();
    const onNext = () => advance(true);
    const onClaim = (e: Event) => {
      const owner = (e as CustomEvent<{ owner?: unknown }>).detail?.owner;
      if (owner === MUSIC_BAR_OWNER) return; // our own claim
      stopAudio(false); // a preview started elsewhere — yield the voice
    };
    window.addEventListener(MUSIC_TOGGLE_EVENT, onToggle);
    window.addEventListener(MUSIC_NEXT_EVENT, onNext);
    window.addEventListener(AUDIO_CLAIM_EVENT, onClaim);
    return () => {
      window.removeEventListener(MUSIC_TOGGLE_EVENT, onToggle);
      window.removeEventListener(MUSIC_NEXT_EVENT, onNext);
      window.removeEventListener(AUDIO_CLAIM_EVENT, onClaim);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, mode, playing, trackKey, volume, muted, mapName]);

  const setCount = slots.filter((s) => s.value.trim()).length;

  return (
    <span
      data-testid="music-bar"
      style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12, whiteSpace: "nowrap", flexShrink: 0 }}
    >
      <span title="plays the map's own scenario audio (worldspawn.music + round sounds)" style={{ flexShrink: 0 }}>♫</span>
      <select
        aria-label="music track"
        value={slot}
        onChange={(e) => {
          const id = e.target.value;
          if (playing) playSlot(id);
          else choose(id);
        }}
        title="scenario track to audition"
        style={{ maxWidth: 150 }}
      >
        {slots.map((s) => (
          <option key={s.slot} value={s.slot}>
            {s.label}{s.value.trim() ? ` — ${s.value.trim()}` : " — (unset)"}
          </option>
        ))}
      </select>
      <button className="secondary" onClick={toggle} title={playing ? "pause (J)" : "play the selected scenario track (J)"}>
        {playing ? "❚❚ pause" : "▶ play"}
      </button>
      <button className="secondary" onClick={() => stopAudio(true)} title="stop and rewind">■ stop</button>
      <select
        aria-label="music repeat mode"
        value={mode}
        onChange={(e) => setMode(e.target.value as MusicRepeatMode)}
        title="what happens when a track ends: off stops, one repeats, all steps through set tracks, shuffle picks randomly"
        style={{ maxWidth: 92 }}
      >
        <option value="off">repeat: off</option>
        <option value="one">repeat: one</option>
        <option value="all">repeat: all{setCount ? ` (${setCount})` : ""}</option>
        <option value="shuffle">shuffle</option>
      </select>
      <button className="secondary" onClick={() => advance(true)} title="next set scenario track (Shift+J)">⏭ next</button>
      <input
        type="range" min={0} max={Math.max(duration, 0)} step={0.1} value={Math.min(position, Math.max(duration, 0))}
        onChange={(e) => {
          const v = Number(e.target.value);
          setPosition(v);
          if (player.current) { try { player.current.currentTime = v; } catch { /* noop */ } }
        }}
        disabled={!duration}
        style={{ width: 80 }} aria-label="music position"
        title="seek within the playing track"
      />
      <span style={{ minWidth: 76, textAlign: "right", color: "#9aa", flexShrink: 0 }} title="elapsed / total">
        {formatAudioTime(position)} / {formatAudioTime(duration)}
      </span>
      {trackKey && (
        <button
          className="secondary"
          title={packOn ? "packed into the .pk3 — click to exclude" : "excluded from the .pk3 — click to include"}
          onClick={() => setAudioPack(trackKey, !packOn)}
        >
          pack:{packOn ? "on" : "off"}
        </button>
      )}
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
