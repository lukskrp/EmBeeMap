import { describe, expect, it } from "vitest";
import { parseMap, serializeMap, serializeMapForCompiler } from "../mapParser";
import { normalizeDecodedOrigins, ORIGIN_CUBE_SPAN, ORIGIN_CUBE_TOL } from "../importNormalize";

function boxBrush(min: [number, number, number], max: [number, number, number], tex: string): string {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const P = (x: number, y: number, z: number) => `( ${x} ${y} ${z} )`;
  const planes = [
    `${P(x0, y0, z0)} ${P(x0, y0, z1)} ${P(x0, y1, z0)}`,
    `${P(x1, y0, z0)} ${P(x1, y1, z0)} ${P(x1, y1, z1)}`,
    `${P(x0, y0, z0)} ${P(x0, y1, z0)} ${P(x1, y1, z0)}`,
    `${P(x0, y1, z0)} ${P(x0, y1, z1)} ${P(x1, y1, z1)}`,
    `${P(x0, y0, z0)} ${P(x1, y0, z0)} ${P(x1, y1, z0)}`,
    `${P(x0, y0, z1)} ${P(x0, y1, z1)} ${P(x1, y1, z1)}`
  ];
  return `{\n${planes.map((p) => `  ${p} ${tex} 0 0 0 1 1`).join("\n")}\n}`;
}

const ROOM = `{
// world comment
"classname" "worldspawn"
"sky" "skies/yavin"
${boxBrush([-64, -64, 0], [64, 64, 64], "textures/yavin/wall01")}
}
{
"classname" "light"
"origin" "0 0 100"
"light" "1000"
}
{
"classname" "trigger_once"
"targetname" "hack"
"target" "obj1"
"usetime" "5000"
${boxBrush([-16, -16, 0], [16, 16, 64], "system/trigger")}
}
{
"classname" "info_siege_objective"
"targetname" "obj1"
"origin" "0 0 40"
"objective" "1"
"side" "1"
}
`;

/** Axis-aligned bbox over every plane point of a brush (test helper). */
function bboxOf(brush: { planes: { p1: number[]; p2: number[]; p3: number[] }[] }): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of brush.planes) for (const pt of [p.p1, p.p2, p.p3]) {
    for (let a = 0; a < 3; a++) {
      if (pt[a]! < min[a]!) min[a] = pt[a]!;
      if (pt[a]! > max[a]!) max[a] = pt[a]!;
    }
  }
  return { min, max };
}

function stripIds(doc: ReturnType<typeof parseMap>["doc"]) {
  return {
    ...doc,
    entities: doc.entities.map(({ id: _id, ...rest }) => rest)
  };
}

