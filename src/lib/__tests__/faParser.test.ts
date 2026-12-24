import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { decodeFaBytes } from "../fa/encoding";
import { parseFa } from "../fa/parser";
import { serializeFa } from "../fa/serializer";
import {
  isBlockToken, isKeyValueToken, serializeToken, walkTokens,
  type FaBlockToken, type FaKeyValueToken,
} from "../fa/token";

interface ManifestFixture {
  path: string;
  format: string;
  encoding: "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
  bom: boolean;
  bytes: number;
  sha256: string;
  expect: { parse: string; diagnostics: string[]; entryName?: string; blocks?: string[] };
}

const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("MANIFEST.json", root), "utf8")) as {
  fixtures: ManifestFixture[];
};

function readFixture(fixture: ManifestFixture): Uint8Array {
  return new Uint8Array(readFileSync(new URL(fixture.path, root)));
}

const corpus = process.env.EMBEE_FA_CORPUS;
const corpusExtensions = /\.(mbch|mbtc|siege|team|scl|npc|sab|veh|vwp|jkb|shader|wpn|itm|efx|ent|cfg|txt)$/i;

describe("FA parser and serializer", () => {
  it("round-trips every committed fixture byte-for-byte", () => {
    expect(manifest.fixtures.length).toBe(26);
    for (const fixture of manifest.fixtures) {
      const bytes = readFixture(fixture);
      expect(bytes.length, fixture.path).toBe(fixture.bytes);
      const decoded = decodeFaBytes(bytes);
      expect(decoded.encoding, fixture.path).toBe(fixture.encoding);
      expect(decoded.bom, fixture.path).toBe(fixture.bom);
      const { tokens } = parseFa(decoded.text);
      expect(serializeFa(tokens), fixture.path).toBe(decoded.text);
      expect(tokens.map(serializeToken).join(""), fixture.path).toBe(decoded.text);
      for (const token of tokens) expect(token.raw, fixture.path).toBe(serializeToken(token));
    }
  });

  it("emits the manifest's syntax diagnostics and preserves malformed input", () => {
    for (const fixture of manifest.fixtures) {
      const decoded = decodeFaBytes(readFixture(fixture));
      const { diagnostics } = parseFa(decoded.text);
      const expectedSyntax = fixture.expect.diagnostics.filter(code => code.startsWith("FA"));
      const actualSyntax = diagnostics.map(d => d.code).sort();
      expect(actualSyntax, fixture.path).toEqual([...expectedSyntax].sort());
    }
  });

  it("preserves non-canonical keys, comments, BOM, CRLF, tabs, flags and unknown keys", () => {
    const fixture = manifest.fixtures.find(f => f.path.endsWith("noncanonical-crlf-bom.mbch"))!;
    const bytes = readFixture(fixture);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const decoded = decodeFaBytes(bytes);
    expect(decoded.text).toContain("customHint\t\"keep this unknown key\"");
    expect(decoded.text.split("\r\n").length).toBe(12);
    const { tokens } = parseFa(decoded.text);
    const block = tokens.find(isBlockToken) as FaBlockToken;
    expect(block.key).toBe("classinfo");
    expect(block.closed).toBe(true);
    const kvs = block.children.filter(isKeyValueToken) as FaKeyValueToken[];
    expect(kvs.find(kv => kv.key === "mbclass")?.value).toBe("MB_CLASS_SOLDIER");
    expect(kvs.find(kv => kv.key === "weapons")?.value).toBe("WP_BLASTER | WP_BRYAR_PISTOL");
    expect(kvs.find(kv => kv.key === "forcepowers")?.value).toBe("FP_PUSH");
    expect(kvs.find(kv => kv.key === "customHint")?.value).toBe("keep this unknown key");
    expect(tokens.filter(t => t.kind === "comment")).toHaveLength(1);
    expect(tokens.every(t => t.kind !== "unknown")).toBe(true);
  });

  it("keeps mixed line endings and multiline quoted descriptions", () => {
    const fixture = manifest.fixtures.find(f => f.path.endsWith("mixed-endings.mbch"))!;
    const decoded = decodeFaBytes(readFixture(fixture));
    expect(decoded.text.includes("\r\n")).toBe(true);
    expect(decoded.text.includes("\n")).toBe(true);
    const { tokens } = parseFa(decoded.text);
    const block = tokens.find(isBlockToken) as FaBlockToken;
    const description = block.children.filter(isKeyValueToken)
      .find(kv => kv.key === "description") as FaKeyValueToken;
    expect(description.value).toBe("Line one.\nLine two with mixed endings.");
    expect(serializeFa(tokens)).toBe(decoded.text);
  });

  it("builds anonymous blocks for shader stages and keeps blocks closed/flagged", () => {
    const shader = manifest.fixtures.find(f => f.path.endsWith("minimal.shader"))!;
    const { tokens } = parseFa(decodeFaBytes(readFixture(shader)).text);
    const shaderBlock = tokens[0] as FaBlockToken;
    expect(shaderBlock.key).toBe("textures/test/minimal");
    const stages = shaderBlock.children.filter(isBlockToken) as FaBlockToken[];
    expect(stages).toHaveLength(2);
    expect(stages.every(stage => stage.key === "" && stage.closed)).toBe(true);

    const unclosed = manifest.fixtures.find(f => f.path.endsWith("unclosed-block.mbch"))!;
    const bad = parseFa(decodeFaBytes(readFixture(unclosed)).text);
    expect((bad.tokens[0] as FaBlockToken).closed).toBe(false);
    expect(bad.diagnostics.map(d => d.code)).toEqual(["FA001"]);
  });

  it("preserves a stray unterminated quote line exactly", () => {
    const fixture = manifest.fixtures.find(f => f.path.endsWith("unclosed-key-quote.mbch"))!;
    const decoded = decodeFaBytes(readFixture(fixture));
    const { tokens, diagnostics } = parseFa(decoded.text);
    expect(diagnostics.map(d => d.code)).toEqual(["FA002"]);
    expect(serializeFa(tokens)).toBe(decoded.text);
    expect((tokens.at(-1) as FaKeyValueToken).keyHasClosingQuote).toBe(false);
  });

  it("supports an optional real PK3 corpus without modifying it", () => {
    // Opt-in only: set EMBEE_FA_CORPUS to a local .pk3 path.
    if (!corpus) return;
    const archive = unzipSync(new Uint8Array(readFileSync(corpus)));
    let checked = 0;
    for (const [name, bytes] of Object.entries(archive)) {
      if (!corpusExtensions.test(name) || name.endsWith("/")) continue;
      if (name.toLowerCase().endsWith(".dat") && bytes.includes(0)) continue;
      const decoded = decodeFaBytes(bytes);
      const { tokens } = parseFa(decoded.text);
      expect(serializeFa(tokens), `${corpus}:${name}`).toBe(decoded.text);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("walks every token in document order", () => {
    const fixture = manifest.fixtures.find(f => f.path.endsWith("duplicate-keys.mbch"))!;
    const { tokens } = parseFa(decodeFaBytes(readFixture(fixture)).text);
    const all = [...walkTokens(tokens)];
    expect(all.length).toBeGreaterThan(tokens.length);
    expect(all.filter(isBlockToken).filter(b => b.key === "WeaponInfo0")).toHaveLength(2);
  });
});
