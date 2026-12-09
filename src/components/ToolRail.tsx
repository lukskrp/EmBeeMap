// Left tool rail: mode tools + environment + play, one click from anywhere, always visible.
// Icons are generated (scripts/gen_tool_icons.py); text glyphs stay as alt text.
import { useProject } from "../store";
import selectIcon from "../assets/tools/select.png";
import moveIcon from "../assets/tools/move.png";
import copyIcon from "../assets/tools/copy.png";
import placeIcon from "../assets/tools/place.png";
import boxIcon from "../assets/tools/box.png";
import faceIcon from "../assets/tools/face.png";
import playIcon from "../assets/tools/play.png";
import stopIcon from "../assets/tools/stop.png";
import environmentIcon from "../assets/tools/environment.png";
import undoIcon from "../assets/tools/undo.png";
import redoIcon from "../assets/tools/redo.png";

const TOOL_META = {
  select: { title: "Select (1) — inspect only, never places", alt: "select", icon: selectIcon },
  move: { title: "Move (V) — gizmo-drag with snap", alt: "move", icon: moveIcon },
  copy: { title: "Copy (C) — stamp the selection", alt: "copy", icon: copyIcon },
  place: { title: "Place — drop the armed palette entry", alt: "place tool", icon: placeIcon },
  box: { title: "Build block (2) — drag floor or wall faces to extrude", alt: "box", icon: boxIcon },
  face: { title: "Paint faces (3) — click/drag to paint, Shift+click whole brush", alt: "face", icon: faceIcon },
  waypoint: { title: "Waypoint (W) — drop, drag, and link bot-route nodes", alt: "waypoint" }
} as const;

export default function ToolRail() {
  const tool = useProject((s) => s.tool);
  const setTool = useProject((s) => s.setTool);
  const showToast = useProject((s) => s.showToast);
  const showEnv = useProject((s) => s.showEnv);
  const toggleEnv = useProject((s) => s.toggleEnv);
  const playing = useProject((s) => s.sim.playing);
  const side = useProject((s) => s.sim.side);
  const undoDepth = useProject((s) => s.undoDepth);
  const redoDepth = useProject((s) => s.redoDepth);
  const undo = useProject((s) => s.undo);
  const redo = useProject((s) => s.redo);
  const simStart = useProject((s) => s.simStart);
  const simStop = useProject((s) => s.simStop);
  const glyph = { width: 22, height: 22 };
  return (
    <div style={{ width: 64, borderRight: "1px solid #2a2f37", padding: "8px 6px", display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch" }}>
      {(["select", "move", "copy", "place", "box", "face", "waypoint"] as const).map((t) => (
        <button
          key={t}
          className={tool === t && !playing ? "" : "secondary"}
          title={TOOL_META[t].title}
          onClick={() => {
            if (t === "copy") {
              if (!useProject.getState().armCopy()) showToast("Select something first — click, Ctrl+click");
              return;
            }
            if (t === "place" && !useProject.getState().placeArmed) {
              showToast("Pick a brick or entity from the place tab first");
              return;
            }
            setTool(t);
          }}
        >
          {"icon" in TOOL_META[t] && TOOL_META[t].icon ? (
            <img src={(TOOL_META[t] as { icon: string }).icon} alt={TOOL_META[t].alt} style={glyph} />
          ) : (
            <span style={{ ...glyph, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 18 }} role="img" aria-label={TOOL_META[t].alt}>⚑</span>
          )}
        </button>
      ))}
      <button
        className={tool === "terraform" && !playing ? "" : "secondary"}
        title="Terraform (4) — raise, lower, smooth, flatten, or slope ground slabs into terrain"
        onClick={() => setTool("terraform")}
      >
        <span style={{ ...glyph, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 18 }} role="img" aria-label="terraform">⛰</span>
      </button>
      <button className={showEnv ? "" : "secondary"} title="Environment: grass + sky (toggle)" onClick={toggleEnv}>
        <img src={environmentIcon} alt="environment" style={glyph} />
      </button>
      {/* Undo/redo must fit the 64px rail (52px content): 14px icons,
          tight padding, minWidth 0 — otherwise the redo button spills over
          the viewport/drawer edge and reads as obfuscated. */}
      <div style={{ display: "flex", gap: 4 }}>
        <button className="secondary" style={{ flex: 1, minWidth: 0, padding: "6px 2px", opacity: undoDepth ? 1 : 0.35 }} disabled={!undoDepth} title="Undo edit (Ctrl+Z)" onClick={undo}>
          <img src={undoIcon} alt="undo" style={{ width: 14, height: 14 }} />
        </button>
        <button className="secondary" style={{ flex: 1, minWidth: 0, padding: "6px 2px", opacity: redoDepth ? 1 : 0.35 }} disabled={!redoDepth} title="Redo edit (Ctrl+Shift+Z)" onClick={redo}>
          <img src={redoIcon} alt="redo" style={{ width: 14, height: 14 }} />
        </button>
      </div>
      <div style={{ fontSize: 9, color: "#9aa", textAlign: "center" }}>{playing ? "play" : tool}</div>
      <div style={{ height: 1, background: "#2a2f37", margin: "4px 0" }} />
      {playing ? (
        <button style={{ background: "#7f1d1d" }} title="Stop sim (Esc)" onClick={simStop}><img src={stopIcon} alt="stop" style={glyph} /></button>
      ) : (
        <button style={{ background: "#166534" }} title="Play the map (WASD+QE fly · P pauses · Esc exits · Alt+click a spawn = Play Here)" onClick={() => { setTool("select"); simStart(side); }}><img src={playIcon} alt="play" style={glyph} /></button>
      )}
    </div>
  );
}
