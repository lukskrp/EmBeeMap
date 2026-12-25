import { useMemo, useState, type ReactNode } from "react";
import ClassRoster from "./ClassRoster";
import { encodeFaText } from "../lib/fa/encoding";
import { serializeToken, type FaBlockToken } from "../lib/fa/token";
import {
  addFieldBlock, findDynamicFieldInstances, getBlockScalarValues, getFieldBlocks,
  getScalarValues, listEntries, removeFieldBlock, setScalarValue,
  setScalarValueInTokens, setScalarValues, setScalarValuesInTokens,
  type FaEntry,
} from "../lib/gameData/format";
import { GameFile } from "../lib/gameData/gameFile";
import type { TemplateRegistry } from "../lib/gameData/registry";
import type { EnumRegistry } from "../lib/gameData/enums";
import type { FieldTemplate } from "../lib/gameData/template";

const COMPOUND = new Set(["block", "blockList", "classList", "rawBlockList", "anonymousBlocks"]);

export function isCompoundField(field: FieldTemplate): boolean {
  return COMPOUND.has(field.type);
}

function fieldsForSection(template: FaEntry["template"], names: string[]): FieldTemplate[] {
  const wanted = new Set(names.map(n => n.toLowerCase()));
  const out: FieldTemplate[] = [];
  for (const field of template.fields) {
    const lower = field.field.toLowerCase();
    const base = lower.replace(/_\d+$/, "");
    if (wanted.has(lower)
      || (field.expandedFrom && wanted.has(field.expandedFrom.toLowerCase()))
      || (base !== lower && wanted.has(base))) {
      out.push(field);
    }
  }
  return out;
}

function sectionForField(template: FaEntry["template"], fieldName: string): string | null {
  const wanted = fieldName.toLowerCase();
  const base = wanted.replace(/_\d+$/, "");
  for (const section of template.sections) {
    const names = new Set(section.fields.map(n => n.toLowerCase()));
    if (names.has(wanted) || names.has(base)) return section.title;
  }
  return null;
}

interface ScalarEditorProps {
  field: FieldTemplate;
  values: string[];
  enums: EnumRegistry;
  onChange: (values: string[]) => void;
  onRevert?: () => void;
  dirty?: boolean;
  highlight?: boolean;
  nested?: boolean;
}

function EnumLevelsEditor({
  field, current, enums, commit,
}: {
  field: FieldTemplate;
  current: string;
  enums: EnumRegistry;
  commit: (next: string) => void;
}) {
  const [addId, setAddId] = useState("");
  const [addLevel, setAddLevel] = useState("");
  const tokens = current.split("|").map(t => t.trim()).filter(Boolean);
  const enumValues = field.enumRef ? enums.values(field.enumRef) : [];
  const present = new Set(tokens.map(t => t.split(",")[0].trim().toLowerCase()));
  const updateToken = (index: number, id: string, level: string) => {
    const next = [...tokens];
    next[index] = level.trim() ? `${id},${level.trim()}` : id;
    commit(next.join("|"));
  };
  const add = () => {
    if (!addId) return;
    const token = addLevel.trim() ? `${addId},${addLevel.trim()}` : addId;
    commit([...tokens, token].join("|"));
    setAddId("");
    setAddLevel("");
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 220 }}>
      {tokens.length === 0 && <span style={{ fontSize: 11, color: "#6b7280" }}>(none)</span>}
      {tokens.map((token, i) => {
        const comma = token.indexOf(",");
        const id = (comma >= 0 ? token.slice(0, comma) : token).trim();
        const level = comma >= 0 ? token.slice(comma + 1).trim() : "";
        const label = enums.getLabel(field.enumRef ?? "", id) ?? id;
        return (
          <div key={`${token}-${i}`} style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ flex: 1, fontSize: 11 }}>{label}{label !== id ? ` (${id})` : ""}</span>
            <input
              aria-label={`${id} level`}
              value={level}
              placeholder="lvl"
              style={{ width: 42, fontSize: 11, padding: "2px 4px" }}
              onChange={(e) => updateToken(i, id, e.target.value)}
            />
            <button
              className="secondary" style={{ fontSize: 10, padding: "1px 5px" }}
              onClick={() => commit(tokens.filter((_, k) => k !== i).join("|"))}
              title="Remove token"
            >
              ×
            </button>
          </div>
        );
      })}
      <div style={{ display: "flex", gap: 4, alignItems: "center", marginTop: 2 }}>
        <select value={addId} onChange={(e) => setAddId(e.target.value)} style={{ flex: 1, fontSize: 11, padding: "2px 4px" }}>
          <option value="">add token…</option>
          {enumValues.filter(v => !present.has(v.value.toLowerCase())).map(v => (
            <option key={v.value} value={v.value}>{v.label} ({v.value})</option>
          ))}
        </select>
        <input
          aria-label="new token level"
          value={addLevel}
          placeholder="lvl"
          style={{ width: 42, fontSize: 11, padding: "2px 4px" }}
          onChange={(e) => setAddLevel(e.target.value)}
        />
        <button className="secondary" style={{ fontSize: 11 }} disabled={!addId} onClick={add}>add</button>
      </div>
    </div>
  );
}

