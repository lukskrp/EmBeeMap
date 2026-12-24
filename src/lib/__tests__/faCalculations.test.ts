import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FaDocument } from "../fa/document";
import { GameFile } from "../gameData/gameFile";
import { listEntries } from "../gameData/format";
import { BUILTIN_TEMPLATE_REGISTRY } from "../gameData/registry";
import {
  computeHeuristicPower, computePointBuy, DEFAULT_POWER_PROFILE,
} from "../gameData/power";
import {
  calculateResourceRegeneration, DEFAULT_CLASS_RESOURCES,
} from "../gameData/resources";
import {
  findUnboundSpecials, grantedAttributeMap, resolveBoundSpecials,
} from "../gameData/specials";
import {
  extractExistingLore, generateClassDescription,
} from "../gameData/description";

const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);

function mbch(text: string): GameFile {
  return new GameFile({
    virtualPath: "ext_data/mb2/character/_Test.mbch",
    source: { kind: "loose", path: "ext_data/mb2/character/_Test.mbch" },
    bytes: new TextEncoder().encode(text),
    template: BUILTIN_TEMPLATE_REGISTRY.getByExtension(".mbch")!,
  });
}

function fixture(path: string): GameFile {
  return new GameFile({
    virtualPath: path,
    source: { kind: "loose", path },
    bytes: new Uint8Array(readFileSync(new URL(path, root))),
    template: BUILTIN_TEMPLATE_REGISTRY.getByExtension(".mbch")!,
  });
}

describe("point-buy budget", () => {
  const text = [
    "ClassInfo", "{",
    "\tname \"_Budget\"",
    "\tisCustomBuild 1",
    "\tmbPoints 20",
    "\thasCustomSpec 2",
    "\tc_att_skill_0 MB_ATT_BLASTER",
    "\tc_att_names_0 \"Blaster\"",
    "\tc_att_ranks_0 \"0,4,10\"",
    "\tc_att_skill_16 MB_ATT_HEALTH",
    "\tc_att_names_16 \"Health\"",
    "\tc_att_ranks_16 \"0,2,4\"",
    "}", "",
  ].join("\n");

  it("sums max spend over custom slots and compares with mbPoints", () => {
    const result = computePointBuy(FaDocument.parse(text));
    expect(result).toMatchObject({
      isCustomBuild: true, pointsTotal: 20, pointsSpent: 20, pointsRemaining: 0,
      slotsUsed: 2, archetypes: 2, overBudget: false,
    });
    expect(result.slots.map(s => [s.index, s.skill, s.maxSpend])).toEqual([
      [0, "MB_ATT_BLASTER", 14], [16, "MB_ATT_HEALTH", 6],
    ]);
    const over = computePointBuy(FaDocument.parse(text.replace("mbPoints 20", "mbPoints 10")));
    expect(over).toMatchObject({ pointsTotal: 10, pointsSpent: 20, pointsRemaining: -10, overBudget: true });
  });

  it("ignores slots when the class is not a custom build", () => {
    const result = computePointBuy(FaDocument.parse(text.replace("isCustomBuild 1", "isCustomBuild 0")));
    expect(result).toMatchObject({ isCustomBuild: false, pointsSpent: 0, slotsUsed: 0, overBudget: false });
  });
});

describe("heuristic power estimate", () => {
  it("computes the documented weighted score for the minimal fixture", () => {
    const doc = fixture("fixtures/mbch/minimal.mbch").document;
    const result = computeHeuristicPower(doc);
    // maxhealth 100*0.10 + maxarmor 50*0.08 + default forceregen 1*10
    // + 1 weapon*12 + 1 force level*14 + 1 attribute level*8 = 58
    expect(result.score).toBe(58);
    expect(result.components.find(c => c.id === "weapons")).toEqual({ id: "weapons", raw: 1, contribution: 12 });
    expect(result.components.find(c => c.id === "forcepowers")).toEqual({ id: "forcepowers", raw: 1, contribution: 14 });
  });

  it("accepts a tunable profile", () => {
    const doc = fixture("fixtures/mbch/minimal.mbch").document;
    const profile = DEFAULT_POWER_PROFILE.map(c => c.id === "weapons" ? { ...c, weight: 20 } : c);
    expect(computeHeuristicPower(doc, profile).score).toBe(66);
  });

  it("counts tokens and levels, skipping zero/empty values", () => {
    const doc = FaDocument.parse([
      "ClassInfo", "{", "\tname \"P\"",
      "\tweapons WP_BLASTER|WP_MELEE|0",
      "\tforcepowers FP_PUSH,2|FP_PULL",
      "\tattributes MB_ATT_BLASTER,3|MB_ATT_ARMOUR,2",
      "}", "",
    ].join("\n"));
    const result = computeHeuristicPower(doc);
    expect(result.components.find(c => c.id === "weapons")?.raw).toBe(2);
    expect(result.components.find(c => c.id === "forcepowers")?.raw).toBe(5);
    expect(result.components.find(c => c.id === "attributes")?.raw).toBe(5);
  });
});

