// Tauri wrappers with web-dev fallback (download files instead of writing to disk).
import { serializeMap } from "./mapParser";
import { mapTextUsesIce } from "./ice";
import { exportSiege } from "./siegeExport";
import type { MapDoc } from "../types/entities";
import type { SiegeDef } from "../types/siege";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function saveProject(mapDoc: MapDoc, siege: SiegeDef): Promise<string> {
  const mapText = serializeMap(mapDoc);
  const { text: siegeText, errors } = exportSiege(siege);
  if (errors.length) throw new Error("Export blocked: " + errors.join("; "));
  if (!isTauri()) {
    download(`${mapDoc.mapName}.map`, mapText);
    download(`${mapDoc.mapName}.siege`, siegeText);
    return "downloaded (web fallback)";
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const { writeTextFile } = await import("@tauri-apps/plugin-fs");
  const picked = await open({ directory: true, title: "Choose output folder for .map + .siege" });
  const dir = Array.isArray(picked) ? picked[0] : picked;
  if (!dir) return "cancelled";
  await writeTextFile(`${dir}/${mapDoc.mapName}.map`, mapText);
  await writeTextFile(`${dir}/${mapDoc.mapName}.siege`, siegeText);
  return `saved to ${dir}`;
}

/**
 * Compile through the q3map2 sidecar. The binary reads `maps/<name>.map`
 * relative to its working directory, so stage the CURRENT document there
 * (instead of trusting a file the user saved to an arbitrary dialog folder).
 * With a linked GameData dir, that is `<gameDir>/maps/<name>.map` and the
 * compiled BSP lands next to it as a loose file — immediately devmap-able.
 *
 * Textures are staged alongside into `<gameDir>/EmBeeMap/textures/...` as
 * engine-safe JPGs (JKA resolves shader -> .tga/.jpg, never .png). The
 * sidecar compiles with `-fs_game EmBeeMap` so q3map2 sees them; MBII itself
 * is never used as the compile game dir (stock MBAssets3 shaders abort this
 * q3map2 build at parse time).
 */
export async function compileCurrentMap(
  mapText: string,
  mapName: string,
  profile: string,
  onLog: (line: string) => void,
  gameDir?: string | null,
): Promise<string> {
  if (!isTauri()) return "Compile needs the Tauri shell (q3map2 sidecar). Use Save instead in web preview.";
  const root = (gameDir?.trim() || ".").replace(/[\\/]+$/, "");
  const mapPath = `${root}/maps/${mapName}.map`;
  const { mkdir, writeTextFile, writeFile } = await import("@tauri-apps/plugin-fs");
  await mkdir(`${root}/maps`, { recursive: true });
  await writeTextFile(mapPath, mapText);
  // Stage engine-safe texture bytes for the compile VFS (same JPGs the packer ships).
  const { resolvePresetFiles, BUILTIN_PACK_TEXTURES } = await import("./assets");
  const { files, missing } = await resolvePresetFiles([...BUILTIN_PACK_TEXTURES]);
  for (const m of missing) onLog(`staging: ${m} unresolved (compile may warn)`);
  for (const f of files) {
    const dest = `${root}/EmBeeMap/${f.path}`;
    await mkdir(dest.slice(0, dest.lastIndexOf("/")), { recursive: true });
    await writeFile(dest, f.data);
  }
  onLog(`staged ${files.length} textures to EmBeeMap/`);
  // Ice is editor-generated: stage the slick shader + pixels into the compile
  // VFS whenever the staged map references the surface (prefix-less token,
  // same adaptation as serializeMapForCompiler).
  if (mapTextUsesIce(mapText)) {
    const { icePackFiles } = await import("./ice");
    for (const f of icePackFiles()) {
      const dest = `${root}/EmBeeMap/${f.path}`;
      await mkdir(dest.slice(0, dest.lastIndexOf("/")), { recursive: true });
      await writeFile(dest, f.data);
    }
    onLog("staged ice surface (surfaceparm slick) to EmBeeMap/");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<string>("q3map2-log", (e) => onLog(e.payload));
  try {
    await invoke<string>("compile_map", { map_path: mapPath, profile, cwd: root });
    return `${root}/maps/${mapName}.bsp`;
  } finally {
    un();
  }
}

/**
 * Decompile through q3map2 (F3 extraction mechanic): runs the user's binary
 * with the F1-frozen flags (`-convert -format map -game ja`; JKA BSPs are
 * RBSP v1, which convert rejects without `-game ja`). Returns the converted
 * .map path (verified to exist server-side). Needs the Tauri shell; web gets
 * the needs-desktop message like compile.
 */
export async function convertBsp(
  bspPath: string,
  onLog: (line: string) => void
): Promise<string> {
  if (!isTauri()) return "Convert needs the Tauri shell (user-provided q3map2). Use a desktop build: pick a .bsp and decompile it.";
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<string>("q3map2-log", (e) => onLog(e.payload));
  try {
    return await invoke<string>("convert_bsp", { bspPath, format: "map" });
  } finally {
    un();
  }
}
