// One-shot capture-zone builder: a working objective area in a single call.
// Wires the stock capture-point kit (trigger + counter + objective +
// decomplete, pre-linked), adds the in-house hologram beacon the kit lacks
// (trigger target2), stamps the glowing floor octagon that marks the area,
// optionally hangs a light above it, and adds the missing Objective2 siege
// entries both sides need (attacker final 0, defender final -1) — exactly the
// combination the manual build converged on. Everything is declared in the
// summary; dry-run previews it without writing. Requires walkable floor
// under the drop point (run support-scan first if unsure).
import { buildKit, kitBase, type KitSide } from "../../../src/lib/kits";
import { buildPlacedEntity } from "../../../src/lib/palette";
import { boxBrush } from "../../../src/lib/sample";
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";
import { brushBoxOp } from "./box";
import { siegeObjectiveAddOp } from "./siege";
import { walkTops, inPoly2D } from "./support";

export interface CaptureZoneArgs {
  at: V3;
  side?: 1 | 2;
  stem?: string;
  size?: number;
  height?: number;
  radius?: number;
  usetime?: number;
  spawnflags?: number;
  texture?: string;
  light?: number;
  allowOverlap?: boolean;
}

const r8 = (v: number): number => Math.round(v / 8) * 8;
const r1 = (v: number): number => Math.round(v * 10) / 10;

const DERIVED = ["", "_cap", "_count", "_obj", "_decomp", "_holo"];

function intIn(v: number | undefined, def: number, lo: number, hi: number, name: string): number {
  const n = v === undefined ? def : v;
  if (!Number.isInteger(n) || n < lo || n > hi) {
    throw new CodedError("USAGE", `--${name} must be an integer ${lo}..${hi} (got ${v})`);
  }
  return n;
}

