// Engine limits recorded in specs/fa-authoring-spec.md.
// Strict "< limit" checks match the game's parser conditions.

export const FA_LIMITS = {
  MBCH_FILE: 16384,
  MBCH_CLASS_INFO: 8192,
  MBCH_WEAPON_INFO: 4096,
  MBCH_FORCE_INFO: 2048,
  MBCH_VALUE: 2048,
  MBTC_FILE: 4096,
  SCL_FILE: 4096,
  TEAM_FILE: 2048,
  SIEGE_FILE: 16384,
  MAX_CLASSES_PER_TEAM: 6,
  MAX_SUBCLASSES: 42,
  MAX_SUBCLASS_SLOTS: 41,
  MAX_JA_TEAM_CLASSES: 16,
} as const;

export type FaLimitName = keyof typeof FA_LIMITS;

export interface FaLimitStatus {
  limit: number;
  bytes: number;
  remaining: number;
  exceeded: boolean;
  nearLimit: boolean;
}

/** Report byte-limit status using the same strict boundary as the game parser. */
export function faLimitStatus(limit: number, bytes: number): FaLimitStatus {
  return {
    limit,
    bytes,
    remaining: limit - bytes,
    exceeded: bytes >= limit,
    nearLimit: bytes < limit && limit - bytes <= 256,
  };
}

/** UTF-8 byte length without depending on Buffer or Node APIs. */
export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
