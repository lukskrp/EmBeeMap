import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeFaBytes } from "../fa/encoding";
import { FaDocument } from "../fa/document";
import { isBlockToken, isKeyValueToken, serializeToken } from "../fa/token";

const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
function fixtureText(path: string): string {
  return decodeFaBytes(new Uint8Array(readFileSync(new URL(path, root)))).text;
}

describe("FaDocument", () => {
  it("changes only the targeted value and preserves every untouched byte", () => {
    const original = fixtureText("fixtures/mbch/noncanonical-crlf-bom.mbch");
    const doc = FaDocument.parse(original);
    expect(doc.isUnchanged()).toBe(true);
    expect(doc.setValue("maxhealth", "150", { block: "classinfo" })).toBe(true);
    const expected = original.replace("maxhealth\t125", "maxhealth\t150");
    expect(doc.serialize()).toBe(expected);
    expect(doc.isUnchanged()).toBe(false);
    // BOM is encoding metadata, not part of the decoded text; CRLF and indent survive.
    expect(doc.serialize().split("\r\n").length).toBe(original.split("\r\n").length);
    expect(doc.getValue("mbclass", "classinfo")).toBe("MB_CLASS_SOLDIER");
    expect(doc.getValue("customHint", "classinfo")).toBe("keep this unknown key");
  });

  it("creates a missing field in the requested block without touching other tokens", () => {
    const original = fixtureText("fixtures/mbch/minimal.mbch");
    const doc = FaDocument.parse(original);
    expect(doc.setValue("forcepool", "200", { block: "ClassInfo" })).toBe(true);
    expect(doc.serialize()).toBe(original.replace("}", "\tforcepool 200\n}"));
    doc.setValue("forcepool", "250", { block: "ClassInfo" });
    expect(doc.serialize()).toBe(original.replace("}", "\tforcepool 250\n}"));
  });

  it("respects occurrences, case-insensitive lookup and create:false", () => {
    const original = fixtureText("fixtures/mbch/duplicate-keys.mbch");
    const doc = FaDocument.parse(original);
    expect(doc.getValues("MAXHEALTH", "ClassInfo")).toEqual(["100", "150"]);
    expect(doc.setValue("maxhealth", "175", { block: "classinfo", occurrence: 1 })).toBe(true);
    expect(doc.getValues("maxhealth", "ClassInfo")).toEqual(["100", "175"]);
    expect(doc.setValue("missing", "x", { create: false })).toBe(false);
    expect(doc.serialize()).toBe(original.replace("maxhealth 150", "maxhealth 175"));
  });

  it("finds repeated blocks by prefix and includes their original tokens", () => {
    const doc = FaDocument.parse(fixtureText("fixtures/mbch/duplicate-keys.mbch"));
    expect(doc.findBlocksByPrefix("weaponinfo")).toHaveLength(2);
    expect(doc.findBlocksByPrefix("WeaponInfo0")[0].children.length).toBeGreaterThan(0);
    expect(doc.findBlock("nodata")).toBeNull();
    expect(doc.setValue("name", "X", { block: "Missing" })).toBe(false);
  });

  it("adds and removes whole blocks deterministically", () => {
    const original = fixtureText("fixtures/mbtc/minimal.mbtc");
    const doc = FaDocument.parse(original);
    const added = doc.addBlock("SubclassesForClass2", {
      children: [],
      indent: "  ",
      lineEnding: "\n",
    });
    expect(added).not.toBeNull();
    expect(doc.findBlocksByPrefix("SubclassesForClass")).toHaveLength(2);
    expect(doc.serialize()).toContain("SubclassesForClass2");
    expect(doc.removeBlock("subclassesforclass2")).toBe(true);
    expect(doc.serialize()).toBe(original);
    expect(doc.isUnchanged()).toBe(true);
    expect(doc.removeBlock("SubclassesForClass2")).toBe(false);
  });

  it("clones independently and exposes exact raw tokens", () => {
    const original = fixtureText("fixtures/mbtc/minimal.mbtc");
    const doc = FaDocument.parse(original);
    const copy = doc.clone();
    copy.setValue("name", "Changed");
    expect(copy.getValue("name")).toBe("Changed");
    expect(doc.getValue("name")).toBe("Test Team");
    expect(doc.serialize()).toBe(original);
    expect(doc.rawTokens().join("")).toBe(original);
    expect(doc.tokens.every(t => serializeToken(t) === t.raw)).toBe(true);
  });

  describe("token helpers", () => {
    it("narrows key/value and block tokens", () => {
      const tokens = FaDocument.parse(fixtureText("fixtures/mbch/minimal.mbch")).tokens;
      expect(tokens.some(isBlockToken)).toBe(true);
      const block = tokens.find(isBlockToken)!;
      expect(block.children.some(isKeyValueToken)).toBe(true);
    });
  });
});
