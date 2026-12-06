import { describe, expect, it } from "vitest";
import { parseMap, serializeMap, serializeMapForCompiler } from "../mapParser";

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

  it("skips patchDef2 blocks with W105 and parses the rest", () => {
    const { doc, warnings } = parseMap(
      `{\n"classname" "worldspawn"\n{\n patchDef2\n {\n  ( 1 1 1 )\n }\n}\n}\n{\n"classname" "light"\n}\n`, "t");
    expect(warnings.some((w) => w.code === "W105")).toBe(true);
    expect(doc.entities).toHaveLength(1);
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
