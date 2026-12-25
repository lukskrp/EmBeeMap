import type { DragEvent } from "react";
import type { GameFile } from "../lib/gameData/gameFile";
import type { FaEntry } from "../lib/gameData/format";
import {
  addTeamClass, addTeamSubclass, maxTeamClasses, moveTeamSubclass, readTeamRoster,
  removeTeamClass, removeTeamSubclass, updateTeamClass, updateTeamSubclass,
} from "../lib/gameData/classRoster";

interface Props {
  file: GameFile;
  entry: FaEntry;
  onEdit: () => void;
  onOpenClass?: (className: string) => void;
  onStatus?: (text: string) => void;
}

const MIME = "application/x-embeemap-subclass";

/** .mbtc/.team Classes roster with subclass drag-and-drop between classes. */
export default function ClassRoster({
  file, entry, onEdit, onOpenClass, onStatus,
}: Props) {
  const roster = readTeamRoster(file, entry);
  const max = maxTeamClasses(entry.template.format);
  const addClass = () => {
    if (!addTeamClass(file, entry)) {
      onStatus?.(`class limit reached (${max})`);
      return;
    }
    onEdit();
  };
  const dropOnClass = (e: DragEvent<HTMLDivElement>, toSlot: number) => {
    e.preventDefault();
    e.stopPropagation();
    const raw = e.dataTransfer.getData(MIME) || e.dataTransfer.getData("text/plain");
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { fromSlot: number; key: string };
      if (moveTeamSubclass(file, entry, parsed.fromSlot, parsed.key, toSlot)) onEdit();
    } catch {
      onStatus?.("could not read the dragged subclass");
    }
  };
  return (
    <div style={{ border: "1px solid #2a2f37", borderRadius: 8, padding: 10, background: "#14171c" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <b>Classes</b>
        <span style={{ fontSize: 11, color: "#9aa" }}>
          {roster.length}/{max} slots · subclasses 1–41 · drag a subclass onto another class to move it
        </span>
        <span style={{ flex: 1 }} />
        <button className="secondary" style={{ fontSize: 11 }} onClick={addClass} disabled={roster.length >= max}>
          + Add class
        </button>
      </div>
      {roster.length === 0 && (
        <div style={{ fontSize: 12, color: "#9aa" }}>No classes yet. The engine requires at least class1.</div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {roster.map((cls) => (
          <div
            key={cls.key}
            onDragOver={(e) => { e.preventDefault(); }}
            onDrop={(e) => dropOnClass(e, cls.slot)}
            style={{ border: "1px solid #30363d", borderRadius: 8, padding: 8, background: "#1a1e24" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, color: "#9aa", width: 48 }}>{cls.key}</span>
              <input
                aria-label={`${cls.key} class name`}
                value={cls.className}
                placeholder=".mbch class basename"
                style={{ flex: 1, fontSize: 12 }}
                onChange={(e) => { if (updateTeamClass(file, entry, cls.slot, e.target.value)) onEdit(); }}
              />
              <button
                className="secondary" style={{ fontSize: 11 }} disabled={!cls.className.trim()}
                onClick={() => onOpenClass?.(cls.className.trim())}
                title="Open the referenced .mbch if it is loaded"
              >
                open
              </button>
              <button
                className="secondary" style={{ fontSize: 11 }}
                onClick={() => { if (removeTeamClass(file, entry, cls.slot)) onEdit(); }}
                title="Remove this class slot and its subclasses"
              >
                ×
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, paddingLeft: 48 }}>
              {cls.subclasses.map((sub) => (
                <div
                  key={sub.key}
                  draggable
                  onDragStart={(e) => {
                    const payload = JSON.stringify({ fromSlot: cls.slot, key: sub.key });
                    e.dataTransfer.setData(MIME, payload);
                    e.dataTransfer.setData("text/plain", payload);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  style={{
                    display: "flex", alignItems: "center", gap: 4, background: "#252a33",
                    border: "1px solid #3a3f47", borderRadius: 6, padding: "3px 5px",
                  }}
                  title="Drag onto another class to move"
                >
                  <span style={{ cursor: "grab", color: "#9aa", fontSize: 11 }}>⠿</span>
                  <span style={{ fontSize: 10, color: "#9aa" }}>{sub.key}</span>
                  <input
                    aria-label={`${sub.key} subclass class name`}
                    value={sub.className}
                    style={{ width: 150, fontSize: 11, padding: "2px 4px" }}
                    onChange={(e) => { if (updateTeamSubclass(file, entry, cls.slot, sub.key, e.target.value)) onEdit(); }}
                  />
                  <button
                    className="secondary" style={{ fontSize: 10, padding: "1px 5px" }}
                    onClick={() => { if (removeTeamSubclass(file, entry, cls.slot, sub.key)) onEdit(); }}
                    title="Remove this subclass"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                className="secondary" style={{ fontSize: 11 }}
                onClick={() => { if (addTeamSubclass(file, entry, cls.slot)) onEdit(); }}
                title="Add an empty subclass slot"
              >
                + subclass
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