describe("resource regeneration estimates", () => {
  it("resolves class defaults and Force regeneration from forceregen", () => {
    const jedi = mbch("ClassInfo\n{\n\tname \"J\"\n\tMBClass MB_CLASS_JEDI\n}\n");
    const entry = listEntries(jedi)[0];
    const result = calculateResourceRegeneration(jedi, entry)!;
    expect(result.resource).toBe("RESOURCE_FORCE");
    expect(result.source).toBe("class-default");
    expect(result.resourceLevel).toBe(0);
    expect(result.rates.resting).toBeCloseTo(1000 / 150, 6);
    expect(result.rates.meditating).toBeCloseTo(3 * 1000 / 150, 6);
    expect(result.customRegenPerSecond).toBe(0);

    const fast = mbch("ClassInfo\n{\n\tname \"J2\"\n\tMBClass MB_CLASS_JEDI\n\tforceregen 2\n}\n");
    const fastResult = calculateResourceRegeneration(fast, listEntries(fast)[0])!;
    expect(fastResult.rates.resting).toBeCloseTo(1000 / 75, 6);
    expect(fastResult.rates.meditating).toBeCloseTo(3 * 1000 / 75, 6);
  });

  it("uses the background resource switch for energy, battery, stamina, fuel, rage and supply", () => {
    const commander = mbch("ClassInfo\n{\n\tname \"C\"\n\tMBClass MB_CLASS_COMMANDER\n}\n");
    expect(calculateResourceRegeneration(commander, listEntries(commander)[0])!.rates.resting).toBe(5);

    const sbd = mbch("ClassInfo\n{\n\tname \"S\"\n\tMBClass MB_CLASS_SBD\n}\n");
    expect(calculateResourceRegeneration(sbd, listEntries(sbd)[0])).toMatchObject({
      resource: "RESOURCE_BATTERY", resourceLevel: 0,
      rates: { resting: 1, firingResting: -2, firingRunning: -5, lowPower: 2 },
    });
    const recharged = mbch("ClassInfo\n{\n\tname \"S2\"\n\tMBClass MB_CLASS_SBD\n\tattributes MB_ATT_RECHARGE,3\n}\n");
    expect(calculateResourceRegeneration(recharged, listEntries(recharged)[0])).toMatchObject({
      resource: "RESOURCE_BATTERY", resourceLevel: 3,
      rates: { resting: 4, firingResting: 2, firingRunning: -1, lowPower: 8 },
    });

    const clone = mbch("ClassInfo\n{\n\tname \"Cl\"\n\tMBClass MB_CLASS_CLONETROOPER\n}\n");
    expect(calculateResourceRegeneration(clone, listEntries(clone)[0])!.rates).toMatchObject({ resting: 3, firingRunning: 2 });
    const cloneRank = mbch("ClassInfo\n{\n\tname \"Cl2\"\n\tMBClass MB_CLASS_CLONETROOPER\n\tattributes MB_ATT_STAMINA,2\n}\n");
    expect(calculateResourceRegeneration(cloneRank, listEntries(cloneRank)[0])!.rates).toMatchObject({ resting: 7, firingRunning: 4 });

    const mando = mbch("ClassInfo\n{\n\tname \"M\"\n\tMBClass MB_CLASS_MANDALORIAN\n\tattributes MB_ATT_FUELREGEN,2\n}\n");
    expect(calculateResourceRegeneration(mando, listEntries(mando)[0])).toMatchObject({
      resource: "RESOURCE_FUEL", resourceLevel: 2, rates: { resting: 2 },
    });

    const wookiee = mbch("ClassInfo\n{\n\tname \"W\"\n\tMBClass MB_CLASS_WOOKIE\n}\n");
    expect(calculateResourceRegeneration(wookiee, listEntries(wookiee)[0])!.rates).toMatchObject({
      resting: 0, outOfCombat: -1,
    });

    const supply = mbch("ClassInfo\n{\n\tname \"Sup\"\n\tMBClass MB_CLASS_SOLDIER\n\tresource RESOURCE_SUPPLY\n}\n");
    expect(calculateResourceRegeneration(supply, listEntries(supply)[0])).toMatchObject({
      resource: "RESOURCE_SUPPLY", source: "explicit", rates: { resting: 6 },
    });
  });

  it("adds custom resource regen and keeps unknown explicit resources at the class default", () => {
    const custom = mbch("ClassInfo\n{\n\tname \"R\"\n\tMBClass MB_CLASS_JEDI\n\tresourceRegenAmount 4\n\tresourceRegenRate 500\n}\n");
    expect(calculateResourceRegeneration(custom, listEntries(custom)[0])!.customRegenPerSecond).toBe(8);
    const unknown = mbch("ClassInfo\n{\n\tname \"U\"\n\tMBClass MB_CLASS_SOLDIER\n\tresource RESOURCE_BANANA\n}\n");
    expect(calculateResourceRegeneration(unknown, listEntries(unknown)[0])).toMatchObject({
      resource: "RESOURCE_NONE", source: "class-default", rates: { resting: 0 },
    });
    expect(DEFAULT_CLASS_RESOURCES.MB_CLASS_SBD).toBe("RESOURCE_BATTERY");
  });
});

