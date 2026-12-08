// Scenario audio indexing: music/ + sound/ mp3/ogg/wav land in the audio
// index (web .pk3 path); everything else is ignored. Case-insensitive keys,
// extensionless engine-style resolution, pack resolution, root cleanup.
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import {
  addWebPk3s, assetIndex, findAudioRefs, getAudioUrl, removeAssetRoot,
  resolveAudioFiles, searchAudio,
} from "../assets";
import { isAudioPath, resolveAudioKey } from "../audio";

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
});