function ScalarEditor({
  field, values, enums, onChange, onRevert, dirty = false, highlight = false, nested = false,
}: ScalarEditorProps) {
  const repeated = field.repeated === true;
  const current = repeated ? values.join("|") : (values[0] ?? "");
  const enumValues = field.enumRef ? enums.values(field.enumRef) : [];
  const commitValue = (next: string) => {
    if (repeated) {
      const nextValues = next.split("|").map(s => s.trim()).filter(Boolean);
      if (nextValues.join("|") === current) return;
      onChange(nextValues);
    } else {
      if (next === current) return;
      onChange([next]);
    }
  };
  const inputStyle = { flex: 1, minWidth: 120, fontSize: 12 };
  let control: ReactNode = null;

  if (field.type === "bool") {
    const checked = current !== "" && (/^(1|true|yes)$/i.test(current.trim()) || Number(current) !== 0);
    control = (
      <input type="checkbox" checked={checked} onChange={(e) => commitValue(e.target.checked ? "1" : "0")} />
    );
  } else if (field.type === "enum") {
    if (!field.enumRef) {
      control = <input value={current} style={inputStyle} onChange={(e) => commitValue(e.target.value)} />;
    } else {
      const known = enumValues.some(v => v.value.toLowerCase() === current.toLowerCase());
      control = (
        <select value={current} style={inputStyle} onChange={(e) => commitValue(e.target.value)}>
          <option value="">(unset)</option>
          {current !== "" && !known && <option value={current}>{current} (unknown)</option>}
          {enumValues.map(v => <option key={v.value} value={v.value}>{v.label} ({v.value})</option>)}
        </select>
      );
    }
  } else if (field.type === "enumFlags") {
    const active = current.split("|").map(s => s.trim().toLowerCase()).filter(Boolean);
    const activeSet = new Set(active);
    const known = new Set(enumValues.map(v => v.value.toLowerCase()));
    const unknown = active.filter(t => !known.has(t));
    const toggle = (token: string, on: boolean) => {
      const next = new Set(activeSet);
      if (on) next.add(token.toLowerCase());
      else next.delete(token.toLowerCase());
      const ordered = enumValues.map(v => v.value).filter(v => next.has(v.toLowerCase()));
      const leftovers = unknown.filter(t => next.has(t));
      commitValue([...ordered, ...leftovers].join("|"));
    };
    control = (
      <div style={{ flex: 1, minWidth: 220, maxHeight: 150, overflowY: "auto", border: "1px solid #2a2f37", borderRadius: 6, padding: 6, display: "flex", flexWrap: "wrap", gap: "4px 10px" }}>
        {enumValues.map(v => (
          <label key={v.value} style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, fontSize: 11, color: "#d1d5db", whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={activeSet.has(v.value.toLowerCase())} onChange={(e) => toggle(v.value, e.target.checked)} />
            {v.label}
          </label>
        ))}
        {unknown.length > 0 && <span style={{ fontSize: 11, color: "#fbbf24", width: "100%" }}>unknown: {unknown.join(" | ")}</span>}
      </div>
    );
  } else if (field.type === "enumLevels") {
    control = <EnumLevelsEditor field={field} current={current} enums={enums} commit={commitValue} />;
  } else if (field.type === "bitmask") {
    const numberValue = Number.isFinite(Number(current)) ? Math.trunc(Number(current || 0)) : 0;
    const bits = enumValues.map(v => ({ ...v, n: Number(v.value) })).filter(v => Number.isInteger(v.n) && v.n > 0);
    control = (
      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "center" }}>
        <input
          value={current} style={{ width: 90, fontSize: 12 }}
          onChange={(e) => commitValue(e.target.value)}
        />
        {bits.map(bit => (
          <label key={bit.value} style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, fontSize: 11, color: "#d1d5db" }}>
            <input
              type="checkbox"
              checked={(numberValue & bit.n) !== 0}
              onChange={(e) => commitValue(String(e.target.checked ? (numberValue | bit.n) : (numberValue & ~bit.n)))}
            />
            {bit.label}
          </label>
        ))}
      </div>
    );
  } else if (field.type === "vector3") {
    const parts = (current || "0 0 0").trim().split(/\s+/);
    const values3 = [parts[0] ?? "0", parts[1] ?? "0", parts[2] ?? "0"];
    control = (
      <div style={{ display: "flex", gap: 4, flex: 1 }}>
        {values3.map((v, i) => (
          <input
            key={i} value={v} style={{ width: "33%", fontSize: 12 }}
            onChange={(e) => {
              const next = [...values3];
              next[i] = e.target.value;
              commitValue(next.join(" "));
            }}
          />
        ))}
      </div>
    );
  } else if (field.type === "multilineString") {
    control = (
      <textarea
        value={current} rows={4}
        style={{ flex: 1, minWidth: 220, fontSize: 12, fontFamily: "Consolas, monospace" }}
        onChange={(e) => commitValue(e.target.value)}
      />
    );
  } else {
    control = (
      <input
        value={current}
        placeholder={field.description ?? ""}
        style={inputStyle}
        onChange={(e) => commitValue(e.target.value)}
      />
    );
  }

  return (
    <div
      style={{
        display: "flex", gap: 8, alignItems: "flex-start", padding: "4px 6px",
        borderRadius: 6, marginBottom: 3,
        background: highlight ? "rgba(251,191,36,0.16)" : dirty ? "rgba(59,130,246,0.08)" : undefined,
        border: highlight ? "1px solid #fbbf24" : "1px solid transparent",
      }}
    >
      <label style={{ width: nested ? 140 : 170, flexShrink: 0, margin: 0, paddingTop: 4 }}>
        <span style={{ color: dirty ? "#60a5fa" : "#9aa", fontSize: 11 }}>
          {field.label || field.field}
          {repeated ? " (pipe-separated)" : ""}
        </span>
        <span style={{ fontSize: 10, color: "#6b7280" }}>{field.field}</span>
      </label>
      {control}
      {dirty && onRevert && (
        <button className="secondary" style={{ fontSize: 11, padding: "2px 6px" }} onClick={onRevert} title="Revert this field to the loaded value">
          ↺
        </button>
      )}
    </div>
  );
}