describe("parseMap", () => {
  it("parses worldspawn + point and brush entities", () => {
    const { doc, warnings } = parseMap(ROOM, "t");
    expect(warnings).toEqual([]);
    expect(doc.worldspawn.classname).toBe("worldspawn");
    expect(doc.worldBrushes).toHaveLength(1);
    expect(doc.entities).toHaveLength(3);
    expect(doc.entities[0].classname).toBe("light");
    expect(doc.entities[0].origin).toEqual([0, 0, 100]);
    expect(doc.entities[1].brushes).toHaveLength(1);
    expect(doc.entities[1].brushes![0].planes).toHaveLength(6);
  });

  it("round-trips losslessly (modulo entity ids)", () => {
    const a = stripIds(parseMap(ROOM, "t").doc);
    const b = stripIds(parseMap(serializeMap(parseMap(ROOM, "t").doc), "t").doc);
    expect(b).toEqual(a);
  });

  it("keeps unknown classnames (forward-compat) with a parseable warning-free result", () => {
    const { doc } = parseMap(`{\n"classname" "worldspawn"\n}\n{\n"classname" "npc_custom_thing"\n"foo" "bar"\n}\n`, "t");
    expect(doc.entities[0].classname).toBe("npc_custom_thing");
    expect(serializeMap(doc)).toContain("npc_custom_thing");
  });

  it("preserves patchDef2 (world + entity) and still skips terrain with W105", () => {
    const patch = [
      "{",
      " patchDef2",
      " {",
      "  embeemap/gray",
      "  ( 2 2 0 0 0 )",
      "  (",
      "   ( ( 0 0 0 0 0 ) ( 64 0 16 0.5 0 ) )",
      "   ( ( 0 32 16 0 0.5 ) ( 64 32 32 0.5 0.5 ) )",
      "  )",
      " }",
      "}",
    ].join("\n");
    const { doc, warnings } = parseMap(
      `{\n"classname" "worldspawn"\n${patch}\n}\n{\n"classname" "func_static"\n${patch}\n}\n{\n"classname" "light"\n}\n`, "t");
    expect(warnings.some((w) => w.code === "W105")).toBe(false);
    expect(doc.worldPatches).toHaveLength(1);
    expect(doc.worldPatches![0]).toMatchObject({ width: 2, height: 2, shader: "embeemap/gray" });
    expect(doc.worldPatches![0].verts).toHaveLength(4);
    expect(doc.worldPatches![0].verts[3]).toEqual({ xyz: [64, 32, 32], uv: [0.5, 0.5] });
    expect(doc.entities).toHaveLength(2);
    expect(doc.entities[0].patches).toHaveLength(1);
    // Round-trip: serialize -> parse is stable (ids stripped).
    const a = stripIds(parseMap(serializeMap(doc), "t").doc);
    const b = stripIds(doc);
    expect(a).toEqual(b);
    // Terrain still skipped with W105.
    const terr = parseMap(
      `{\n"classname" "worldspawn"\n{\n terrain\n {\n  ( 1 1 1 )\n }\n}\n}\n{\n"classname" "light"\n}\n`, "t");
    expect(terr.warnings.some((w) => w.code === "W105")).toBe(true);
    expect(terr.doc.worldPatches).toEqual([]);
  });

  it("rejects malformed patchDef2 with E105 (truncated, bad header, oversize)", () => {
    const wrap = (body: string) => `{\n"classname" "worldspawn"\n{\n patchDef2\n {\n  embeemap/gray\n${body}\n }\n}\n}\n`;
    // Truncated grid: header promises 2x2, one vert present.
    expect(() => parseMap(wrap(`  ( 2 2 0 0 0 )\n  ( ( ( 0 0 0 0 0 ) ) )`), "t")).toThrow(/E105/);
    // Header with 4 ints.
    expect(() => parseMap(wrap(`  ( 2 2 0 0 )\n  (\n   ( ( 0 0 0 0 0 ) ( 1 0 0 0 0 ) )\n   ( ( 0 1 0 0 0 ) ( 1 1 0 0 0 ) )\n  )`), "t")).toThrow(/E105/);
    // Oversize width.
    expect(() => parseMap(wrap(`  ( 129 2 0 0 0 )\n  (\n  )`), "t")).toThrow(/E105/);
    // Non-finite coord.
    expect(() => parseMap(wrap(`  ( 2 2 0 0 0 )\n  (\n   ( ( NaN 0 0 0 0 ) ( 1 0 0 0 0 ) )\n   ( ( 0 1 0 0 0 ) ( 1 1 0 0 0 ) )\n  )`), "t")).toThrow(/E105/);
  });

  it("warns W111 on degenerate patches but preserves them", () => {
    const strip = [
      "{",
      " patchDef2",
      " {",
      "  embeemap/gray",
      "  ( 1 5 0 0 0 )",
      "  (",
      "   ( ( 0 0 0 0 0 ) ( 16 0 0 0.2 0 ) ( 32 0 0 0.4 0 ) ( 48 0 0 0.6 0 ) ( 64 0 0 0.8 0 ) )",
      "  )",
      " }",
      "}",
    ].join("\n");
    const { doc, warnings } = parseMap(`{\n"classname" "worldspawn"\n${strip}\n}\n`, "t");
    expect(doc.worldPatches).toHaveLength(1);
    expect(warnings.some((w) => w.code === "W111")).toBe(true);
  });

  it("compiler staging strips the patch shader prefix exactly once", () => {
    const { doc } = parseMap(
      `{\n"classname" "worldspawn"\n{\n patchDef2\n {\n  textures/embeemap/gray\n  ( 2 2 0 0 0 )\n  (\n   ( ( 0 0 0 0 0 ) ( 64 0 16 0.5 0 ) )\n   ( ( 0 32 16 0 0.5 ) ( 64 32 32 0.5 0.5 ) )\n  )\n }\n}\n}\n`, "t");
    const staged = serializeMapForCompiler(doc);
    expect(staged).toContain("\n      embeemap/gray\n");
    expect(staged).not.toContain("textures/textures/");
    // Editor serialization keeps the stored token verbatim.
    expect(serializeMap(doc)).toContain("textures/embeemap/gray");
  });

  it("parses q3map2 -convert output (F3 import shape): comments, brush groups, underscore keys, tab-indented planes", () => {
    const CONVERTED = [
      "// Generated by Q3Map2 (ydnar) -convert -format map",
      "// entity 0",
      "{",
      '"classname" "worldspawn"',
      '"message" "mymap"',
      '"_q3map2_cmdline" "-bsp -meta; -light -fast"',
      "// brush 0",
      "{",
      "\t( 0 0 0 ) ( 0 64 0 ) ( 64 64 0 ) kenney/light_floor 0 0 0 1 1 0 0 0",
      "\t( 0 0 16 ) ( 64 0 16 ) ( 64 64 16 ) kenney/light_floor 0 0 0 1 1 0 0 0",
      "\t( 0 0 0 ) ( 0 0 16 ) ( 0 64 16 ) kenney/light_floor 0 0 0 1 1 0 0 0",
      "\t( 64 0 0 ) ( 64 0 16 ) ( 64 64 16 ) kenney/light_floor 0 0 0 1 1 0 0 0",
      "\t( 0 64 0 ) ( 0 64 16 ) ( 64 64 16 ) kenney/light_floor 0 0 0 1 1 0 0 0",
      "\t( 64 64 0 ) ( 0 64 0 ) ( 0 0 0 ) kenney/light_floor 0 0 0 1 1 0 0 0",
      "}",
      "}",
      "// entity 1",
      "{",
      '"classname" "info_player_siegeteam1"',
      '"origin" "0 -350 8"',
      '"targetname" "t1spawn"',
      "}",
      "",
    ].join("\n");
    const { doc, warnings } = parseMap(CONVERTED, "work");
    expect(warnings).toEqual([]);
    expect(doc.worldspawn.message).toBe("mymap");
    expect(doc.worldBrushes).toHaveLength(1);
    expect(doc.worldBrushes[0].planes).toHaveLength(6);
    expect(doc.worldBrushes[0].planes[0].texture).toBe("kenney/light_floor");
    expect(doc.entities).toHaveLength(1);
    expect(doc.entities[0]).toMatchObject({ classname: "info_player_siegeteam1", origin: [0, -350, 8] });
  });

  it("converts an origin-cube entity faithfully, then normalizeDecodedOrigins restores authored geometry", () => {
    // Synthorg excerpt style (R1 probe): q3map2 -convert drops the
    // func_breakable origin key, emits a 16^3 system/origin cube brush
    // centered on the authored origin (64,32,0), and shifts the real
    // brush by +origin. Parse alone must stay faithful (cube kept as a
    // normal brush, no origin field invented); only the explicit
    // normalization pass restores the authored form.
    const cubeText = boxBrush([56, 24, -8], [72, 40, 8], "system/origin")
      .replaceAll("system/origin 0 0 0 1 1", "system/origin 32 32 0 0.25 0.25 0 0 0");
    const CONVERTED_ORIGIN = [
      "// Generated by Q3Map2 (ydnar) -convert -format map",
      "// entity 0",
      "{",
      '"classname" "worldspawn"',
      '"message" "mymap"',
      "// brush 0",
      boxBrush([0, 0, 0], [64, 64, 16], "kenney/light_floor"),
      "}",
      "// entity 1",
      "{",
      '"classname" "func_breakable"',
      '"health" "10"',
      "// brush 0",
      cubeText,
      "// brush 1",
      boxBrush([160, 0, 0], [224, 64, 64], "textures/embeemap/gray"),
      "}",
      "// entity 2",
      "{",
      '"classname" "info_player_deathmatch"',
      '"origin" "0 0 64"',
      "}",
      "",
    ].join("\n");
    const { doc, warnings } = parseMap(CONVERTED_ORIGIN, "work");
    expect(warnings).toEqual([]);
    const func = doc.entities.find((e) => e.classname === "func_breakable")!;
    expect(func).toBeTruthy();
    // Parse fidelity: cube present as a normal brush, no origin recovered.
    expect(func.fields.origin).toBeUndefined();
    expect(func.origin).toBeUndefined();
    expect(func.brushes).toHaveLength(2);
    expect(func.brushes![0].planes).toHaveLength(6);
    expect(func.brushes![0].planes.every((p) => p.texture === "system/origin")).toBe(true);
    const cubeBox = bboxOf(func.brushes![0]);
    expect(cubeBox).toEqual({ min: [56, 24, -8], max: [72, 40, 8] });
    expect(cubeBox.max.map((v, a) => v - cubeBox.min[a]!)).toEqual([ORIGIN_CUBE_SPAN, ORIGIN_CUBE_SPAN, ORIGIN_CUBE_SPAN]);
    expect(ORIGIN_CUBE_TOL).toBeGreaterThan(0);
    // Displaced (+64,+32,0 vs authored [96,-32,0]..[160,32,64]) as parsed.
    expect(bboxOf(func.brushes![1])).toEqual({ min: [160, 0, 0], max: [224, 64, 64] });

    const notes = normalizeDecodedOrigins(doc);
    expect(notes.length).toBeGreaterThan(0);
    // Authored form restored: cube dropped, geometry shifted back, origin set.
    expect(func.brushes).toHaveLength(1);
    expect(bboxOf(func.brushes![0])).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
    expect(func.brushes![0].planes.every((p) => p.texture !== "system/origin")).toBe(true);
    expect(func.fields.origin).toBe("64 32 0");
    expect(func.origin).toEqual([64, 32, 0]);
    // Point entities and worldspawn are untouched by the pass.
    const point = doc.entities.find((e) => e.classname === "info_player_deathmatch")!;
    expect(point.origin).toEqual([0, 0, 64]);
    expect(point.fields.origin).toBe("0 0 64");
    expect(doc.worldBrushes).toHaveLength(1);
    // Idempotent: a second pass is a no-op.
    expect(normalizeDecodedOrigins(doc)).toEqual([]);
    expect(bboxOf(func.brushes![0])).toEqual({ min: [96, -32, 0], max: [160, 32, 64] });
  });

  it("rejects unbalanced braces and missing classname", () => {
    expect(() => parseMap(`{ "classname" "x" `, "t")).toThrow(/E101/);
    expect(() => parseMap(`{\n"classname" "worldspawn"\n}\n{\n"foo" "bar"\n}\n`, "t")).toThrow(/E102/);
    expect(() => parseMap(`{\n"classname" "light"\n}\n`, "t")).toThrow(/E103/);
  });
  it("compiler serialization strips one textures/ prefix per brush face, keeps system/ and kv lines", () => {
    const { doc } = parseMap(ROOM, "t");
    const text = serializeMapForCompiler(doc);
    expect(text).toContain(" yavin/wall01 ");
    expect(text).toContain(" system/trigger ");
    expect(text).not.toMatch(/textures\/textures\//);
    expect(text).not.toMatch(/textures\/yavin\/wall01/);
    // worldspawn keys (sky etc.) are untouched
    expect(text).toContain('"sky" "skies/yavin"');
  });
});
