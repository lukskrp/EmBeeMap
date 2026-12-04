// Game-directory link: install built files into a real JKA GameData dir,
// copy a `devmap <map>` console command, and launch the game exe (Tauri).
// GameData layout: <gameDir>/maps/*.bsp, <gameDir>/maps/*.siege is NOT read from
// disk at runtime for pk3'd maps — loose files in GameData root-folders override pk3s,
// which is exactly what fast iteration wants (no repack between compiles).

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function devmapCommand(mapName: string): string {
  return `devmap ${mapName}`;
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

/** Write bytes/text under <gameDir>/<relPath> (creates parent dirs). Tauri only. */
export async function installToGameDir(gameDir: string, relPath: string, data: Uint8Array | string): Promise<string> {
  if (!isTauri()) throw new Error("install needs the Tauri shell (uses the filesystem)");
  const clean = relPath.replace(/\\/g, "/").replace(/^\//, "");
  if (!clean || clean.includes("..")) throw new Error(`rejected path: ${relPath}`);
  const { writeTextFile, writeFile, mkdir, exists } = await import("@tauri-apps/plugin-fs");
  const full = `${gameDir.replace(/\/$/, "")}/${clean}`;
  const parent = full.slice(0, full.lastIndexOf("/"));
  if (!(await exists(parent))) await mkdir(parent, { recursive: true });
  if (typeof data === "string") await writeTextFile(full, data);
  else await writeFile(full, data);
  return full;
}

/** Launch the game exe (no args — the user pastes `devmap <map>` in the console). */
export async function launchGame(gameExe: string): Promise<void> {
  if (!isTauri()) throw new Error("launch needs the Tauri shell");
  const { open } = await import("@tauri-apps/plugin-shell");
  await open(gameExe);
}
