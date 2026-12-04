// GameData auto-detect: find a Jedi Academy install on first boot so base
// textures resolve with zero manual linking. Only ever fills in a BLANK gameDir
// (an explicit user choice always wins), and never breaks boot (all failures
// are silent — manual linking in Pack/Textures keeps working).
// IO is injected (`FsProbe`) so the logic is unit-testable without Tauri.

export interface FsProbe {
  exists(path: string): Promise<boolean>;
  /** Entry names (files + subdirs) inside `path`. */
  readDir(path: string): Promise<string[]>;
}

/** Usual Windows homes. Steam library folders on other drives stay manual.
 * LucasArts = original CD installs (still common for MB2 players). */
export const GAME_DATA_CANDIDATES: string[] = [
  "C:/Program Files (x86)/Steam/steamapps/common/Jedi Academy/GameData",
  "C:/Program Files/Steam/steamapps/common/Jedi Academy/GameData",
  "D:/Steam/steamapps/common/Jedi Academy/GameData",
  "D:/Program Files (x86)/Steam/steamapps/common/Jedi Academy/GameData",
  "C:/GOG Games/Star Wars Jedi Knight Jedi Academy/GameData",
  "C:/GOG Games/Star Wars Jedi Knight - Jedi Academy/GameData",
  "D:/GOG Games/Star Wars Jedi Knight Jedi Academy/GameData",
  "D:/GOG Games/Star Wars Jedi Knight - Jedi Academy/GameData",
  "C:/Program Files (x86)/LucasArts/Star Wars Jedi Knight - Jedi Academy/GameData",
  "C:/Program Files/LucasArts/Star Wars Jedi Knight - Jedi Academy/GameData",
  "D:/Program Files (x86)/LucasArts/Star Wars Jedi Knight - Jedi Academy/GameData",
  "D:/Program Files/LucasArts/Star Wars Jedi Knight - Jedi Academy/GameData"
];

/**
 * A dir counts as GameData when it holds a `base` subdir (normal install) or
 * loose .pk3s (the user pointed the scanner at base/ itself).
 */
export async function isGameDataDir(fs: FsProbe, dir: string): Promise<boolean> {
  try {
    const low = (await fs.readDir(dir)).map((n) => n.toLowerCase());
    if (low.includes("base")) return true;
    return low.some((n) => n.endsWith(".pk3"));
  } catch {
    return false;
  }
}

/** First candidate that exists and looks like GameData. Null when none do. */
export async function probeGameData(fs: FsProbe, candidates: string[] = GAME_DATA_CANDIDATES): Promise<string | null> {
  for (const c of candidates) {
    let there = false;
    try {
      there = await fs.exists(c);
    } catch {
      continue;
    }
    if (!there) continue;
    if (await isGameDataDir(fs, c)) return c;
  }
  return null;
}
