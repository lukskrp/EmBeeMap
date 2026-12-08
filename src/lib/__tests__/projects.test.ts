// Projects picker rules: suffix match, mirror exclusion, A-Z sort.
import { describe, expect, it } from "vitest";
import { isProjectFileName, listProjectFiles } from "../projects";

describe("listProjectFiles", () => {
  it("keeps only .embeemap.json files, A-Z", () => {
    expect(listProjectFiles(["b.embeemap.json", "notes.txt", "a.embeemap.json", "map.bsp", "C.EMBEEMAP.JSON"])).toEqual([
      "a.embeemap.json",
      "b.embeemap.json",
      "C.EMBEEMAP.JSON",
    ]);
  });

  it("hides the current-mirror copy", () => {
    expect(listProjectFiles(["current.embeemap.json"])).toEqual([]);
    expect(listProjectFiles(["current.embeemap.json", "duel.embeemap.json"])).toEqual(["duel.embeemap.json"]);
  });

  it("rejects lookalikes", () => {
    expect(isProjectFileName("map.embeemap.json.bak")).toBe(false);
    expect(isProjectFileName("embeemap.json")).toBe(false);
    expect(isProjectFileName("map.embeemap.json")).toBe(true);
  });
});
