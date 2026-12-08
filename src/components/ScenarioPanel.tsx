// Scenario config (right rail): the five music entries plus per-side round
// titles. Music: one constant worldspawn.music for the whole map, plus per
// side a victory and a defeat .siege track. Titles: Side N wins → Side N sees
// its win text, the other side sees its lose text (native MB2 round-end).
// Data already exports (siegeExport worldspawn kv); this panel is the UI.
import { useEffect, useMemo } from "react";
import { useProject } from "../store";
import { assetIndex, isTauri, scanProjectAudioDir } from "../lib/assets";
import type { SiegeBlock } from "../types/siege";
import AudioPicker from "./AudioPicker";

export default function ScenarioPanel({ projectDir }: { projectDir: string }) {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const setSiege = useProject((s) => s.setSiege);
  const setWorldSpawn = useProject((s) => s.setWorldSpawn);
  const setAssetRoots = useProject((s) => s.setAssetRoots);
  const assetVersion = useProject((s) => s.assetVersion);

  // Project-folder audio is durable on disk; re-register it every time the
  // tab opens so drops made outside the app (or by an agent) show up.
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    scanProjectAudioDir(projectDir)
      .then(() => { if (live) setAssetRoots(); })
      .catch(() => { /* empty/missing folder — picker shows the hint */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectDir]);

  const audioCount = useMemo(() => {
    void assetVersion;
    return Object.keys(assetIndex.audio).length;
  }, [assetVersion]);

  const patchBlock = (name: string, p: Partial<SiegeBlock>) => {
    setSiege({ ...siege, blocks: { ...siege.blocks, [name]: { ...siege.blocks[name], ...p } } });
  };

  return (
    <div>
      <div style={{ fontSize: 12, color: "#9aa", marginBottom: 8 }}>
        Round-end feel: titles print on the round-end screen, music/stingers play over them.
        Side 1 wins → Side 1 sees its <i>win</i> text, Side 2 sees its <i>lose</i> text.
      </div>
      <fieldset style={{ marginBottom: 12 }}>
        <legend>Background music (constant, whole map)</legend>
        <AudioPicker
          label="worldspawn.music — exported to the .map"
          value={mapDoc.worldspawn.music ?? ""}
          onPick={(v) => setWorldSpawn("music", v)}
          onClear={() => setWorldSpawn("music", "")}
          hint="constant background track for the map (music/…); leave empty for silence"
          dir="music"
          mapName={mapDoc.mapName}
          projectDir={projectDir}
        />
        <div style={{ fontSize: 11, color: "#9aa" }}>{audioCount} audio files indexed — scan GameData (Textures tab), pick a .pk3, or drop files above.</div>
      </fieldset>
      {([1, 2] as const).map((side) => {
        const bn = side === 1 ? siege.teams.team1 : siege.teams.team2;
        const b = siege.blocks[bn];
        if (!b) return null;
        return (
          <fieldset key={bn} style={{ marginBottom: 12 }}>
            <legend>Side {side} — block "{bn}"</legend>
            <label>Win text (wonround — this side wins)
              <input
                value={b.wonround ?? ""}
                placeholder={side === 1 ? "e.g. We have Escaped the Empire!" : "e.g. The Rebels have been Captured!"}
                title='printed to this side when it wins the round; prefix with @ for a striped reference'
                onChange={(e) => patchBlock(bn, { wonround: e.target.value })}
              />
            </label>
            <label>Lose text (lostround — this side loses)
              <input
                value={b.lostround ?? ""}
                placeholder={side === 1 ? "e.g. The Empire killed us!" : "e.g. Lord Vader will not be Pleased!"}
                title="printed to this side when it loses the round"
                onChange={(e) => patchBlock(bn, { lostround: e.target.value })}
              />
            </label>
            <AudioPicker
              label="Victory sound (roundover_sound_wewon)"
              value={b.roundover_sound_wewon ?? ""}
              onPick={(v) => patchBlock(bn, { roundover_sound_wewon: v })}
              onClear={() => patchBlock(bn, { roundover_sound_wewon: "" })}
              hint="plays for this side on a win"
              dir="sound"
              mapName={mapDoc.mapName}
              projectDir={projectDir}
            />
            <AudioPicker
              label="Defeat sound (roundover_sound_welost)"
              value={b.roundover_sound_welost ?? ""}
              onPick={(v) => patchBlock(bn, { roundover_sound_welost: v })}
              onClear={() => patchBlock(bn, { roundover_sound_welost: "" })}
              hint="plays for this side on a loss"
              dir="sound"
              mapName={mapDoc.mapName}
              projectDir={projectDir}
            />
          </fieldset>
        );
      })}
      <div style={{ fontSize: 11, color: "#9aa" }}>
        Missing titles warn as E19, unresolvable audio as E20 (Issues list). Set tracks pack into the .pk3 automatically — toggle per track above.
      </div>
    </div>
  );
}
