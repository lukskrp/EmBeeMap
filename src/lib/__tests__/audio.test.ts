// Scenario audio indexing: music/ + sound/ mp3/ogg/wav land in the audio
// index (web .pk3 path); everything else is ignored. Case-insensitive keys,
// extensionless engine-style resolution, pack resolution, root cleanup.
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import {
  addWebPk3s, addWebAudioFiles, assetIndex, findAudioRefs, getAudioUrl, removeAssetRoot,
  resolveAudioFiles, searchAudio,
} from "../assets";
import { isAudioPath, resolveAudioKey } from "../audio";
import {
  engineKeyForAudioFile,
  formatAudioTime,
  musicLastSlotKey,
  nextScenarioSlot,
  resolveDropDiskName,
  sanitizeAudioFileName,
  type ScenarioAudioSlot,
} from "../audio";

function audioPk3(): File {
  const bytes = zipSync({
    "music/mus_win.mp3": new Uint8Array([1, 2, 3]),
    "music/mus_lose.ogg": new Uint8Array([4, 5]),
    "sound/wewon.wav": new Uint8Array([6]),
    "sound/nested/deep.mp3": new Uint8Array([7]),
    "MUSIC/UP.MP3": new Uint8Array([8]),
    "sound/voice.flac": new Uint8Array([9]),
    "music/readme.txt": new Uint8Array([10]),
    "textures/x.jpg": new Uint8Array([11]),
  });
  return new File([bytes as unknown as BlobPart], "audio-test.pk3");
}

describe("scenario audio index", () => {
  it("indexes music/ + sound/ mp3/ogg/wav, nothing else", async () => {
    const msg = await addWebPk3s([audioPk3()]);
    expect(msg).toMatch(/5 audio/);
    expect(findAudioRefs("music/mus_win.mp3")).toHaveLength(1);
    expect(findAudioRefs("music/mus_lose.ogg")).toHaveLength(1);
    expect(findAudioRefs("sound/wewon.wav")).toHaveLength(1);
    expect(findAudioRefs("sound/nested/deep.mp3")).toHaveLength(1);
    expect(findAudioRefs("MUSIC/UP.MP3")).toHaveLength(1);
    expect(findAudioRefs("sound/voice.flac")).toHaveLength(0);
    expect(findAudioRefs("music/readme.txt")).toHaveLength(0);
    expect(findAudioRefs("textures/x.jpg")).toHaveLength(0);
    expect(isAudioPath("music/mus_win.mp3")).toBe(true);
    expect(isAudioPath("sound/wewon.wav")).toBe(true);
    expect(isAudioPath("textures/x.jpg")).toBe(false);
    expect(isAudioPath("sound/voice.flac")).toBe(false);
    const id = assetIndex.roots[assetIndex.roots.length - 1].id;
    removeAssetRoot(id);
    expect(findAudioRefs("music/mus_win.mp3")).toHaveLength(0);
    expect(searchAudio("mus")).toHaveLength(0);
  });

  it("searches case-insensitively and resolves with extension fallback", async () => {
    await addWebPk3s([audioPk3()]);
    expect(searchAudio("MUS_WIN").some((h) => h.key === "music/mus_win.mp3")).toBe(true);
    expect(searchAudio("sound/").map((h) => h.key).sort()).toEqual(["sound/nested/deep.mp3", "sound/wewon.wav"]);
    // engine-style: extensionless values resolve to the indexed file
    expect(resolveAudioKey("music/mus_win")).toBe("music/mus_win.mp3");
    expect(resolveAudioKey("MUSIC/MUS_LOSE")).toBe("music/mus_lose.ogg");
    expect(resolveAudioKey("music/mus_win.mp3")).toBe("music/mus_win.mp3");
    expect(resolveAudioKey("music/nope.mp3")).toBeNull();
    expect(resolveAudioKey("music/mus_win.tga")).toBeNull();
    expect(resolveAudioKey("")).toBeNull();
    expect(resolveAudioKey("@striped")).toBeNull();
    const id = assetIndex.roots[assetIndex.roots.length - 1].id;
    removeAssetRoot(id);
  });

  it("resolves pack bytes and hands out preview URLs", async () => {
    await addWebPk3s([audioPk3()]);
    const { files, missing } = await resolveAudioFiles(["music/mus_win.mp3", "sound/nested/deep", "music/nope.mp3"]);
    expect(files.map((f) => f.path).sort()).toEqual(["music/mus_win.mp3", "sound/nested/deep.mp3"]);
    expect(files[0].data.length).toBeGreaterThan(0);
    expect(missing).toEqual(["music/nope.mp3"]);
    const url = await getAudioUrl("sound/wewon.wav");
    expect(typeof url).toBe("string");
    expect(await getAudioUrl("sound/nope.wav")).toBeNull();
    const id = assetIndex.roots[assetIndex.roots.length - 1].id;
    removeAssetRoot(id);
  });

  it("names drops engine-safely and dedupes without overwriting", () => {
    expect(sanitizeAudioFileName("My Boss Win!.mp3")).toBe("My_Boss_Win_.mp3");
    expect(sanitizeAudioFileName("C:\\dl\\x.ogg")).toBe("x.ogg");
    expect(resolveDropDiskName(["a.mp3"], "b.mp3")).toBe("b.mp3");
    expect(resolveDropDiskName(["BOSS.mp3"], "boss.mp3")).toBe("boss_1.mp3");
    expect(resolveDropDiskName(["boss.mp3", "boss_1.mp3"], "boss.mp3")).toBe("boss_2.mp3");
    expect(engineKeyForAudioFile("music", "MyMap-1", "Boss.mp3")).toBe("music/mymap-1/boss.mp3");
    expect(engineKeyForAudioFile("sound", "  ", "x.wav")).toBe("sound/mymap/x.wav");
  });

  it("web drops register under engine keys, reuse identical bytes, pack at the key", async () => {
    const mk = (name: string, bytes: number[]) => new File([new Uint8Array(bytes) as unknown as BlobPart], name);
    const r1 = await addWebAudioFiles([mk("Win Theme.mp3", [1, 2, 3])], "music", "DropMap");
    expect(r1.skipped).toEqual([]);
    expect(r1.engineKeys).toEqual(["music/dropmap/win_theme.mp3"]);
    // identical bytes reuse the same key (no duplicate)
    const r2 = await addWebAudioFiles([mk("Win Theme.mp3", [1, 2, 3])], "music", "DropMap");
    expect(r2.engineKeys).toEqual(["music/dropmap/win_theme.mp3"]);
    // different bytes dedupe the filename
    const r3 = await addWebAudioFiles([mk("Win Theme.mp3", [9, 9])], "music", "DropMap");
    expect(r3.engineKeys).toEqual(["music/dropmap/win_theme_1.mp3"]);
    // non-audio is skipped, never indexed
    const r4 = await addWebAudioFiles(
      [mk("notes.txt", [1]), mk("clip.flac", [2]), mk("Sting.wav", [3])], "sound", "DropMap");
    expect(r4.skipped).toEqual(["notes.txt", "clip.flac"]);
    expect(r4.engineKeys).toEqual(["sound/dropmap/sting.wav"]);
    // pack ships bytes AT the engine key (not a disk path)
    const { files, missing } = await resolveAudioFiles(["music/dropmap/win_theme.mp3", "sound/dropmap/sting.wav"]);
    expect(missing).toEqual([]);
    expect(files.map((f) => f.path).sort()).toEqual(["music/dropmap/win_theme.mp3", "sound/dropmap/sting.wav"]);
    expect(await getAudioUrl("music/dropmap/win_theme.mp3")).toContain("blob:");
    const id = assetIndex.roots[assetIndex.roots.length - 1].id;
    expect(id).toBe("webaudio:session");
    removeAssetRoot(id);
    expect(findAudioRefs("music/dropmap/win_theme.mp3")).toHaveLength(0);
    expect(await getAudioUrl("music/dropmap/win_theme.mp3")).toBeNull();
  });
});

