import type { Brush, BrushPlane } from "../../../src/types/entities";
import type { V3 } from "../../../src/lib/gizmo";
import { CodedError } from "../envelope";

const deck = ["length", "width", "height"];
const shell = [...deck, "thickness", "openingWidth", "openingHeight"];
const arc = ["radius", "thickness", "height", "segments", "angle", "start"];
export const ARCHITECTURE_PARAMS = {
  stairs: [...deck, "steps"],
  ramp: deck,
  cylinder: ["radius", "height", "segments"],
  ring: arc,
  curve: arc,
  room: shell,
  corridor: shell,
  bridge: deck,
  catwalk: deck,
  arch: [...deck, "thickness", "segments"],
  "spiral-stairs": ["radius", "width", "thickness", "height", "steps", "angle", "start"],
  vault: [...deck, "spring", "rise", "segments", "thickness"],
  column: ["width", "height", "base", "capital"],
} as const;
type Kind = keyof typeof ARCHITECTURE_PARAMS;
export const ARCHITECTURE_KINDS = Object.keys(ARCHITECTURE_PARAMS) as Kind[];

type Point = [number, number];
function invalid(message: string): never {
  throw new CodedError("USAGE", `architecture: ${message}`);
}

function direction(degrees: number): Point {
  const radians = (degrees % 360) * Math.PI / 180;
  const clean = (n: number) => Math.abs(n) < 1e-14 ? 0 : n;
  return [clean(Math.cos(radians)), clean(Math.sin(radians))];
}

/**
 * Required kind and at:[x,y,z] (bottom center / radial axis). Optional yaw
 * in degrees CCW about Z and texture. All dimensions are outer map units.
 * - stairs (steps), ramp: rise height over length along +X; width along Y.
 * - bridge, catwalk: solid deck of the specified height.
 * - room, corridor: thickness on floor, ceiling and walls. Both X ends
 *   closed/open respectively unless given centered openingWidth and/or
 *   openingHeight (from floor surface; omitted dimension spans the interior).
 * - cylinder: radius to corners, segments around the full perimeter.
 * - ring, curve: outer radius, radial thickness, segments over angle
 *   (360/90 degrees respectively), start measured CCW from local +X.
 * - spiral-stairs: same radial convention, steps over angle (default 360),
 *   width (or thickness) measured inward; height is total rise.
 * - arch: length through opening, width across semicircular crown, total
 *   height, uniform thickness, segments around the half circle.
 * - vault: length along X; elliptical ceiling inside width, springing at
 *   `spring`, rising `rise`, up to `height`; segments per side. Omit
 *   thickness to fill above the soffit, or give a rib depth below it.
 * - column: square pillar with wider base and capital, total height.
 */
