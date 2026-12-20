import { boxBrush } from "../../../src/lib/sample";
import type { Brush, MapDoc } from "../../../src/types/entities";
import { CodedError } from "../envelope";

const TRIGGER = "system/trigger";
const WATER = "textures/embeemap_gameplay/water";
const METAL = "textures/embeemap_starter/metal";

// JA surfaceflags.h. The compiler defaults unknown shaders to solid. Use
// the editor's canonical trigger name, and a private water material whose
// translucent pass needs no image assets (the renderer supplies $whiteimage).
export const gameplayMaterials = [
  {
    name: `textures/${TRIGGER}`, contents: 0x400, file: "embeemap_trigger",
    shader: `surfaceparm nonsolid
  surfaceparm trigger
  surfaceparm nodraw
  surfaceparm noimpact
  surfaceparm nomarks
  surfaceparm nolightmap`,
  },
  {
    name: WATER, contents: 0x4, file: "embeemap_water",
    shader: `surfaceparm nonsolid
  surfaceparm water
  surfaceparm nonopaque
  surfaceparm trans
  surfaceparm nolightmap
  cull disable
  {
    map $whiteimage
    blendFunc blend
    rgbGen const ( 0.08 0.49 0.65 )
    alphaGen const 0.52
  }`,
  },
] as const;

/** Game-relative PK3 extras; prefer any existing indexed shader at compile time. */
export function gameplayShaders(doc: MapDoc, existing?: ReadonlyMap<string, unknown>) {
  const used = new Set<string>();
  const visit = (brush: Brush) => {
    for (const p of brush.planes) used.add(p.texture.toLowerCase().replace(/^textures\//, ""));
  };
  doc.worldBrushes.forEach(visit);
  for (const e of doc.entities) e.brushes?.forEach(visit);
  return gameplayMaterials
    .filter(m => used.has(m.name.slice("textures/".length)) && !existing?.has(m.name))
    .map(m => ({
      path: `shaders/${m.file}.shader`,
      data: new TextEncoder().encode(`${m.name}\n{\n  ${m.shader}\n}\n`),
    }));
}

function invalid(reason: string): never {
  throw new CodedError("USAGE", `gameplay: ${reason}`);
}

function dimension(value: unknown, key: string, min = 1, max = 8192): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    invalid(`${key} must be a finite number in [${min}, ${max}]`);
  }
  return value;
}

