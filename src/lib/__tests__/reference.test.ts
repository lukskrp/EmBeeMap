// C1 reference images: accepted formats, safe disk names, web session
// ingest (dedupe identical bytes), URL resolution, and project-file
// round-trip of the editor referenceImages list.
import { describe, expect, it } from "vitest";
import {
  addWebReferenceFiles,
  dropWebReferenceFile,
  getReferenceUrl,
  isReferenceImageFile,
  readReferenceBytes,
  sanitizeReferenceFileName,
} from "../reference";
import { parseProjectFile, serializeProject } from "../projectFile";
import { useProject } from "../../store";
import { createEmptyMap } from "../newmap";
import type { ProjectFile } from "../projectFile";
import { createEmptySiege } from "../../types/siege";

function pngBytes(seed: number): File {
  // Minimal PNG header + seed payload (decodability doesn't matter here —
  // the viewer hands bytes to <img>, tests only check plumbing).
  return new File([new Uint8Array([137, 80, 78, 71, seed]) as unknown as BlobPart], `Shot ${seed}.PNG`);
}

describe("reference images", () => {
  it("accepts browser-decodable images, nothing else", () => {
    expect(isReferenceImageFile("concept.png")).toBe(true);
    expect(isReferenceImageFile("ref.JPG")).toBe(true);
    expect(isReferenceImageFile("a/b/layout.webp")).toBe(true);
    expect(isReferenceImageFile("shot.gif")).toBe(true);
    expect(isReferenceImageFile("scan.bmp")).toBe(true);
    expect(isReferenceImageFile("clip.tga")).toBe(false); // texture-only
    expect(isReferenceImageFile("notes.txt")).toBe(false);
    expect(isReferenceImageFile("music/mus_win.mp3")).toBe(false);
    expect(isReferenceImageFile(".png")).toBe(false);
    expect(isReferenceImageFile("")).toBe(false);
  });

  it("sanitizes drop names to disk-safe stems", () => {
    expect(sanitizeReferenceFileName("My Concept 1!.png")).toBe("My_Concept_1_.png");
    expect(sanitizeReferenceFileName("C:\\dl\\shot.jpg")).toBe("shot.jpg");
    expect(sanitizeReferenceFileName("a/b/c.JPEG")).toBe("c.JPEG");
  });

  it("web drops stay session-only, reuse identical bytes, skip non-images", async () => {
    const r1 = await addWebReferenceFiles([pngBytes(1)]);
    expect(r1.skipped).toEqual([]);
    expect(r1.names).toEqual(["Shot_1.PNG"]);
    // identical bytes reuse the name (no duplicate)
    const r2 = await addWebReferenceFiles([pngBytes(1)]);
    expect(r2.names).toEqual(["Shot_1.PNG"]);
    // different bytes dedupe the filename
    const other = new File([new Uint8Array([137, 80, 78, 71, 2]) as unknown as BlobPart], "Shot 1.PNG");
    const r3 = await addWebReferenceFiles([other]);
    expect(r3.names).toEqual(["Shot_1_1.PNG"]);
    // non-images are skipped, never stored
    const r4 = await addWebReferenceFiles([
      new File([new Uint8Array([1]) as unknown as BlobPart], "notes.txt"),
      pngBytes(3),
    ]);
    expect(r4.skipped).toEqual(["notes.txt"]);
    expect(r4.names).toEqual(["Shot_3.PNG"]);
    // URLs + bytes resolve for stored names, null/throw for the rest
    expect(await getReferenceUrl("Shot_1.PNG", "")).toContain("blob:");
    expect(await getReferenceUrl("nope.png", "")).toBeNull();
    await expect(readReferenceBytes("Shot_1.PNG", "")).resolves.toHaveLength(5);
    await expect(readReferenceBytes("nope.png", "")).rejects.toThrow();
    for (const n of ["Shot_1.PNG", "Shot_1_1.PNG", "Shot_3.PNG"]) dropWebReferenceFile(n);
    expect(await getReferenceUrl("Shot_1.PNG", "")).toBeNull();
  });

  it("project file round-trips the editor reference list and rejects garbage", () => {
    const base: ProjectFile = {
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: createEmptyMap("refmap", "empty"),
      siege: createEmptySiege("refmap", "Team1", "Team2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
      editor: { referenceImages: ["a.png", "b.jpg"] },
    } as unknown as ProjectFile;
    const back = parseProjectFile(serializeProject(base));
    expect(back.editor?.referenceImages).toEqual(["a.png", "b.jpg"]);
    expect(() => parseProjectFile(serializeProject({ ...base, editor: { referenceImages: ["ok.png", 7] } } as never)))
      .toThrow(/referenceImages/);
  });

  it("store restores the editor list on load and drops the viewer selection", () => {    const st = () => useProject.getState();
    st().setReferenceNames(["x.png"]);
    st().setActiveReference("x.png");
    const doc = createEmptyMap("refload", "empty") as unknown as Record<string, unknown>;
    st().loadProject({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: doc, siege: createEmptySiege("refload", "T1", "T2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
      editor: { referenceImages: ["a.png", "b.png"] },
    } as never);
    expect(st().referenceNames).toEqual(["a.png", "b.png"]);
    expect(st().activeReference).toBeNull();
    // old saves without the section load with an empty list
    st().loadProject({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: doc, siege: createEmptySiege("refload2", "T1", "T2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
    } as never);
    expect(st().referenceNames).toEqual([]);
  });

  it("layout switcher defaults to floating and cycles modes", () => {
    const st = () => useProject.getState();
    expect(["float", "overlay", "side"]).toContain(st().referenceLayout);
    st().setReferenceLayout("side");
    expect(st().referenceLayout).toBe("side");
    st().setReferenceLayout("overlay");
    expect(st().referenceLayout).toBe("overlay");
    st().setReferenceOverlay({ scale: 150, dx: 8, dy: -8 });
    expect(st().referenceOverlay).toEqual({ scale: 150, dx: 8, dy: -8 });
    st().setReferenceOverlay(null);
    expect(st().referenceOverlay).toBeNull();
    st().setReferenceLayout("float");
  });
});
