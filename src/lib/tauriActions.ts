// Tauri wrappers with web-dev fallback (download files instead of writing to disk).
import { serializeMap } from "./mapParser";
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
 */
export async function compileCurrentMap(
  mapText: string,
  mapName: string,
  profile: string,
  onLog: (line: string) => void,
  gameDir?: string | null,
): Promise<string> {
  if (!isTauri()) return "Compile needs the Tauri shell (q3map2 sidecar). Use Save instead in web preview.";
  const root = gameDir?.trim() || ".";
  const mapPath = `${root.replace(/[\\/]+$/, "")}/maps/${mapName}.map`;
  const { mkdir, writeTextFile } = await import("@tauri-apps/plugin-fs");
  await mkdir(`${root.replace(/[\\/]+$/, "")}/maps`, { recursive: true });
  await writeTextFile(mapPath, mapText);
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<string>("q3map2-log", (e) => onLog(e.payload));
  try {
    await invoke<string>("compile_map", { map_path: mapPath, profile, cwd: root });
    return `${root.replace(/[\\/]+$/, "")}/maps/${mapName}.bsp`;
  } finally {
    un();
  }
}
