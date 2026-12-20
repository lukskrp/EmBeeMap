import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import type { Brush, MapDoc } from "../../../src/types/entities";

interface Section {
  start: number;
  end: number;
  requiredWidth: number;
  kind: string;
}

interface Run {
  id: string;
  origin: V3;
  sign: number;
  sections: Section[];
}

interface Limit {
  object: string;
  station: number;
}

/** Null means unbounded (no solid in that projection). Stations are hub-relative. */
export interface SectionMeasurement extends Section {
  runId: string;
  minWidth: number | null;
  minHeadroom: number | null;
  widthLimit: Limit | null;
  headroomLimit: Limit | null;
}

const widthHeight = 128, requiredHeadroom = 160;

/** Exact for straight X runs and generated axis-aligned box brushes whose
 * plane points are box corners. Not a hull test for slopes or arbitrary MAP
 * planes. Movers (including open doors) have a separate sweep check. */
export function checkSections(doc: MapDoc, runs: Run[]): {
  errors: string[]; measurements: SectionMeasurement[];
} {
  const errors: string[] = [], measurements: SectionMeasurement[] = [];
  const solids: { min: V3; max: V3; object: string }[] = [];
  function add(b: Brush, object: string) {
    if (b.planes.some(p => /(?:^|\/)(water|trigger|areaportal|origin)(?:[_/\d]|$)/i.test(p.texture) ||
      ((p.contents ?? 0) & 0x404) !== 0)) return;
    const bounds = brushBBox(b);
    if (bounds) solids.push({ ...bounds, object });
  }
  doc.worldBrushes.forEach((b, i) => add(b, `world[${i}]`));
  for (const e of doc.entities) {
    if (/^(trigger_|func_(water|door|plat|train|elevator)\b)/i.test(e.classname)) continue;
    e.brushes?.forEach((b, i) => add(b, `${e.classname} ${e.id}[${i}]`));
  }

  for (const { id, origin: [x, y, z], sign, sections } of runs) {
    const rows: SectionMeasurement[] = sections.map(section => ({
      ...section, runId: id, minWidth: null, minHeadroom: null, widthLimit: null, headroomLimit: null,
    }));
    for (const { min, max, object } of solids) {
      if (max[2] <= z) continue;
      const height = Math.max(0, min[2] - z);
      const crossesCentre = min[1] < y && y < max[1];
      const inStrip = height < widthHeight;
      if (!inStrip && !crossesCentre) continue;
      // The nearer side constrains both halves of a centred passage. Each
      // box contributes constant clearance over its entire projected span.
      const width = 2 * Math.max(0, min[1] - y, y - max[1]);
      const a = sign * (min[0] - x), b = sign * (max[0] - x);
      for (const row of rows) {
        const lo = Math.max(row.start, Math.min(a, b)), hi = Math.min(row.end, Math.max(a, b));
        if (lo >= hi) continue; // touching the next opening is allowed
        const station = (lo + hi) / 2;
        if (inStrip && width < (row.minWidth ?? Infinity)) {
          row.minWidth = width;
          row.widthLimit = { object, station };
        }
        if (crossesCentre && height < (row.minHeadroom ?? Infinity)) {
          row.minHeadroom = height;
          row.headroomLimit = { object, station };
        }
      }
    }
    for (const row of rows) {
      const label = `${id} ${row.kind} [${row.start}, ${row.end}]`;
      if (row.widthLimit && row.minWidth !== null && row.minWidth < row.requiredWidth) {
        errors.push(`${label}: width ${row.minWidth} < ${row.requiredWidth} at station ${row.widthLimit.station} (${row.widthLimit.object})`);
      }
      if (row.headroomLimit && row.minHeadroom !== null && row.minHeadroom < requiredHeadroom) {
        errors.push(`${label}: headroom ${row.minHeadroom} < ${requiredHeadroom} at station ${row.headroomLimit.station} (${row.headroomLimit.object})`);
      }
      measurements.push(row);
    }
  }
  return { errors, measurements };
}
