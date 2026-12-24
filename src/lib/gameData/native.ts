// Tauri bridge for game-file I/O. All parsing and validation stay in TypeScript.
// In a browser/dev build without the Tauri shell these functions report a clear
// error instead of pretending to access the filesystem.
import { bytesToBase64, type GameProfileScan, type GameTextEntry, type GameTextHash, type GameTextRead, type GameTextWrite } from "./profile";

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw new Error("Game file I/O needs the Tauri desktop shell");
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call<T>(command, args);
}

export async function scanGameProfile(root: string): Promise<GameProfileScan> {
  return invoke<GameProfileScan>("scan_game_profile", { root });
}

export async function scanGameTextPk3(root: string, pk3: string): Promise<GameProfileScan["archives"][number]> {
  return invoke<GameProfileScan["archives"][number]>("scan_gametext_pk3", { root, pk3 });
}

export async function scanGameTextFolder(folder: string): Promise<GameTextEntry[]> {
  return invoke<GameTextEntry[]>("scan_gametext_folder", { folder });
}

export async function readGameTextFile(root: string | null, path: string, maxBytes?: number): Promise<GameTextRead> {
  return invoke<GameTextRead>("read_gametext_file", {
    root, path, max_bytes: maxBytes ?? null,
  });
}

export async function readGameTextEntry(root: string, pk3: string, entry: string, maxBytes?: number): Promise<GameTextRead> {
  return invoke<GameTextRead>("read_gametext_entry", {
    root, pk3, entry, max_bytes: maxBytes ?? null,
  });
}

export async function writeGameTextFile(path: string, bytes: Uint8Array, overwrite = false): Promise<GameTextWrite> {
  return invoke<GameTextWrite>("write_gametext_file", {
    path, data_base64: bytesToBase64(bytes), overwrite,
  });
}

export async function hashGameTextFile(root: string | null, path: string): Promise<GameTextHash> {
  return invoke<GameTextHash>("hash_gametext_file", { root, path });
}
