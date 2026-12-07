import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import CREDITS from "../../../CREDITS.md?raw";
import { addWebPk3s, assetIndex, BUILTIN_PACK_TEXTURES, findTextureRefs, removeAssetRoot, searchTextures } from "../assets";
import { embeemapPresets, kashyyykPresets } from "../../types/presets";

function testPk3(): File {
  const bytes = zipSync({
    "textures/a/wall.jpg": new Uint8Array([1]),
    "gfx/mplevels/m/map.jpg": new Uint8Array([2]),
    "models/p/x.tga": new Uint8Array([3]),
    "levelshots/m.jpg": new Uint8Array([4]),
    "scripts/x.shader": new TextEncoder().encode("textures/a/wall\n{\nqer_editorimage gfx/mplevels/m/map\n}\n")
  });
  return new File([bytes as unknown as BlobPart], "t.pk3");
}

describe("assets index", () => {
  it("indexes textures/, gfx/ and models/ images (not levelshots), plus shaders", async () => {
    const msg = await addWebPk3s([testPk3()]);
    expect(msg).toMatch(/1 pk3s/);
    expect(findTextureRefs("textures/a/wall")).toHaveLength(1);
    expect(findTextureRefs("gfx/mplevels/m/map")).toHaveLength(1);
    expect(findTextureRefs("models/p/x")).toHaveLength(1);
    expect(findTextureRefs("levelshots/m")).toHaveLength(0);
    expect(searchTextures("map").some((h) => h.key === "gfx/mplevels/m/map")).toBe(true);
    // shader editorImage resolves through the same index
    expect(assetIndex.shaders["textures/a/wall"]?.editorImage).toBe("gfx/mplevels/m/map");
    const id = assetIndex.roots[assetIndex.roots.length - 1].id;
    removeAssetRoot(id);
    expect(findTextureRefs("gfx/mplevels/m/map")).toHaveLength(0);
  });

  it("always indexes the CC0 starter pack — no scan needed to paint", () => {
    // PNG (editor preview) + JPG (engine/pack bytes) share each normalized key.
    expect(findTextureRefs("textures/embeemap_starter/grass")).toHaveLength(2);
    expect(findTextureRefs("textures/embeemap_starter/grass")[0].rootId).toBe("builtin:starter");
    expect(searchTextures("starter").length).toBeGreaterThanOrEqual(10);
    // every Kashyyyk + generic preset texture resolves, so E16 stays quiet out of the box
    for (const p of [...kashyyykPresets(), ...embeemapPresets()]) {
      for (const t of p.textures) {
        expect(findTextureRefs(t), `${p.name} → ${t}`).not.toHaveLength(0);
      }
    }
    // Set 2 generated textures index exactly like set 1 (preview + pack bytes).
    for (const t of ["textures/embeemap_starter/snow", "textures/embeemap_starter/mud", "textures/embeemap_starter/stone", "textures/embeemap_starter/planks"]) {
      const refs = findTextureRefs(t);
      expect(refs, t).toHaveLength(2);
      expect(refs[0].rootId).toBe("builtin:starter");
      expect(BUILTIN_PACK_TEXTURES, t).toContain(`${t}.jpg`);
    }
    // Ambient CC0 pack: same indexing + pack contract as the other builtins.
    for (const t of ["textures/embeemap_ambient/rock_cliff", "textures/embeemap_ambient/forest_ground", "textures/embeemap_ambient/metal_plate", "textures/embeemap_ambient/concrete_wall", "textures/embeemap_ambient/paving_plaza", "textures/embeemap_ambient/wood_parquet"]) {
      const refs = findTextureRefs(t);
      expect(refs, t).toHaveLength(2);
      expect(refs[0].rootId).toBe("builtin:starter");
      expect(BUILTIN_PACK_TEXTURES, t).toContain(`${t}.jpg`);
    }
  });

  it("always indexes the Kenney blockout set too — 6 colors × 5 roles", () => {
    const roles = ["wall", "floor", "ceil", "door", "window"];
    for (const color of ["green", "orange", "light", "dark", "purple", "red"]) {
      for (const role of roles) {
        const key = `textures/kenney/${color}_${role}`;
        const refs = findTextureRefs(key);
        expect(refs, key).toHaveLength(2); // .png preview + .jpg pack bytes
        expect(refs[0].rootId).toBe("builtin:starter");
      }
    }
    expect(searchTextures("textures/kenney").length).toBe(30);
  });

  it("auto-packs engine-safe JPGs for every bundled texture, PNGs stay preview-only", async () => {
    for (const t of [
      "textures/kenney/orange_floor.jpg",
      "textures/kenney/orange_wall.jpg",
      "textures/kenney/green_wall.jpg",
      "textures/embeemap_starter/metal.jpg",
    ]) {
      expect(BUILTIN_PACK_TEXTURES, t).toContain(t);
      expect(findTextureRefs(t), t).not.toHaveLength(0);
    }
    // preferEntry ships JPG bytes (what the engine + q3map2 resolve), never PNG.
    for (const t of ["textures/kenney/orange_floor", "textures/embeemap_starter/rock"]) {
      const refs = findTextureRefs(t);
      expect(refs.length).toBeGreaterThanOrEqual(2);
      const { preferEntry } = await import("../assets");
      expect(preferEntry(refs).path.endsWith(".jpg")).toBe(true);
    }
  });

  it("CREDITS.md credits Kenney as CC0 with provenance", () => {
    expect(CREDITS).toMatch(/kenney/i);
    expect(CREDITS).toMatch(/CC0/);
    expect(CREDITS).toMatch(/prototype-textures/i);
  });

  it("scanned-root removal never drops builtins", async () => {
    const msg = await addWebPk3s([testPk3()]);
    expect(msg).toMatch(/1 pk3s/);
    const id = assetIndex.roots[assetIndex.roots.length - 1].id;
    expect(id.startsWith("web:")).toBe(true);
    removeAssetRoot(id);
    expect(findTextureRefs("textures/embeemap_starter/rock")).toHaveLength(2);
  });
});