export function captureZoneOp(proj: LoadedProject, a: CaptureZoneArgs): Record<string, unknown> {
  const side = (a.side ?? 1) as KitSide;
  if (side !== 1 && side !== 2) throw new CodedError("USAGE", "--side must be 1 or 2");
  const size = r8(a.size ?? 256);
  if (size < 64 || size > 1024) throw new CodedError("USAGE", "--size must be 64..1024");
  const height = r8(a.height ?? 128);
  if (height < 32 || height > 512) throw new CodedError("USAGE", "--height must be 32..512");
  const radius = r8(a.radius ?? 112);
  if (radius < 32 || radius > 512) throw new CodedError("USAGE", "--radius must be 32..512");
  const usetime = intIn(a.usetime, 5000, 0, 60000, "usetime");
  const spawnflags = intIn(a.spawnflags, 8, 0, 255, "spawnflags");
  const texture = (a.texture ?? "textures/kenney/light_floor").trim();
  if (!texture || /\s/.test(texture)) throw new CodedError("USAGE", "--texture must be a single shader key");
  const light = intIn(a.light, 0, 0, 100000, "light");
  normalizeEditorArrays(proj.file);

  // Unique stem: none of the derived targetnames may be taken.
  const taken = new Set<string>();
  for (const e of proj.file.mapDoc.entities) {
    const tn = e.fields?.["targetname"];
    if (tn) taken.add(tn);
  }
  let stem: string;
  if (a.stem !== undefined) {
    stem = a.stem.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(stem)) {
      throw new CodedError("USAGE", `--stem must match [A-Za-z][A-Za-z0-9_]* (got "${a.stem}")`);
    }
    const clash = DERIVED.map((s) => `${stem}${s}`).find((t) => taken.has(t));
    if (clash) throw new CodedError("USAGE", `targetname "${clash}" is already taken — pick another --stem`);
  } else {
    const base = kitBase("capture-point");
    stem = base;
    let i = 2;
    while (DERIVED.some((s) => taken.has(`${stem}${s}`))) {
      stem = `${base}${i++}`;
    }
  }

  // Walkable floor under the drop point (tolerant of sloppy at.z).
  const [ox, oy, oz] = a.at;
  const tops = walkTops(proj.file.mapDoc.worldBrushes);
  let floorZ: number | null = null;
  for (const t of tops) {
    if (t.z > oz + 1 || !inPoly2D(ox, oy, t.poly)) continue;
    if (floorZ === null || t.z > floorZ) floorZ = t.z;
  }
  if (floorZ === null) {
    const buried = tops.some((t) => t.z > oz + 1 && inPoly2D(ox, oy, t.poly));
    throw new CodedError(
      "VALIDATION",
      buried
        ? `refused: drop point [${ox}, ${oy}, ${oz}] is inside solid geometry`
        : `refused: no walkable floor under [${ox}, ${oy}, ${oz}] (run support-scan first)`
    );
  }
  const fz = r1(floorZ);

  // Siege Objective2 entries both sides need (attacker counts, defender marks).
  const siegePatched: string[] = [];
  const other = (side === 1 ? 2 : 1) as 1 | 2;
  for (const [tm, final, goal] of [
    [`team${side}`, 0, `ACCOMPLISH: capture ${stem}`],
    [`team${other}`, -1, `DEFEND: ${stem}`],
  ] as ["team1" | "team2", 0 | -1, string][]) {
    const blockName: string = proj.file.siege.teams[tm];
    const block = proj.file.siege.blocks[blockName];
    if (!block) throw new CodedError("USAGE", `no siege block "${blockName}" for ${tm}`);
    if (!block.Objectives.some((o) => o.index === 2)) {
      siegeObjectiveAddOp(proj, { team: tm, index: 2, goalname: goal, final });
      siegePatched.push(`${blockName}:Objective2`);
    }
  }

  // Stock kit, then the pieces the kit lacks: sized trigger, holo link.
  const { entities } = buildKit("capture-point", [ox, oy, fz], { stem, side });
  const trigger = entities.find((e) => e.classname === "trigger_capture");
  if (!trigger) throw new CodedError("USAGE", "internal: kit did not produce a trigger_capture");
  trigger.fields["usetime"] = String(usetime);
  trigger.fields["spawnflags"] = String(spawnflags);
  trigger.fields["target2"] = `${stem}_holo`;
  const h = size / 2;
  trigger.brushes = [boxBrush([ox - h, oy - h, fz], [ox + h, oy + h, fz + height], "system/trigger")];
  const at = (dx: number, dy: number, dz: number): V3 => [r1(ox + dx), r1(oy + dy), r1(fz + dz)];
  for (const e of entities) {
    if (e.classname === "target_counter") e.origin = at(size / 2 + 32, 0, 0);
    if (e.classname === "info_siege_objective") e.origin = at(0, 0, Math.round(size * 0.625));
    if (e.classname === "info_siege_decomplete") e.origin = at(-(size / 2 + 32), 0, 0);
    if (e.origin) e.fields["origin"] = `${e.origin[0]} ${e.origin[1]} ${e.origin[2]}`;
  }
  const holo = buildPlacedEntity("misc_hologram", at(0, 0, 94), {
    target: `${stem}_cap`,
    targetname: `${stem}_holo`,
  });
  entities.push(holo);
  let lightId: string | null = null;
  if (light > 0) {
    const lamp = buildPlacedEntity("light", at(0, 0, 208), { light: String(light) });
    entities.push(lamp);
    lightId = lamp.id;
  }
  for (const e of entities) proj.file.mapDoc.entities.push(e);

  // Glowing floor octagon: 8 yawed bars, proven corner-safe proportions.
  const chord = 2 * radius * Math.sin(Math.PI / 8);
  const L = Math.max(16, r8(chord * 0.75));
  const W = 8, H = 8;
  const mid = radius * Math.cos(Math.PI / 8);
  const ringAt: V3[] = [];
  for (let k = 0; k < 8; k++) {
    const ang = ((22.5 + k * 45) * Math.PI) / 180;
    const mx = Math.round((ox + mid * Math.cos(ang)) / 8) * 8;
    const my = Math.round((oy + mid * Math.sin(ang)) / 8) * 8;
    const yaw = ((Math.round(22.5 + k * 45 + 90) % 360) + 360) % 360;
    brushBoxOp(proj, {
      min: [mx - L / 2, my - W / 2, fz],
      max: [mx + L / 2, my + W / 2, fz + H],
      texture,
      yaw,
      allowOverlap: a.allowOverlap === true,
    });
    ringAt.push([mx, my, fz]);
  }

  // Editor group, mirroring place-kit.
  const groups = proj.file.editor?.groups ?? [];
  let n = groups.length + 1;
  let gid = `g_cli${n}`;
  const takenIds = new Set(groups.map((g) => g.id));
  while (takenIds.has(gid)) {
    n += 1;
    gid = `g_cli${n}`;
  }
  groups.push({ id: gid, name: `Capture ${stem}`, memberIds: entities.map((e) => e.id) });
  if (proj.file.editor) proj.file.editor.groups = groups;
  else proj.file.editor = { groups };

  const tbb = brushBBox(trigger.brushes![0]);
  return {
    kind: "capture-zone",
    stem,
    side,
    floorZ: fz,
    trigger: {
      id: trigger.id,
      targetname: `${stem}_cap`,
      bbox: tbb ? { min: [...tbb.min] as V3, max: [...tbb.max] as V3 } : null,
    },
    entities: entities.map((e) => ({ id: e.id, classname: e.classname, targetname: e.fields?.["targetname"] ?? null })),
    ring: { bars: 8, radius, texture, at: ringAt },
    light: lightId,
    siegePatched,
    group: gid,
  };
}
