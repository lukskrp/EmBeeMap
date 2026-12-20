import { describe, expect, it } from "vitest";
import { DETAIL_CHOICES, resolveDetail } from "../src/ops/detail-options";
import { layoutOptions, presetNames } from "../src/ops/layout-options";

function rejects(input: unknown) {
  expect(() => layoutOptions(input)).toThrowError(expect.objectContaining({ code: "USAGE" }));
}

describe("layout detailing", () => {
  it("defaults to v2 and keeps v1 explicit", () => {
    const defaults = layoutOptions(undefined);
    expect(defaults).toEqual(layoutOptions({ version: 2 }));
    expect(defaults.detailing).toEqual({
      level: "decorated", corridorWidth: "auto", corridorProfile: "auto", pillars: "auto",
      ceilingRibs: "auto", utilityDetail: "auto", lightingStyle: "auto",
    });
    expect(layoutOptions({ version: 1 })).toEqual({ ...defaults, version: 1 });
    for (const detailing of [{}, null, { level: "decorated" }]) rejects({ version: 1, detailing });
    for (const version of [null, 0, 1.5, 3, "2", true]) rejects({ version });
  });

  it("checks the group, exact keys and each choice without coercion", () => {
    for (const detailing of [null, false, "auto", [], { width: "wide" }, { constructor: true }]) rejects({ detailing });
    for (const [key, choices] of Object.entries(DETAIL_CHOICES)) {
      for (const value of [null, false, 1, {}, [choices[0]], "", "unknown", choices[0].toUpperCase()]) {
        rejects({ detailing: { [key]: value } });
      }
      for (const value of choices) {
        const o = layoutOptions({ detailing: { [key]: value } });
        if (value !== "auto") expect(resolveDetail(o, "main")).toMatchObject({ [key]: value });
      }
    }
  });

  it("permits plain blockout controls and independent width only", () => {
    const plain = { level: "blockout", corridorWidth: "wide", corridorProfile: "rectangular",
      pillars: "none", ceilingRibs: "none", utilityDetail: "none", lightingStyle: "neutral" };
    for (const detailing of [plain, { level: "blockout", corridorWidth: "wide" }]) {
      expect(resolveDetail(layoutOptions({ detailing }), "alternative")).toEqual(plain);
    }
    for (const override of [{ corridorProfile: "arched" }, { pillars: "single" }, { ceilingRibs: "low" },
      { utilityDetail: "high" }, { lightingStyle: "emergency" }]) {
      rejects({ detailing: { level: "blockout", ...override } });
    }
  });

  it.each(presetNames)("resolves every role independently of size for %s", preset => {
    const wide = ["reactor-complex", "industrial-complex", "hangar-complex"].includes(preset);
    for (const size of ["small", "large"]) {
      const o = layoutOptions({ preset, size });
      expect(resolveDetail(o, "main").corridorWidth).toBe(wide ? "wide" : "medium");
      expect(resolveDetail(o, "alternative").corridorWidth).toBe("narrow");
      for (const role of ["main", "alternative", "maintenance"] as const) {
        const detail = resolveDetail(o, role);
        expect(Object.values(detail)).not.toContain("auto");
        expect(Object.keys(detail).sort()).toEqual(Object.keys(DETAIL_CHOICES).sort());
      }
    }
  });

  it("distinguishes flooded reactor maintenance, dry service and main lanes", () => {
    const o = layoutOptions({ preset: "reactor-complex" });
    expect(resolveDetail(o, "maintenance")).toMatchObject({ corridorProfile: "chamfered", corridorWidth: "medium" });
    expect(resolveDetail({ ...o, water: 0 }, "maintenance").corridorWidth).toBe("narrow");
    expect(resolveDetail(o, "main")).toMatchObject({ corridorProfile: "vaulted", corridorWidth: "wide", pillars: "paired" });
  });

  it("honours explicit features over standard, preset and role defaults", () => {
    const detailing = { level: "standard", corridorWidth: "narrow", corridorProfile: "arched",
      pillars: "none", ceilingRibs: "high", utilityDetail: "medium", lightingStyle: "emergency" };
    const o = layoutOptions({ preset: "reactor-complex", detailing });
    for (const role of ["main", "alternative", "maintenance"] as const) expect(resolveDetail(o, role)).toEqual(detailing);
  });
});
