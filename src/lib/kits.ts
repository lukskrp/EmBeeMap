// Hardcoded objective kits (Phase 3): hack terminal, capture point, payload checkpoint.
// Each kit is pure data — a pre-linked entity set dropped as one placed group.
// No generic kit machinery (locked decision); these three builders ARE the feature.
import type { Brush, EntityInstance } from "../types/entities";
import { boxBrush } from "./sample";
import { buildPlacedEntity } from "./palette";

export type V3 = [number, number, number];
export type KitId = "hack-terminal" | "capture-point" | "payload-checkpoint";
export type KitSide = 1 | 2;

export interface KitDef {
  id: KitId;
  label: string;
  description: string;
  /** Max horizontal footprint — ghost marker + drop sizing. */
  footprint: V3;
}

export const KIT_DEFS: KitDef[] = [
  {
    id: "hack-terminal",
    label: "Hack terminal",
    description: "USE-button trigger (5s) + console brush + siege objective, pre-linked.",
    footprint: [128, 128, 128]
  },
  {
    id: "capture-point",
    label: "Capture point",
    description: "Capture volume + counter (3 caps) + siege objective, pre-linked.",
    footprint: [256, 256, 160]
  },
  {
    id: "payload-checkpoint",
    label: "Payload checkpoint",
    description: "Touch trigger + extend-time (+30s) + checkpoint marker + objective.",
    footprint: [240, 96, 140]
  }
];

const KIT_BASE: Record<KitId, string> = {
  "hack-terminal": "hack",
  "capture-point": "cap",
  "payload-checkpoint": "check"
};

export function kitBase(kit: KitId): string {
  return KIT_BASE[kit];
}

export function kitDef(kit: KitId): KitDef {
  return KIT_DEFS.find((k) => k.id === kit)!;
}

/** Placement encoding shared by the palette, store, and viewport. */
export function kitRef(kit: KitId): string {
  return `kit:${kit}`;
}

export function isKitRef(s: string | null): s is string {
  return !!s && s.startsWith("kit:");
}

export function kitIdFromRef(ref: string): KitId | null {
  const id = ref.slice("kit:".length);
  return (KIT_DEFS.some((k) => k.id === id) ? id : null) as KitId | null;
}

/** First free stem: base, base2, base3… (checked against live targetnames). */
export function uniqueStem(entities: EntityInstance[], base: string): string {
  const taken = new Set<string>();
  for (const e of entities) {
    const tn = e.fields["targetname"];
    if (tn) taken.add(tn);
  }
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}${i}`)) i += 1;
  return `${base}${i}`;
}

export interface KitBuild {
  entities: EntityInstance[];
  groupName: string;
}

function brushEnt(
  classname: string,
  _origin: V3,
  fields: Record<string, string>,
  brushes: Brush[]
): EntityInstance {
  // Brush-entity origins stay at the world origin: this q3map2 build offsets
  // brushes by +origin at compile and the game adds origin again at runtime,
  // so any nonzero origin displaces the entity (2x origin). Point entities
  // are unaffected (no brushes to offset).
  const e = buildPlacedEntity(classname, [0, 0, 0], fields);
  e.origin = [0, 0, 0];
  e.fields["origin"] = "0 0 0";
  return { ...e, brushes };
}

/**
 * Build a kit at a ground drop point. Targetnames derive from `stem`
 * (uniqueStem per drop); links are fully pre-wired.
 */
export function buildKit(kit: KitId, origin: V3, opts: { stem: string; side: KitSide }): KitBuild {
  const [ox, oy, oz] = origin;
  const { stem, side } = opts;
  const S = String(side);
  switch (kit) {
    case "hack-terminal": {
      const console_ = brushEnt("func_usable", [ox, oy, oz], { targetname: stem, teamuser: S },
        [boxBrush([ox - 48, oy - 16, oz], [ox + 48, oy + 16, oz + 96], "textures/yavin/console01")]);
      const trigger = brushEnt("trigger_once", [ox, oy, oz],
        { targetname: `${stem}_trigger`, target: `${stem}_obj`, teamuser: S, usetime: "5000", spawnflags: "4" },
        [boxBrush([ox - 64, oy - 64, oz], [ox + 64, oy + 64, oz + 128], "system/trigger")]);
      const objective = buildPlacedEntity("info_siege_objective", [ox, oy, oz + 140],
        { targetname: `${stem}_obj`, objective: "1", side: S, icon: "gfx/mp/terminal" });
      return { entities: [console_, trigger, objective], groupName: `Hack ${stem}` };
    }
    case "capture-point": {
      // Attack/defend point (attacker caps once to complete): only Team S
      // captures tick the counter (target3), Team T recaps fire the
      // decomplete (target4) so a completed objective can be un-done.
      const trigger = brushEnt("trigger_capture", [ox, oy, oz],
        { targetname: `${stem}_cap`, target3: `${stem}_count`, target4: `${stem}_decomp`, usetime: "5000", spawnflags: "8" },
        [boxBrush([ox - 128, oy - 128, oz], [ox + 128, oy + 128, oz + 128], "system/trigger")]);
      const counter = buildPlacedEntity("target_counter", [ox + 160, oy, oz],
        { targetname: `${stem}_count`, target: `${stem}_obj`, count: "1" });
      const objective = buildPlacedEntity("info_siege_objective", [ox, oy, oz + 160],
        { targetname: `${stem}_obj`, objective: "2", side: S, icon: "gfx/mp/cap_point" });
      const decomplete = buildPlacedEntity("info_siege_decomplete", [ox - 160, oy, oz],
        { targetname: `${stem}_decomp`, objective: "2", side: S });
      return { entities: [trigger, counter, objective, decomplete], groupName: `Capture ${stem}` };
    }
    case "payload-checkpoint": {
      const trigger = brushEnt("trigger_once", [ox, oy, oz],
        { targetname: `${stem}_push`, target: `${stem}_extend`, teamuser: S, usetime: "0", spawnflags: "8" },
        [boxBrush([ox - 48, oy - 48, oz], [ox + 48, oy + 48, oz + 96], "system/trigger")]);
      const extend = buildPlacedEntity("target_extend_time", [ox + 120, oy, oz],
        { targetname: `${stem}_extend`, target: `${stem}_obj`, timeToAdd: "30", message: "Checkpoint reached! +30s" });
      const checkpoint = buildPlacedEntity("info_payload_checkpoint", [ox - 120, oy, oz],
        { targetname: `${stem}_check`, timeToAdd: "30", message: "Checkpoint reached! +30s" });
      const objective = buildPlacedEntity("info_siege_objective", [ox, oy, oz + 140],
        { targetname: `${stem}_obj`, objective: "3", side: S, icon: "gfx/mp/payload" });
      return { entities: [trigger, extend, checkpoint, objective], groupName: `Payload ${stem}` };
    }
  }
}