export function architecture(part: unknown): Brush[] {
  if (!part || typeof part !== "object" || Array.isArray(part)) invalid("expected a part object");
  const p = part as Record<string, unknown>;
  if (typeof p.kind !== "string" || !Object.hasOwn(ARCHITECTURE_PARAMS, p.kind)) {
    invalid(`kind must be one of ${ARCHITECTURE_KINDS.join(", ")}`);
  }
  const kind = p.kind as Kind;
  const allowed = new Set(["kind", "at", "yaw", "texture", ...ARCHITECTURE_PARAMS[kind]]);
  for (const key of Object.keys(p)) if (!allowed.has(key)) invalid(`unknown ${kind} option ${key}`);
  if (!Array.isArray(p.at) || p.at.length !== 3 || ![p.at[0], p.at[1], p.at[2]].every(Number.isFinite)) {
    invalid("at must be three finite coordinates");
  }
  const at = p.at as V3;
  const shader = p.texture === undefined ? "yavin/wall01" : p.texture;
  if (typeof shader !== "string" || !/^[\w.+-]+(?:\/[\w.+-]+)*$/.test(shader)) {
    invalid("texture must be a nonempty shader path");
  }
  const texture = shader;
  function number(key: string, fallback: number): number {
    const n = p[key] === undefined ? fallback : p[key];
    if (typeof n !== "number" || !Number.isFinite(n)) invalid(`${key} must be finite`);
    return n;
  }
  function size(key: string, fallback: number): number {
    const n = number(key, fallback);
    if (n < 1 || n > 65536) invalid(`${key} must be 1..65536`);
    return n;
  }
  function count(key: string, fallback: number, min = 1): number {
    const n = number(key, fallback);
    if (!Number.isInteger(n) || n < min || n > 128) invalid(`${key} must be an integer ${min}..128`);
    return n;
  }

  const [cos, sin] = direction(number("yaw", 0));
  const brushes: Brush[] = [];
  function world([x, y, z]: V3): V3 {
    const v: V3 = [at[0] + (x * cos - y * sin), at[1] + (x * sin + y * cos), at[2] + z];
    if (v.some(n => !(Math.abs(n) <= 32768))) invalid("geometry exceeds world bounds");
    return v;
  }
  // Extrude a CCW convex outline in a right-handed local frame. Like
  // sample.boxBrush, (p2-p1) × (p3-p1) points INTO the solid. Only actual
  // vertices are used, so editor point-based bounds include every corner.
  function prism(points: Point[], lo: number, hi: number, axis: "z" | "x" | "y" = "z") {
    if (hi - lo < 1) invalid("brush depth must be at least one unit");
    const layer = (d: number) => points.map(([u, v]) =>
      world(axis === "z" ? [u, v, d] : axis === "x" ? [d, u, v] : [v, d, u]));
    const a = layer(lo), b = layer(hi);
    function plane(p1: V3, p2: V3, p3: V3): BrushPlane {
      return { p1: [...p1], p2: [...p2], p3: [...p3], texture,
        xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 };
    }
    const planes = [plane(a[0], a[1], a[2]), plane(b[0], b[2], b[1])];
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      const [x, y] = points[i], [u, v] = points[j], [s, t] = points[(j + 1) % points.length];
      // Reject collapsed edges and near-collinear turns before .map rounding.
      const edge = Math.hypot(u - x, v - y);
      if (edge < 0.1 || (u - x) * (t - y) - (v - y) * (s - x) < 0.01 * edge) {
        invalid("degenerate outline; increase dimensions or reduce segments");
      }
      planes.push(plane(a[i], b[i], a[j]));
    }
    brushes.push({ planes });
  }
  function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    if (x1 - x0 < 1 || y1 - y0 < 1) invalid("brush dimensions must be at least one unit");
    prism([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1);
  }

  const isShell = kind === "room" || kind === "corridor";
  const height = size("height", kind === "bridge" || kind === "catwalk" ? 16 :
    kind === "vault" ? 240 : kind === "column" ? 192 :
    isShell || kind === "spiral-stairs" ? 256 : kind === "arch" ? 192 : 128);
  const length = size("length", isShell ? 512 : kind === "arch" ? 32 : 256);
  const width = size("width", kind === "room" ? 512 : kind === "corridor" ? 192 :
    kind === "vault" ? 320 : kind === "column" ? 32 : 128);
  const x = length / 2, y = width / 2;
  if (kind === "bridge" || kind === "catwalk") {
    box(-x, x, -y, y, 0, height);
  } else if (kind === "stairs") {
    const steps = count("steps", 8);
    for (let i = 0; i < steps; i++) {
      box(-x + length * i / steps, -x + length * (i + 1) / steps, -y, y, 0, height * (i + 1) / steps);
    }
  } else if (kind === "ramp") {
    prism([[0, -x], [height, x], [0, x]], -y, y, "y");
  } else if (isShell) {
    const t = size("thickness", 16);
    const inner = y - t, ceiling = height - t;
    if (inner < 0.5 || height - 2 * t < 1 || (kind === "room" && length - 2 * t < 1)) {
      invalid("thickness leaves no interior");
    }
    box(-x, x, -y, y, 0, t);
    box(-x, x, -y, y, ceiling, height);
    box(-x, x, -y, -inner, t, ceiling);
    box(-x, x, inner, y, t, ceiling);
    const open = kind === "corridor" || p.openingWidth !== undefined || p.openingHeight !== undefined;
    const gap = open ? size("openingWidth", 2 * inner) / 2 : 0;
    const lintel = open ? t + size("openingHeight", ceiling - t) : t;
    if (gap > inner || lintel > ceiling) invalid("opening exceeds interior dimensions");
    if ((gap < inner || lintel < ceiling) && length - 2 * t < 1) invalid("end walls leave no interior");
    for (const end of [-x, x - t]) {
      if (open && gap < inner) {
        box(end, end + t, -inner, -gap, t, lintel);
        box(end, end + t, gap, inner, t, lintel);
      }
      if (lintel < ceiling) box(end, end + t, -inner, inner, lintel, ceiling);
    }
  } else if (kind === "vault") {
    const spring = number("spring", 160), rise = number("rise", 64);
    const n = count("segments", 2, 1);
    const rib = p.thickness === undefined ? undefined : size("thickness", 12);
    if (spring < 1 || rise < 1 || spring + rise >= height) {
      invalid("vault spring and rise must leave the crown below height");
    }
    const point = (i: number): Point => {
      const t = i / n;
      return [(width / 2) * t, spring + rise * Math.sqrt(Math.max(0, 1 - t * t))];
    };
    for (let i = 0; i < 2 * n; i++) {
      const [y0, z0] = point(i - n), [y1, z1] = point(i + 1 - n);
      if (z0 === z1) continue;
      const outline: Point[] = rib === undefined
        ? [[y0, z0], [y1, z1], [y1, height], [y0, height]]
        : [[y0, z0], [y0, z0 - rib], [y1, z1 - rib], [y1, z1]];
      prism(outline, -x, x, "x");
    }
  } else if (kind === "column") {
    const base = size("base", 16), capital = size("capital", 16);
    if (base + capital >= height) invalid("base and capital must leave a shaft");
    box(-y - 4, y + 4, -y - 4, y + 4, 0, base);
    box(-y, y, -y, y, base, height - capital);
    box(-y - 4, y + 4, -y - 4, y + 4, height - capital, height);
  } else {
    const arch = kind === "arch", spiral = kind === "spiral-stairs";
    const radius = arch ? y : size("radius", spiral ? 192 : 128);
    const sweep = arch ? 180 : number("angle", kind === "curve" ? 90 : 360);
    const start = number("start", 0) % 360;
    const n = spiral ? count("steps", 16) : count("segments", arch || kind === "curve" ? 8 : 16,
      kind === "cylinder" ? 3 : arch ? 2 : 1);
    if (sweep <= 0 || sweep > 360 || sweep / n >= 180) invalid("angle must be (0,360] and each segment below 180 degrees");
    const base = arch ? height - radius : 0;
    function vertex(r: number, i: number): Point {
      let angle = i === n && sweep === 360 ? start : start + sweep * i / n;
      // Include the crown vertex so even an odd segment count reaches height.
      if (arch && n % 2) {
        const crown = Math.floor(n / 2);
        angle = i <= crown ? 90 * i / crown : 90 + 90 * (i - crown) / (n - crown);
      }
      const [c, s] = direction(angle);
      return [r * c, base + r * s];
    }
    if (kind === "cylinder") {
      prism(Array.from({ length: n }, (_, i) => vertex(radius, i)), 0, height);
    } else {
      if (spiral && p.width !== undefined && p.thickness !== undefined) invalid("choose width or thickness");
      const t = spiral && p.width !== undefined ? width : size("thickness", spiral ? radius / 2 : 16);
      const inner = radius - t;
      if (inner < 1) invalid("radial thickness must leave an inner radius of at least one unit");
      if (arch) {
        if (base < 0) invalid("arch height must be at least half the width");
        if (base > 0) {
          box(-x, x, -radius, -inner, 0, base);
          box(-x, x, inner, radius, 0, base);
        }
      }
      for (let i = 0; i < n; i++) {
        const outline = [vertex(radius, i), vertex(radius, i + 1), vertex(inner, i + 1), vertex(inner, i)];
        if (arch) prism(outline, -x, x, "x");
        else prism(outline, 0, spiral ? height * (i + 1) / n : height);
      }
    }
  }
  return brushes;
}
