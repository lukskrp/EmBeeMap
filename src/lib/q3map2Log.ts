// q3map2 compile-log parser + entity linker.
// Turns the -v / default q3map2 output into clickable entries:
// click an entry -> the related map entity is selected (by entity number or nearest origin).
// See specs/q3map2-log-spec.md.

import type { MapDoc } from "../types/entities";

export type LogSeverity = "error" | "warning" | "info";
export type LogStage = "bsp" | "vis" | "light" | "q3map2" | "unknown";

export interface LogEntry {
  id: number;
  severity: LogSeverity;
  stage: LogStage;
  /** Stable machine code: LEAK, LIMIT, ENTITY_LINK, TEXTURE, MODEL, ... */
  code: string;
  message: string;
  entityNum?: number;
  brushNum?: number;
  origin?: [number, number, number];
  /** 1-based source line in the raw log. */
  line: number;
  raw: string;
}

const STAGE_PATTERNS: [RegExp, LogStage][] = [
  [/^--+\s*bsp\s*--+/i, "bsp"],
  [/^--+\s*vis\s*--+/i, "vis"],
  [/^--+\s*light\s*--+/i, "light"],
  [/^-----+\s*(bsp|vis|light|model)/i, "unknown"], // refined below by keyword
  [/q3map2/i, "q3map2"]
];

const ORIGIN_RE = /\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/;
const ENTITY_RE = /\bentity\s*(?:#|number|num\.?|no\.?)?\s*(\d+)/i;
const BRUSH_RE = /\bbrush\s*(?:#|number|num\.?)?\s*(\d+)/i;

function classify(message: string): { severity: LogSeverity; code: string } {
  const m = message.toLowerCase();
  if (/\bleak/.test(m)) return { severity: "error", code: "LEAK" };
  if (/max_map_|limit exceeded|overflow/i.test(message)) return { severity: "error", code: "LIMIT" };
  if (/no target|dangling|targetname|target /.test(m) && /target/.test(m)) return { severity: "error", code: "ENTITY_LINK" };
  if (/texture|shader|image|can't find .*tga|missing/i.test(m)) return { severity: "warning", code: "TEXTURE" };
  if (/model.*not found|could not load.*md3|glm/i.test(m)) return { severity: "warning", code: "MODEL" };
  if (/^warning|^warn\b|warning:/i.test(message)) return { severity: "warning", code: "WARNING" };
  if (/^error|error:|failed|could not|can't |cannot|bad |invalid|unexpected|unbalanced/i.test(message)) {
    return { severity: "error", code: "ERROR" };
  }
  if (/\bwarning\b/i.test(message)) return { severity: "warning", code: "WARNING" };
  return { severity: "info", code: "INFO" };
}

export function parseQ3Map2Log(text: string): LogEntry[] {
  const lines = text.split(/\r?\n/);
  let stage: LogStage = "unknown";
  const entries: LogEntry[] = [];
  lines.forEach((raw, i) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    for (const [re, s] of STAGE_PATTERNS) {
      if (re.test(trimmed)) {
        if (s !== "unknown") stage = s;
        else if (/bsp/i.test(trimmed)) stage = "bsp";
        else if (/vis/i.test(trimmed)) stage = "vis";
        else if (/light/i.test(trimmed)) stage = "light";
      }
    }
    // Skip pure progress spam ("... 45%") unless it carries a warning.
    if (/^\.*\s*\d+\s*%/.test(trimmed) && !/warning|error/i.test(trimmed)) return;
    // Skip chatty success lines.
    if (/^wrote .*\.bsp|^writing .*|^done|^connecting|^-q3map2/i.test(trimmed) && !/warning|error/i.test(trimmed)) {
      entries.push({ id: entries.length, severity: "info", stage, code: "INFO", message: trimmed, line: i + 1, raw });
      return;
    }
    const { severity, code } = classify(trimmed);
    if (severity === "info" && entries.length > 0) {
      // Collapse long info runs: keep stage headers, timing, totals.
      if (!/seconds|entities|brushes|triangles|portal|clusters|nodes|leaves/i.test(trimmed)) return;
    }
    const em = ENTITY_RE.exec(trimmed);
    const bm = BRUSH_RE.exec(trimmed);
    const om = ORIGIN_RE.exec(trimmed);
    entries.push({
      id: entries.length,
      severity,
      stage,
      code: severity === "info" ? "INFO" : code,
      message: trimmed.length > 300 ? trimmed.slice(0, 300) + "…" : trimmed,
      entityNum: em ? Number(em[1]) : undefined,
      brushNum: bm ? Number(bm[1]) : undefined,
      origin: om ? [Number(om[1]), Number(om[2]), Number(om[3])] : undefined,
      line: i + 1,
      raw
    });
  });
  return entries;
}

/**
 * Resolve a log entry to a map entity id.
 * q3map2 numbers entities with worldspawn = 0, so entity N -> doc.entities[N-1].
 * Otherwise fall back to the nearest entity origin within 512 units.
 */
export function findEntityForEntry(doc: MapDoc, e: LogEntry): string | null {
  if (e.entityNum !== undefined) {
    if (e.entityNum === 0) return null; // worldspawn
    const inst = doc.entities[e.entityNum - 1];
    return inst ? inst.id : null;
  }
  if (e.origin) {
    let best: string | null = null;
    let bestD = 512;
    for (const inst of doc.entities) {
      if (!inst.origin) continue;
      const d = Math.hypot(inst.origin[0] - e.origin[0], inst.origin[1] - e.origin[1], inst.origin[2] - e.origin[2]);
      if (d < bestD) { bestD = d; best = inst.id; }
    }
    return best;
  }
  return null;
}
