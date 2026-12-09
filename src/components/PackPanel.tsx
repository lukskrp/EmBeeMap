// .pk3 packer panel — assembles maps/.bsp + .siege + scripts/.arena +
// ext_data teamconfigs + auto preset assets + attached extras, zips with fflate, saves <map>.pk3.
import { useState } from "react";
import { useProject } from "../store";
import { usePackBuild } from "../hooks/usePackBuild";
import { usePresetFiles } from "../hooks/usePresetFiles";
import { useModelFiles } from "../hooks/useModelFiles";
import { useAudioFiles } from "../hooks/useAudioFiles";
import { packZip, type PackExtra } from "../lib/pack";
import { serializeMap } from "../lib/mapParser";
import { exportSiege } from "../lib/siegeExport";
import { copyText, devmapCommand, installToGameDir, launchGame } from "../lib/gamedir";

async function readWebFiles(files: FileList | File[]): Promise<PackExtra[]> {
  const arr = Array.from(files);
  return Promise.all(arr.map(async (f) => ({
    path: f.name,
    data: new Uint8Array(await f.arrayBuffer())
  })));
}

export default function PackPanel() {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const packJob = useProject((s) => s.packJob);
  const setPackJob = useProject((s) => s.setPackJob);
  const setPackExtras = useProject((s) => s.setPackExtras);
  const { includeMapSource, longName, arenaType, fraglimit, bsp, extras } = packJob;
  const { files: presetFiles, missing: presetMissing } = usePresetFiles();
  const { files: modelFiles, missing: modelMissing } = useModelFiles();
  const { files: audioFiles, missing: audioMissing } = useAudioFiles();
  const gameDir = useProject((s) => s.gameDir);
  const gameExe = useProject((s) => s.gameExe);
  const setGameDir = useProject((s) => s.setGameDir);
  const setGameExe = useProject((s) => s.setGameExe);
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const [status, setStatus] = useState("");

  const { build, totalBytes } = usePackBuild();

  const save = async () => {
    if (build.errors.length) { setStatus("Blocked: fix errors first."); return; }
    const bytes = packZip(build.entries);
    const fileName = `${siege.mapName}.pk3`;
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      const { save: saveDlg } = await import("@tauri-apps/plugin-dialog");
      const { writeFile } = await import("@tauri-apps/plugin-fs");
      const dest = await saveDlg({ defaultPath: fileName, filters: [{ name: "PK3", extensions: ["pk3"] }] });
      if (!dest) { setStatus("cancelled"); return; }
      await writeFile(dest, bytes);
      setStatus(`wrote ${fileName} (${(bytes.length / 1024).toFixed(1)} KB) → ${dest}`);
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "application/zip" }));
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setStatus(`downloaded ${fileName} (${(bytes.length / 1024).toFixed(1)} KB)`);
    }
  };

  return (
    <div>
      <label>Menu long name (scripts/*.arena)
        <input value={longName} placeholder={`${siege.mapName} — EmBeeMap`} onChange={(e) => setPackJob({ longName: e.target.value })} />
      </label>
      <span style={{ display: "flex", gap: 6 }}>
        <label style={{ flex: 1 }}>Arena type
          <input value={arenaType} onChange={(e) => setPackJob({ arenaType: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} title="Real MB2 maps use MB" />
        </label>
        <label style={{ width: 110 }}>Fraglimit (blank = omit)
          <input value={fraglimit} inputMode="numeric" onChange={(e) => setPackJob({ fraglimit: e.target.value.replace(/[^0-9]/g, "") })} />
        </label>
      </span>
      <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>Include .map source
        <input type="checkbox" checked={includeMapSource} onChange={(e) => setPackJob({ includeMapSource: e.target.checked })} />
      </label>
      <div style={{ margin: "8px 0" }}>
        <div style={{ fontSize: 12 }}>Attached .bsp (compile output — required for clients): {bsp ? `${bsp.fileName} (${(bsp.data.length / 1024).toFixed(1)} KB)` : "none"}</div>
        <input
          type="file" accept=".bsp"
          onChange={async (e) => {
            if (!e.target.files?.length) return;
            const [ex] = await readWebFiles(e.target.files);
            setPackJob({ bsp: { fileName: ex.path, data: ex.data } });
          }}
        />
      </div>
      <div style={{ margin: "8px 0" }}>
        <div style={{ fontSize: 12 }}>Extras (scripts/*.ibi, gfx/...) — paths inside the pk3, e.g. scripts/myscript.ibi</div>
        <input type="file" multiple onChange={async (e) => {
          if (!e.target.files?.length) return;
          const added = await readWebFiles(e.target.files);
          setPackExtras((prev) => [...prev, ...added]);
        }} />
        {extras.map((x, i) => (
          <div key={i} style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center", marginBottom: 4 }}>
            <input
              value={x.path} style={{ flex: 1 }}
              title="In-pack path (GameData-relative, e.g. scripts/myscript.ibi or textures/mymap/wall01.jpg)"
              onChange={(e) => setPackExtras((p) => p.map((y, k) => k === i ? { ...y, path: e.target.value.replace(/\\/g, "/") } : y))}
            />
            <span style={{ color: "#9aa" }}>({(x.data.length / 1024).toFixed(1)} KB)</span>
            <button className="secondary" onClick={() => setPackExtras((p) => p.filter((_, k) => k !== i))}>remove</button>
          </div>
        ))}
        <div style={{ fontSize: 12, color: "#9aa" }}>Edit the in-pack path per file (GameData-relative). ICARUS blueprints pack automatically from the Scripts tab.</div>
      </div>
      <div style={{ margin: "8px 0" }}>
        <div style={{ fontSize: 12 }}>Preset assets (auto-resolved from the asset index — toggle per preset in Textures)</div>
        {presetFiles.length === 0 && presetMissing.length === 0 && <div style={{ fontSize: 12, color: "#9aa" }}>No auto-pack preset textures. Arm texture presets in the Textures tab.</div>}
        {presetFiles.map((x) => <div key={x.path} style={{ fontSize: 12 }}><code>{x.path}</code> ({(x.data.length / 1024).toFixed(1)} KB) · auto</div>)}
        {presetMissing.map((m) => <div key={m} style={{ fontSize: 12, color: "#fbbf24" }}>missing: <code>{m}</code> — scan the owning assets or re-point the preset (E16)</div>)}
      </div>
      <div style={{ margin: "8px 0" }}>
        <div style={{ fontSize: 12 }}>Imported models (pack-on-demand — toggle per model in Place → Imported models)</div>
        {modelFiles.length === 0 && modelMissing.length === 0 && <div style={{ fontSize: 12, color: "#9aa" }}>No packed models. Drop session models from the Place tab; they pack here automatically.</div>}
        {modelFiles.map((x) => <div key={x.path} style={{ fontSize: 12 }}><code>{x.path}</code> ({(x.data.length / 1024).toFixed(1)} KB) · auto</div>)}
        {modelMissing.map((m) => <div key={m} style={{ fontSize: 12, color: "#fbbf24" }}>missing: <code>{m}</code> — re-pick the owning .pk3 (session) or untoggle pack (E17)</div>)}
      </div>
      <div style={{ margin: "8px 0" }}>
        <div style={{ fontSize: 12 }}>Scenario audio (pack-on-demand — toggle per track in the Scen. config tab)</div>
        {audioFiles.length === 0 && audioMissing.length === 0 && <div style={{ fontSize: 12, color: "#9aa" }}>No scenario audio set. Pick background music + roundover stingers in the Scen. config tab.</div>}
        {audioFiles.map((x) => <div key={x.path} style={{ fontSize: 12 }}><code>{x.path}</code> ({(x.data.length / 1024).toFixed(1)} KB) · auto</div>)}
        {audioMissing.map((m) => <div key={m} style={{ fontSize: 12, color: "#fbbf24" }}>missing: <code>{m}</code> — pick a scanned file in Scen. config or untoggle pack (E20)</div>)}
      </div>
      <h4>Manifest — {build.manifest.length} files, {(totalBytes / 1024).toFixed(1)} KB</h4>
      {build.errors.map((e) => <div key={e} style={{ fontSize: 12, color: "#f87171" }}>ERROR {e}</div>)}
      {build.warnings.map((w) => <div key={w} style={{ fontSize: 12, color: "#fbbf24" }}>WARN {w}</div>)}
      <div style={{ maxHeight: 220, overflowY: "auto" }}>
        {build.manifest.map((m) => (
          <div key={m.path} style={{ fontSize: 12 }}>
            <code>{m.path}</code> — {(m.bytes / 1024).toFixed(1)} KB [{m.source}]{m.note ? ` · ${m.note}` : ""}
          </div>
        ))}
      </div>
      <div style={{ marginTop: 8 }}><button onClick={save}>Save {siege.mapName}.pk3</button> <span style={{ fontSize: 12 }}>{status}</span></div>

      <h4 style={{ marginTop: 16 }}>Send to game (fast iteration, no repack)</h4>
      <div style={{ fontSize: 12, color: "#9aa" }}>Loose files in GameData override pk3s — install text assets directly and only recompile the .bsp when geometry changes.</div>
      <label>GameData dir (Tauri)
        <span style={{ display: "flex", gap: 4 }}>
          <input value={gameDir ?? ""} placeholder="…/Jedi Academy/GameData" style={{ flex: 1 }} readOnly={isTauri} onChange={(e) => setGameDir(e.target.value || null)} />
          {isTauri && <button className="secondary" onClick={async () => {
            const { open } = await import("@tauri-apps/plugin-dialog");
            const dir = await open({ directory: true, title: "Select GameData folder" });
            if (dir && !Array.isArray(dir)) setGameDir(dir);
          }}>browse</button>}
        </span>
      </label>
      <label>Game exe (Tauri, for Launch)
        <span style={{ display: "flex", gap: 4 }}>
          <input value={gameExe ?? ""} placeholder="…/jamp.exe" style={{ flex: 1 }} readOnly={isTauri} onChange={(e) => setGameExe(e.target.value || null)} />
          {isTauri && <button className="secondary" onClick={async () => {
            const { open } = await import("@tauri-apps/plugin-dialog");
            const f = await open({ filters: [{ name: "Executable", extensions: ["exe"] }], title: "Select jamp.exe" });
            if (f && !Array.isArray(f)) setGameExe(f as string);
          }}>browse</button>}
        </span>
      </label>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
        <button className="secondary" disabled={!gameDir} onClick={async () => {
          try {
            const siegeRes = exportSiege(siege);
            if (siegeRes.errors.length) throw new Error(siegeRes.errors.join("; "));
            await installToGameDir(gameDir!, `maps/${siege.mapName}.siege`, siegeRes.text);
            const arena = build.manifest.find((m) => m.path === `scripts/${siege.mapName}.arena`);
            if (arena) await installToGameDir(gameDir!, arena.path, new TextDecoder().decode(build.entries[arena.path]));
            for (const m of build.manifest.filter((x) => x.path.startsWith("ext_data/") || x.path.startsWith("botroutes/"))) {
              await installToGameDir(gameDir!, m.path, build.entries[m.path]);
            }
            if (includeMapSource) await installToGameDir(gameDir!, `maps/${mapDoc.mapName}.map`, serializeMap(mapDoc));
            setStatus(`installed text assets to ${gameDir}`);
          } catch (e) { setStatus(String(e)); }
        }}>Install text assets</button>
        <button className="secondary" disabled={!gameDir || !bsp} title={bsp ? "" : "attach a .bsp above first"} onClick={async () => {
          try { await installToGameDir(gameDir!, `maps/${siege.mapName}.bsp`, bsp!.data); setStatus(`installed ${siege.mapName}.bsp to ${gameDir}/maps`); }
          catch (e) { setStatus(String(e)); }
        }}>Install .bsp</button>
        <button className="secondary" onClick={async () => { await copyText(devmapCommand(siege.mapName)); setStatus(`copied: ${devmapCommand(siege.mapName)} — paste in the JKA console (Shift+~)`); }}>Copy devmap cmd</button>
        {isTauri && <button className="secondary" disabled={!gameExe} onClick={async () => {
          try { await launchGame(gameExe!); setStatus("launched — paste the devmap command in the console"); }
          catch (e) { setStatus(String(e)); }
        }}>Launch game</button>}
      </div>
      {!isTauri && <div style={{ fontSize: 12, color: "#9aa" }}>Install + Launch need the Tauri shell. In web preview, save the .pk3 and copy it into GameData by hand.</div>}
    </div>
  );
}