function ScalarFieldRow({
  file, entry, field, enums, baselineFile, baselineEntry, highlight, onEdit,
}: {
  file: GameFile;
  entry: FaEntry;
  field: FieldTemplate;
  enums: EnumRegistry;
  baselineFile: GameFile | null;
  baselineEntry: FaEntry | null;
  highlight: boolean;
  onEdit: () => void;
}) {
  const values = getScalarValues(file, entry, field.field);
  const baselineValues = baselineFile && baselineEntry
    ? getScalarValues(baselineFile, baselineEntry, field.field) : null;
  const dirty = baselineValues !== null && (field.repeated
    ? baselineValues.join("|") !== values.join("|")
    : (baselineValues[0] ?? "") !== (values[0] ?? ""));
  const onChange = (next: string[]) => {
    if (field.repeated) setScalarValues(file, entry, field.field, next);
    else setScalarValue(file, entry, field.field, next[0] ?? "", values.length === 0 ? { quoted: field.quoted } : undefined);
    onEdit();
  };
  const onRevert = baselineValues
    ? () => {
        if (field.repeated) setScalarValues(file, entry, field.field, baselineValues);
        else setScalarValue(file, entry, field.field, baselineValues[0] ?? "");
        onEdit();
      }
    : undefined;
  return (
    <ScalarEditor
      field={field} values={values} enums={enums} onChange={onChange}
      onRevert={onRevert} dirty={dirty} highlight={highlight}
    />
  );
}

