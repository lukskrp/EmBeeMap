import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { extractZipEntry, listZipCentralDirectory } from "../zipList";

function tinyZip(): Uint8Array {
  return zipSync({
    "textures/a/wall.jpg": new Uint8Array([1, 2, 3]),
    "scripts/x.shader": new TextEncoder().encode("textures/a/wall\n{\n}\n")
  });
}

describe("zipList", () => {
  it("lists entries without decompressing and extracts on demand", () => {
    const data = tinyZip();
    const entries = listZipCentralDirectory(data);
    expect(entries.map((e) => e.path).sort()).toEqual(["scripts/x.shader", "textures/a/wall.jpg"]);
    const tex = entries.find((e) => e.path.endsWith(".jpg"))!;
    expect([...extractZipEntry(data, tex)]).toEqual([1, 2, 3]);
  });

  it("rejects non-zips", () => {
    expect(() => listZipCentralDirectory(new Uint8Array([1, 2, 3, 4]))).toThrow(/not a zip/);
  });
});
