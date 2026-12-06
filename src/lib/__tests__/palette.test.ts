import { describe, expect, it } from "vitest";
import { buildPalette, buildPlacedEntity, filterPalette, isNpcClassname, npcDropFields } from "../palette";
import { getEntityDef } from "../registry";

describe("toolbox palette", () => {
  const pal = buildPalette();

  it("lists registry points + the full NPC roster, never brush kinds", () => {
    const names = pal.map((e) => e.classname);
    expect(names).toContain("light");
    expect(names).toContain("info_player_siegeteam1");
    expect(names).toContain("NPC_spawner");
    expect(names).toContain("NPC_Stormtrooper");
    expect(names).toContain("NPC_Chewbacca");
    for (const e of pal) {
      expect(getEntityDef(e.classname)?.kind).not.toBe("brush");
    }
    expect(names).not.toContain("trigger_once");
    expect(names).not.toContain("func_usable");
    // deterministic order: registry points sorted by (category, classname),
    // then roster NPCs in roster-group order
    const points = pal.filter((e) => e.kind === "entity");
    const npcs = pal.filter((e) => e.kind === "npc");
    expect(points.map((e) => e.classname)).toEqual(
      [...points]
        .sort((a, b) => a.category.localeCompare(b.category) || a.classname.localeCompare(b.classname))
        .map((e) => e.classname));
    expect(npcs.length).toBeGreaterThan(70);
  });

  it("filters on classname, hint, and category", () => {
    expect(filterPalette(pal, "")).toHaveLength(pal.length);
    const storm = filterPalette(pal, "storm");
    expect(storm.map((e) => e.classname)).toContain("NPC_Stormtrooper");
    expect(filterPalette(pal, "STORM").length).toBe(storm.length);
    const wookiee = filterPalette(pal, "wookiee");
    expect(wookiee.map((e) => e.classname)).toContain("NPC_Chewbacca");
    const cat = filterPalette(pal, "spawns/team1");
    expect(cat.length).toBeGreaterThan(0);
    expect(cat.every((e) => e.category.toLowerCase().includes("spawns/team1"))).toBe(true);
    expect(filterPalette(pal, "zzz-no-such-thing")).toHaveLength(0);
  });

  it("stamps NPC side + behavior, guarding the behavior value", () => {
    expect(npcDropFields(1, "patrol")).toEqual({ sim_side: "1", sim_behavior: "patrol" });
    expect(npcDropFields(2, "wander")).toEqual({ sim_side: "2", sim_behavior: "wander" });
    expect(npcDropFields(1, "dance")).toEqual({ sim_side: "1", sim_behavior: "guard" });
  });

  it("builds placed entities with synced origin string", () => {
    const e = buildPlacedEntity("NPC_Stormtrooper", [11.6, -3.2, 64], npcDropFields(2, "guard"));
    expect(e.origin).toEqual([12, -3, 88]); // +24 NPC ground lift
    expect(e.fields["origin"]).toBe("12 -3 88");
    expect(e.fields["sim_side"]).toBe("2");
    expect(e.fields["classname"]).toBe("NPC_Stormtrooper");
    expect(e.id).toMatch(/^e_p/);
  });

  it("lifts NPC spawn markers 24u so feet land on the drop surface", () => {
    const npc = buildPlacedEntity("NPC_Stormtrooper", [0, 0, 16], {});
    expect(npc.origin).toEqual([0, 0, 40]);
    expect(npc.fields["origin"]).toBe("0 0 40");
    const spawner = buildPlacedEntity("NPC_spawner", [8, 8, 8], {});
    expect(spawner.origin).toEqual([8, 8, 32]);
    const lamp = buildPlacedEntity("light", [0, 0, 16], {});
    expect(lamp.origin).toEqual([0, 0, 16]);
  });

  it("recognizes NPC classnames", () => {
    expect(isNpcClassname("NPC_Stormtrooper")).toBe(true);
    expect(isNpcClassname("NPC_spawner")).toBe(true);
    expect(isNpcClassname("light")).toBe(false);
  });
});