function BlockScalarRow({
  file, block, field, enums, highlight, onEdit,
}: {
  file: GameFile;
  block: FaBlockToken;
  field: FieldTemplate;
  enums: EnumRegistry;
  highlight: boolean;
  onEdit: () => void;
}) {
  const values = getBlockScalarValues(block, field.field);
  const eol = useMemo(() => {
    const m = /\r\n|\n|\r/.exec(file.originalText);
    return m ? m[0] : "\n";
  }, [file.originalText]);
  const onChange = (next: string[]) => {
    if (field.repeated) setScalarValuesInTokens(block.children, field.field, next, { lineEnding: eol });
    else setScalarValueInTokens(block.children, field.field, next[0] ?? "", {
      lineEnding: eol, ...(values.length === 0 ? { quoted: field.quoted } : {}),
    });
    onEdit();
  };
  return (
    <ScalarEditor
      field={field} values={values} enums={enums} onChange={onChange}
      highlight={highlight} nested
    />
  );
}

function BlockListField({
  file, entry, field, enums, highlight, onEdit, onStatus,
}: {
  file: GameFile;
  entry: FaEntry;
  field: FieldTemplate;
  enums: EnumRegistry;
  highlight: boolean;
  onEdit: () => void;
  onStatus: (text: string) => void;
}) {
  const blocks = getFieldBlocks(file, entry, field.field);
  const canAdd = field.type === "blockList" && !!field.blockName;
  const canRemove = field.type === "blockList" && !field.blockNamesFrom;
  if (field.type === "rawBlockList") {
    return (
      <div style={{ marginBottom: 8 }}>
        <b style={{ fontSize: 12 }}>{field.label}</b>
        {blocks.length === 0 && <div style={{ fontSize: 11, color: "#9aa" }}>No blocks.</div>}
        {blocks.map((block, i) => (
          <pre key={i} style={{ margin: "4px 0", padding: 8, background: "#11141a", borderRadius: 6, overflow: "auto", maxHeight: 180 }}>
            {serializeToken(block)}
          </pre>
        ))}
      </div>
    );
  }
  return (
    <div style={{ marginBottom: 10, borderLeft: "2px solid #2a2f37", paddingLeft: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <b style={{ fontSize: 12, color: highlight ? "#fbbf24" : "#e8eaed" }}>{field.label}</b>
        <span style={{ fontSize: 11, color: "#6b7280" }}>{blocks.length} block{blocks.length === 1 ? "" : "s"}</span>
        <span style={{ flex: 1 }} />
        {canAdd && (
          <button
            className="secondary" style={{ fontSize: 11 }}
            onClick={() => {
              const block = addFieldBlock(file, entry, field.field);
              if (block) { onStatus(`added ${block.key}`); onEdit(); }
            }}
          >
            + Add {field.blockName}
          </button>
        )}
      </div>
      {blocks.length === 0 && (
        <div style={{ fontSize: 11, color: "#9aa" }}>No {field.label} blocks in this entry.</div>
      )}
      {blocks.map((block, blockIndex) => (
        <div key={`${block.key}-${blockIndex}`} style={{ border: "1px solid #2a2f37", borderRadius: 6, padding: 6, marginBottom: 6, background: "#15191f" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
            <code style={{ fontSize: 11 }}>{block.key || `Stage ${blockIndex + 1}`}</code>
            {canRemove && (
              <button
                className="secondary" style={{ fontSize: 10, padding: "1px 5px" }}
                onClick={() => { if (removeFieldBlock(file, entry, field.field, blockIndex)) onEdit(); }}
              >
                remove
              </button>
            )}
          </div>
          {(field.fields ?? []).map((child) => {
            if (isCompoundField(child)) {
              return (
                <div key={child.field} style={{ fontSize: 11, color: "#6b7280" }}>
                  {child.label}: nested blocks are read-only here (use Raw text).
                </div>
              );
            }
            return (
              <BlockScalarRow
                key={child.field}
                file={file} block={block} field={child} enums={enums}
                highlight={highlight}
                onEdit={onEdit}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export interface GameDataFormProps {
  file: GameFile;
  entry: FaEntry;
  registry: TemplateRegistry;
  baselineText?: string;
  activeSection: string;
  onSectionChange: (section: string) => void;
  onEdit: () => void;
  onOpenClass: (className: string) => void;
  onStatus: (text: string) => void;
  highlightField?: string | null;
}

export default function GameDataForm({
  file, entry, registry, baselineText, activeSection, onSectionChange,
  onEdit, onOpenClass, onStatus, highlightField,
}: GameDataFormProps) {
  const enums = registry.enums;
  const template = entry.template;
  const dynamicFields = useMemo(() => findDynamicFieldInstances(file, entry), [file, entry, file.text]);
  const sectionList = useMemo(() => {
    const base = template.sections.length > 0
      ? template.sections
      : [{ title: "Fields", fields: template.fields.map(f => f.field) }];
    const sections = base.map(section => ({
      title: section.title,
      fields: fieldsForSection(template, section.fields),
    }));
    const covered = new Set(sections.flatMap(s => s.fields.map(f => f.field)));
    const remaining = [
      ...dynamicFields,
      ...template.fields.filter(f => !covered.has(f.field)),
    ];
    if (remaining.length > 0) sections.push({ title: "Other", fields: remaining });
    return sections;
  }, [template, dynamicFields]);

  const baseline = useMemo(() => {
    if (!baselineText) return null;
    try {
      const bytes = encodeFaText(baselineText, file.encoding, file.bom);
      const bFile = new GameFile({
        virtualPath: file.virtualPath, source: file.source, bytes, template: file.template,
      });
      const entries = listEntries(bFile, registry);
      const bEntry = entries.find(e => e.index === entry.index
        && (template.entryType !== "block" || e.block?.key.toLowerCase() === entry.block?.key.toLowerCase()))
        ?? entries[entry.index] ?? entries[0] ?? null;
      return bEntry ? { file: bFile, entry: bEntry } : null;
    } catch {
      return null;
    }
  }, [baselineText, file.virtualPath, file.encoding, file.bom, file.source, file.template, entry.index, entry.block?.key, registry, template.entryType]);

  if (template.fields.length === 0) {
    return (
      <div style={{ fontSize: 12, color: "#9aa", padding: 12 }}>
        This format is raw-preserved in this build. Use the <b>Raw</b> tab to edit its text.
      </div>
    );
  }

  const active = sectionList.find(s => s.title === activeSection) ?? sectionList[0];
  const activeFields = active?.fields ?? [];

  return (
    <div>
      <div className="tabs" style={{ marginBottom: 6 }}>
        {sectionList.map(section => (
          <button
            key={section.title}
            className={active?.title === section.title ? "" : "secondary"}
            style={{ fontSize: 12 }}
            onClick={() => onSectionChange(section.title)}
          >
            {section.title} ({section.fields.length})
          </button>
        ))}
      </div>
      {active?.title === "Other" && (
        <div style={{ fontSize: 11, color: "#9aa", marginBottom: 4 }}>
          Additional template fields not grouped in the main tabs.
        </div>
      )}
      <div>
        {activeFields.map(field => {
          const highlight = !!highlightField && field.field.toLowerCase() === highlightField.toLowerCase();
          if (field.type === "classList") {
            return (
              <div key={field.field} style={{ marginBottom: 8 }}>
                <ClassRoster
                  file={file} entry={entry} onEdit={onEdit}
                  onOpenClass={onOpenClass} onStatus={onStatus}
                />
              </div>
            );
          }
          if (isCompoundField(field)) {
            return (
              <BlockListField
                key={field.field}
                file={file} entry={entry} field={field} enums={enums}
                highlight={highlight} onEdit={onEdit} onStatus={onStatus}
              />
            );
          }
          return (
            <ScalarFieldRow
              key={field.field}
              file={file} entry={entry} field={field} enums={enums}
              baselineFile={baseline?.file ?? null}
              baselineEntry={baseline?.entry ?? null}
              highlight={highlight}
              onEdit={onEdit}
            />
          );
        })}
      </div>
    </div>
  );
}

export { sectionForField };
