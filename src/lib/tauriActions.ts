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

export async function compileCurrentMap(_mapText: string, mapName: string, profile: string, onLog: (line: string) => void): Promise<string> {
  if (!isTauri()) return "Compile needs the Tauri shell (q3map2 sidecar). Use Save instead in web preview.";
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<string>("q3map2-log", (e) => onLog(e.payload));
  try {
    // v1: backend compile_map takes a saved .map path. The Save button writes it;
    // here we pass through the expected filename so the sidecar call stays honest.
    // (Temp-file staging lands with the q3map2 log-parser task.)
    return await invoke<string>("compile_map", { map_path: `${mapName}.map`, profile });
  } finally {
    un();
  }
}
