// Scen. config validation: E19 empty round titles, E20 unresolvable scenario
// audio. Titles are per-side text; audio resolves against the asset index
// (extensionless engine values included) and stays silent when unset.
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { addWebPk3s, removeAssetRoot, assetIndex } from "../assets";
import { resolveAudioKey, scenarioAudioKeys, scenarioAudioSlots } from "../audio";
import { validateProject } from "../validation";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";

function liveRootId(): string {
  return assetIndex.roots[assetIndex.roots.length - 1].id;
}

describe("scenario slots", () => {
  it("exposes the five music entries in panel order", () => {
    const doc = createEmptyMap("s", "empty");
    const siege = createEmptySiege("s", "T1", "T2");
    const slots = scenarioAudioSlots(doc, siege);
    expect(slots.map((s) => s.slot)).toEqual(["music", "team1:wewon", "team1:welost", "team2:wewon", "team2:welost"]);
    expect(scenarioAudioKeys(doc, siege)).toEqual([]);
    doc.worldspawn.music = "music/a.mp3";
    siege.blocks.T1.roundover_sound_wewon = "sound/b.wav";
    siege.blocks.T2.roundover_sound_welost = "sound/b.wav";
    expect(scenarioAudioKeys(doc, siege).sort()).toEqual(["music/a.mp3", "sound/b.wav"]);
  });
});

describe("E19 round titles", () => {
  it("warns per missing wonround/lostround on each side", () => {
    const doc = createEmptyMap("s", "empty");
    const issues = validateProject(doc, createEmptySiege("s", "T1", "T2")).filter((i) => i.code === "E19");
    expect(issues).toHaveLength(4);
    expect(issues.every((i) => i.severity === "warn")).toBe(true);
    expect(issues.map((i) => i.message).join(" ")).toContain("Side 1 (T1)");
  });

  it("stays quiet once all four titles are set", () => {
    const doc = createEmptyMap("s", "empty");
    const siege = createEmptySiege("s", "T1", "T2");
    siege.blocks.T1.wonround = "w1";
    siege.blocks.T1.lostround = "l1";
    siege.blocks.T2.wonround = "w2";
    siege.blocks.T2.lostround = "l2";
    expect(validateProject(doc, siege).filter((i) => i.code === "E19")).toHaveLength(0);
  });
});

describe("E20 scenario audio", () => {
  it("stays silent when nothing is indexed and when values are unset", () => {
    expect(Object.keys(assetIndex.audio)).toHaveLength(0);
    const doc = createEmptyMap("s", "empty");
    doc.worldspawn.music = "music/nope.mp3";
    const siege = createEmptySiege("s", "T1", "T2");
    siege.blocks.T1.roundover_sound_wewon = "sound/nope.wav";
    expect(validateProject(doc, siege).filter((i) => i.code === "E20")).toHaveLength(0);
  });

  it("warns only for set-but-unresolvable paths once audio is indexed", async () => {
    const bytes = zipSync({
      "music/mus_win.mp3": new Uint8Array([1, 2, 3]),
      "sound/wewon.wav": new Uint8Array([4]),
    });
    await addWebPk3s([new File([bytes as unknown as BlobPart], "scenario-audio.pk3")]);
    expect(resolveAudioKey("music/mus_win.mp3")).toBe("music/mus_win.mp3");
    expect(resolveAudioKey("music/mus_win")).toBe("music/mus_win.mp3");

    const doc = createEmptyMap("s", "empty");
    doc.worldspawn.music = "music/mus_win"; // extensionless engine value resolves
    const siege = createEmptySiege("s", "T1", "T2");
    siege.blocks.T1.roundover_sound_wewon = "sound/wewon.wav";
    siege.blocks.T1.roundover_sound_welost = "sound/gone.wav";
    siege.blocks.T2.roundover_sound_welost = "@striped"; // striped text ref, not a file
    const e20 = validateProject(doc, siege).filter((i) => i.code === "E20");
    expect(e20.map((i) => i.message)).toEqual([
      expect.stringContaining('roundover_sound_welost "sound/gone.wav"'),
    ]);
    removeAssetRoot(liveRootId());
    expect(Object.keys(assetIndex.audio)).toHaveLength(0);
  });
});