describe("class specials", () => {
  it("extracts attributes from attributes and custom-build skill slots", () => {
    const file = mbch([
      "ClassInfo", "{", "\tname \"Attrs\"",
      "\tattributes MB_ATT_DASH,2|MB_ATT_BLASTER,1",
      "\tisCustomBuild 1", "\tc_att_skill_0 MB_ATT_STAMINA", "}", "",
    ].join("\n"));
    const entry = listEntries(file)[0];
    const map = grantedAttributeMap(file, entry);
    expect(map.get("MB_ATT_DASH")).toBe(2);
    expect(map.get("MB_ATT_BLASTER")).toBe(1);
    expect(map.get("MB_ATT_STAMINA")).toBe(1);
  });

  it("resolves explicit specials with class defaults for omitted slots", () => {
    const wookiee = mbch("ClassInfo\n{\n\tname \"W\"\n\tMBClass MB_CLASS_WOOKIE\n}\n");
    const entry = listEntries(wookiee)[0];
    expect(resolveBoundSpecials(wookiee, entry)).toEqual(["EAS_HI_FURY", "EAS_HI_BARGE"]);
    const overridden = mbch("ClassInfo\n{\n\tname \"W2\"\n\tMBClass MB_CLASS_WOOKIE\n\tspecial1 EAS_NONE\n}\n");
    expect(resolveBoundSpecials(overridden, listEntries(overridden)[0])).toEqual(["EAS_HI_BARGE"]);
    const soldier = mbch("ClassInfo\n{\n\tname \"S\"\n\tMBClass MB_CLASS_SOLDIER\n}\n");
    expect(resolveBoundSpecials(soldier, listEntries(soldier)[0])).toEqual([]);
  });

  it("reports abilities that have no special exposing them", () => {
    const soldier = mbch("ClassInfo\n{\n\tname \"S\"\n\tMBClass MB_CLASS_SOLDIER\n\tattributes MB_ATT_DASH,1\n}\n");
    expect(findUnboundSpecials(soldier, listEntries(soldier)[0])).toEqual([
      { attribute: "MB_ATT_DASH", requiredSpecials: ["EAS_HI_DASH"], boundSpecials: [], mbClass: "MB_CLASS_SOLDIER" },
    ]);
    const bound = mbch("ClassInfo\n{\n\tname \"S2\"\n\tMBClass MB_CLASS_SOLDIER\n\tattributes MB_ATT_DASH,1\n\tspecial1 EAS_HI_DASH\n}\n");
    expect(findUnboundSpecials(bound, listEntries(bound)[0])).toEqual([]);
    const wookiee = mbch("ClassInfo\n{\n\tname \"W\"\n\tMBClass MB_CLASS_WOOKIE\n\tattributes MB_ATT_WOOKIEE_FURY,1\n}\n");
    expect(findUnboundSpecials(wookiee, listEntries(wookiee)[0])).toEqual([]);
  });
});

describe("description generation", () => {
  const text = [
    "ClassInfo", "{", "\tname \"Demo\"",
    "\tweapons WP_BLASTER|WP_MELEE",
    "\tforcepowers FP_PUSH,2",
    "\tattributes MB_ATT_BLASTER,1",
    "\tholdables HI_SEEKER",
    "\tforcepool 100",
    "\tforceregen 1.5",
    "\tc_att_names_0 \"Custom Blast\"",
    "\tdescription \"Old lore\nDetails:\nPreserved lore line.\nSecond line.\"",
    "}", "",
  ].join("\n");

  it("extracts only the last Details section as lore", () => {
    expect(extractExistingLore("Details:\nfirst\nDetails:\nsecond\nthird")).toBe("second\nthird");
    expect(extractExistingLore("No details here")).toBe("");
    expect(extractExistingLore(undefined)).toBe("");
  });

  it("generates a deterministic description and keeps existing lore", () => {
    const doc = FaDocument.parse(text);
    const before = doc.serialize();
    const generated = generateClassDescription(doc, BUILTIN_TEMPLATE_REGISTRY.enums);
    expect(generated).toContain("Demo");
    expect(generated).toContain("Weapons:");
    expect(generated).toContain("Blaster");
    expect(generated).toContain("Melee");
    expect(generated).toContain("Force Attributes:");
    expect(generated).toContain("Push (2)");
    expect(generated).toContain("Blaster (1)");
    expect(generated).toContain("Inventory:");
    expect(generated).toContain("Seeker");
    expect(generated).toContain("Force Pool: (100)");
    expect(generated).toContain("Force Pool Regen: (1.5)");
    expect(generated).toContain("Abilities:");
    expect(generated).toContain("Custom Blast");
    expect(generated).toContain("Details:");
    expect(generated).toContain("Preserved lore line.");
    expect(generated).toContain("Second line.");
    expect(generated).not.toContain("Old lore");
    expect(generateClassDescription(doc, BUILTIN_TEMPLATE_REGISTRY.enums)).toBe(generated);
    expect(doc.serialize()).toBe(before);
  });
});
