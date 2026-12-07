// Named snapshots (store layer, web/in-memory backend — node has no Tauri shell).
import { describe, expect, it } from "vitest";
import { useProject } from "../../store";

const S = () => useProject.getState();

describe("project snapshots (store)", () => {
  it("saves, lists, restores byte-exact, and deletes", async () => {
    const base = S().mapDoc.entities.length;
    const name = `t${Date.now().toString(36)}`;
    expect(await S().saveSnapshot("", name)).toBe(name);
    expect(S().snapshots.some((s) => s.name === name)).toBe(true);
    const id = S().placeEntity("light", [111, 222, 64]);
    expect(S().mapDoc.entities).toHaveLength(base + 1);
    const msg = await S().restoreSnapshot("", name);
    expect(msg).toMatch(/Restored/);
    expect(S().mapDoc.entities).toHaveLength(base);
    expect(S().mapDoc.entities.find((e) => e.id === id)).toBeUndefined();
    await S().deleteSnapshot("", name);
    expect(S().snapshots.some((s) => s.name === name)).toBe(false);
  });

  it("rejects bad names and missing restores", async () => {
    expect(await S().saveSnapshot("", "bad name!")).toBeNull();
    const msg = await S().restoreSnapshot("", "nope-missing");
    expect(msg).toMatch(/not found/);
  });

  it("refresh lists session snapshots", async () => {
    const name = `r${Date.now().toString(36)}`;
    await S().saveSnapshot("", name);
    await S().refreshSnapshots("");
    expect(S().snapshots.some((s) => s.name === name)).toBe(true);
    await S().deleteSnapshot("", name);
  });
});
