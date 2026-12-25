import type { FaEncoding } from "../lib/fa/encoding";

/** Authored game text stored inside the EmBeeMap project file. */
export interface AuthoredGameFile {
  /** Normalized, game-relative virtual path (forward slashes). */
  path: string;
  format: string;
  encoding: FaEncoding;
  bom: boolean;
  text: string;
  origin: "authored" | "imported";
  /** Descriptive only; never used to load at runtime. */
  source?: string;
  originalSha256?: string;
  /** Baseline text before edits, used by headless diff and revert. Optional. */
  originalText?: string;
}

/** Map keyed by normalized game-relative path. */
export type GameFilesMap = Record<string, AuthoredGameFile>;
