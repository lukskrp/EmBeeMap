// World setup: message + skybox. Base skies are reference-only names; EmBeeMap
// also authors its own skies from a plain-language description (no base assets).
import { useMemo, useState } from "react";
import { useProject } from "../store";
import { assetIndex } from "../lib/assets";
import { availableSkies, skyFromDescription } from "../lib/sky";
import { skyShaderName } from "../types/sky";

export default function WorldPanel() {
  const mapDoc = useProject((s) => s.mapDoc);
  const setWorldSpawn = useProject((s) => s.setWorldSpawn);
  const generatedSkies = useProject((s) => s.generatedSkies);
  const addGeneratedSky = useProject((s) => s.addGeneratedSky);
  const deleteGeneratedSky = useProject((s) => s.deleteGeneratedSky);
  const assetVersion = useProject((s) => s.assetVersion);
  const [description, setDescription] = useState("");

  const skies = useMemo(
    () => availableSkies(generatedSkies, assetIndex.shaders),
    // assetVersion changes when a GameData scan mutates the index in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [generatedSkies, assetVersion]
  );
  const current = mapDoc.worldspawn.sky ?? "";

  const generate = () => {
    const sky = skyFromDescription(description);
    addGeneratedSky(sky);
    setWorldSpawn("sky", skyShaderName(sky));
    setDescription("");
  };

  return (
    <div>
      <fieldset style={{ marginBottom: 12 }}>
        <legend>worldspawn (exported to .map)</legend>
        <label>Map message
          <input value={mapDoc.worldspawn.message ?? ""} onChange={(e) => setWorldSpawn("message", e.target.value)} />
        </label>
        <label>Skybox shader — pick a scanned/base sky or an AI-generated one
          <input list="embeemap-skies" value={current} placeholder="skies/yavin" onChange={(e) => setWorldSpawn("sky", e.target.value)} />
          <datalist id="embeemap-skies">
            {skies.map((s) => <option key={s} value={s} />)}
          </datalist>
        </label>
        <label>Ambient fill light (worldspawn key, 0 = off)
          <input type="number" min={0} max={255} value={mapDoc.worldspawn.ambient ?? ""} placeholder="e.g. 50"
            onChange={(e) => setWorldSpawn("ambient", String(Math.max(0, Math.min(255, Number(e.target.value) || 0))))} />
        </label>
        <div style={{ fontSize: 12, color: "#9aa" }}>
          Base <code>skies/*</code> shaders come from the game — EmbeeMap never bundles them. Generated skies are packed
          as <code>scripts/&lt;name&gt;.shader</code> + six <code>env/&lt;name&gt;_*.tga</code> faces.
        </div>
      </fieldset>

      <fieldset style={{ marginBottom: 12 }}>
        <legend>Generate a sky from a description</legend>
        <label>Describe the sky (plain language)
          <input
            value={description}
            placeholder="e.g. dark stormy night with stars, or warm desert sunset"
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && description.trim()) generate(); }}
          />
        </label>
        <button disabled={!description.trim()} onClick={generate}>Generate &amp; use sky</button>
        <div style={{ fontSize: 12, color: "#9aa" }}>
          Deterministic: the same description always produces the same palette/stars/clouds. Keywords:
          space, night, desert, ice, jungle, sunset, storm — anything else uses a temperate blue sky.
        </div>
      </fieldset>

      <h4>Generated skies in this project</h4>
      {generatedSkies.length === 0 && <div style={{ fontSize: 12, color: "#9aa" }}>None yet.</div>}
      {generatedSkies.map((s) => (
        <div key={s.name} style={{ border: "1px solid #333", borderRadius: 6, padding: 8, marginBottom: 6 }}>
          <b><code>{skyShaderName(s)}</code></b>{" "}
          {current === skyShaderName(s) ? <span style={{ color: "#6ee7a8", fontSize: 12 }}>in use</span> : null}
          <div style={{ fontSize: 12 }}>{s.description}</div>
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            {current !== skyShaderName(s) && <button className="secondary" onClick={() => setWorldSpawn("sky", skyShaderName(s))}>Use</button>}
            <button className="secondary" onClick={() => deleteGeneratedSky(s.name)}>Delete</button>
          </div>
        </div>
      ))}
    </div>
  );
}