describe("A2 playlist advance", () => {
  const mk = (slot: string, value: string): ScenarioAudioSlot =>
    ({ slot, label: slot, value });
  const slots = [
    mk("music", "music/a.mp3"),
    mk("team1:wewon", ""),
    mk("team1:welost", "sound/b.wav"),
    mk("team2:wewon", ""),
    mk("team2:welost", "music/c.ogg"),
  ];
  it("steps through set tracks in panel order and wraps", () => {
    expect(nextScenarioSlot(slots, "music", "all")).toBe("team1:welost");
    expect(nextScenarioSlot(slots, "team1:welost", "all")).toBe("team2:welost");
    expect(nextScenarioSlot(slots, "team2:welost", "all")).toBe("music");
    // unknown current (unset slot) restarts at the first set track
    expect(nextScenarioSlot(slots, "team2:wewon", "all")).toBe("music");
  });
  it("replays a lone track and reports null when nothing is set", () => {
    const lone = [mk("music", "music/a.mp3"), mk("team1:wewon", "")];
    expect(nextScenarioSlot(lone, "music", "all")).toBe("music");
    expect(nextScenarioSlot(lone, "team1:wewon", "shuffle", () => 0)).toBe("music");
    const empty = [mk("music", ""), mk("team1:wewon", "")];
    expect(nextScenarioSlot(empty, "music", "all")).toBeNull();
  });
  it("shuffles among set tracks without repeating the current one", () => {
    expect(nextScenarioSlot(slots, "music", "shuffle", () => 0)).toBe("team1:welost");
    expect(nextScenarioSlot(slots, "music", "shuffle", () => 0.99)).toBe("team2:welost");
    expect(nextScenarioSlot(slots, "team1:welost", "shuffle", () => 0.5)).toBe("team2:welost");
    // rand() === 1 still lands in-bounds (never undefined)
    expect(nextScenarioSlot(slots, "music", "shuffle", () => 1)).toBe("team1:welost");
  });
  it("keys the last-slot persistence per map name", () => {
    expect(musicLastSlotKey("mymap")).toBe("emmeemap.music.slot.mymap");
    expect(musicLastSlotKey("My Map!")).toBe("emmeemap.music.slot.MyMap");
    expect(musicLastSlotKey("")).toBe("emmeemap.music.slot.mymap");
  });
  it("formats player times as m:ss, NaN-safe", () => {
    expect(formatAudioTime(0)).toBe("0:00");
    expect(formatAudioTime(5)).toBe("0:05");
    expect(formatAudioTime(65.7)).toBe("1:05");
    expect(formatAudioTime(600)).toBe("10:00");
    expect(formatAudioTime(NaN)).toBe("–:––");
    expect(formatAudioTime(Infinity)).toBe("–:––");
    expect(formatAudioTime(-1)).toBe("–:––");
  });
});
