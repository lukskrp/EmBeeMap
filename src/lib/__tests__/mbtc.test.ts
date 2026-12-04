import { describe, expect, it } from "vitest";
import { createDefaultTeamConfig, parseMbtc, serializeMbtc } from "../mbtc";

describe("mbtc", () => {
  it("serializes then parses back identically", () => {
    const cfg = {
      ...createDefaultTeamConfig("Sample_Rebels", "Rebels"),
      timePeriod: 32,
      euAllowed: 1 as const,
      classes: [
        { className: "soldier_a", subclasses: ["soldier_a_vet"] },
        { className: "soldier_b", subclasses: [] }
      ]
    };
    const { text, errors } = serializeMbtc(cfg);
    expect(errors).toEqual([]);
    expect(text.length).toBeLessThan(4096);
    expect(parseMbtc(text, cfg.fileName)).toEqual(cfg);
  });

  it("accepts quoted and bare values", () => {
    const cfg = parseMbtc('name Rebels\nTimePeriod "32"\nEUAllowed 0\nClasses\n{\nclass1 foo\n}\n', "X");
    expect(cfg.name).toBe("Rebels");
    expect(cfg.timePeriod).toBe(32);
    expect(cfg.classes).toEqual([{ className: "foo", subclasses: [] }]);
  });

  it("enforces engine rules (name, classes, 4096 cap)", () => {
    expect(serializeMbtc({ ...createDefaultTeamConfig("X", ""), }).errors.length).toBeGreaterThan(0);
    expect(serializeMbtc({ ...createDefaultTeamConfig("X", "X"), classes: [] }).errors.join()).toMatch(/no allowable classes/);
    const big = createDefaultTeamConfig("X", "X");
    big.classes = [{ className: "c".repeat(5000), subclasses: [] }];
    expect(serializeMbtc(big).errors.join()).toMatch(/4096/);
  });
});