export function gameplay(part: unknown): { brushes: MapDoc["worldBrushes"]; entities: MapDoc["entities"] } {
  if (!part || typeof part !== "object" || Array.isArray(part)) invalid("expected a part object");
  const p = part as Record<string, unknown>;
  const { kind, id, at } = p;
  if (kind !== "door" && kind !== "elevator" && kind !== "water" && kind !== "death" && kind !== "shaft") {
    invalid("unknown kind");
  }
  const keys = ["kind", "at", "id", "width", "height"];
  if (kind === "door") keys.push("mode", "speed", "wait");
  else keys.push("length");
  if (kind === "elevator") keys.push("speed");
  for (const key of Object.keys(p)) if (!keys.includes(key)) invalid(`unknown ${kind} option: ${key}`);
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,48}$/.test(id)) invalid("id must be 1–48 letters, digits, _ or -");
  if (!Array.isArray(at) || at.length !== 3) invalid("at must be [x,y,z]");
  const [x, y, z] = [0, 1, 2].map(i => dimension(at[i], `at[${i}]`, -32768, 32768));
  const mover = kind === "door" || kind === "elevator";
  const w = dimension(p.width, "width", mover ? 48 : 1);
  const h = dimension(p.height, "height", mover ? 64 : kind === "shaft" ? 2 : 1);
  const y0 = y - w / 2, y1 = y + w / 2;
  const brushes: Brush[] = [];
  const entities: MapDoc["entities"] = [];
  const name = `emb_${id}`;
  const add = (classname: string, suffix: string, brush: Brush, fields: Record<string, string>) => {
    // This compiler expects absolute plane points and a zero brush-entity origin.
    entities.push({ id: `${name}_${suffix}`, classname, origin: [0, 0, 0],
      fields: { classname, origin: "0 0 0", ...fields }, brushes: [brush] });
  };
  const hurt = (brush: Brush) => add("trigger_hurt", "hurt", brush, { dmg: "99999", spawnflags: "8" });
  // Use_BinaryMover reverses a mover when fired mid-travel. Include the
  // 50 ms delayed start and server-frame slack in the repeat interval.
  const control = (suffix: string, brush: Brush, travel: number, use: boolean) =>
    add("trigger_multiple", suffix, brush, {
      target: name, spawnflags: use ? "5" : "1", wait: String(Math.ceil((travel + 0.25) * 100) / 100),
      ...(kind === "door" ? { doorTrigger: "1" } : {}),
    });

  if (kind === "door") {
    const { mode } = p;
    if (mode !== "automatic-double" && mode !== "automatic" && mode !== "button") invalid("invalid door mode");
    const speed = p.speed === undefined ? 320 : dimension(p.speed, "speed", 1, 4096);
    const wait = p.wait === undefined ? 3 : dimension(p.wait, "wait", 0.1, 3600);
    const double = mode === "automatic-double";
    const leaf = (suffix: string, lo: number, hi: number, angle: string) =>
      add("func_door", suffix, boxBrush([x - 8, lo, z], [x + 8, hi, z + h], "textures/kenney/dark_door"), {
        targetname: name, ...(double ? { team: name } : {}), angle, lip: "0",
        speed: String(speed), wait: String(wait), dmg: "-1", linear: "1",
      });
    // G_FindTeams consolidates the shared targetname onto the master.
    if (double) leaf("left", y0, y, "270");
    leaf("right", double ? y : y0, y1, "90");
    control("approach", boxBrush([x - 96, y0, z], [x + 96, y1, z + h], TRIGGER),
      (double ? w / 2 : w) / speed, mode === "button");
  } else {
    const length = dimension(p.length, "length", kind === "elevator" ? 48 : 1);
    const x0 = x - length / 2, x1 = x + length / 2;
    if (kind === "elevator") {
      const speed = p.speed === undefined ? 200 : dimension(p.speed, "speed", 1, 4096);
      // SP_func_plat subtracts height from the authored (upper) stop.
      // Touch_Plat holds it there while occupied; it returns when vacated.
      add("func_plat", "platform", boxBrush([x0, y0, z + h - 16], [x1, y1, z + h], METAL),
        { targetname: name, height: String(h), speed: String(speed), dmg: "0" });
      for (const stop of [z, z + h]) {
        // Extend beyond the rim so a player on either landing can call it.
        control(stop === z ? "lower" : "upper",
          boxBrush([x0 - 24, y0 - 24, stop], [x1 + 24, y1 + 24, stop + 8], TRIGGER), h / speed, true);
      }
    } else if (kind === "shaft") {
      const b = z - h;
      brushes.push(
        boxBrush([x0 - 16, y0 - 16, b - 16], [x1 + 16, y1 + 16, b], METAL),
        boxBrush([x0 - 16, y0 - 16, b], [x0, y1 + 16, z], METAL),
        boxBrush([x1, y0 - 16, b], [x1 + 16, y1 + 16, z], METAL),
        boxBrush([x0, y0 - 16, b], [x1, y0, z], METAL),
        boxBrush([x0, y1, b], [x1, y1 + 16, z], METAL),
      );
      hurt(boxBrush([x0, y0, b], [x1, y1, b + Math.min(h / 2, 96)], TRIGGER));
    } else if (kind === "water") {
      brushes.push(boxBrush([x0, y0, z], [x1, y1, z + h], WATER));
    } else {
      hurt(boxBrush([x0, y0, z], [x1, y1, z + h], TRIGGER));
    }
  }
  for (const b of [...brushes, ...entities.flatMap(e => e.brushes ?? [])]) {
    for (const p of b.planes) if ([p.p1, p.p2, p.p3].some(v => v.some(c => Math.abs(c) > 32768))) {
      invalid("geometry exceeds world bounds");
    }
  }
  return { brushes, entities };
}
