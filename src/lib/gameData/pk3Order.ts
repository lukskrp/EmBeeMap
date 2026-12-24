// OpenJK PK3 search order and path comparison.
// Mirrors FS_PathCmp / paksort in OpenJK files.cpp:
// - comparison is case-insensitive; '\' and ':' read as '/'
// - dl_ paks sort after normal paks and therefore win
// - FS_AddGameDirectory sorts ascending and pushes packs onto the head of the
//   search path, so the last-sorted pak is searched first

function baseName(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

export function isDownloadPak(name: string): boolean {
  return baseName(name).toLowerCase().startsWith("dl_");
}

/** OpenJK `FS_PathCmp`: case-insensitive with '\' and ':' treated as '/'. */
export function pathCompare(a: string, b: string): number {
  let i = 0;
  let j = 0;
  for (;;) {
    let c1 = i < a.length ? a.charCodeAt(i++) : 0;
    let c2 = j < b.length ? b.charCodeAt(j++) : 0;
    if (c1 >= 97 && c1 <= 122) c1 -= 32;
    if (c2 >= 97 && c2 <= 122) c2 -= 32;
    if (c1 === 92 || c1 === 58) c1 = 47;
    if (c2 === 92 || c2 === 58) c2 = 47;
    if (c1 !== c2) return c1 < c2 ? -1 : 1;
    if (c1 === 0) return 0;
  }
}

/**
 * paksort comparator: > 0 means `a` sorts after `b` and is therefore searched
 * first (higher priority).
 */
export function comparePakPriority(a: string, b: string): number {
  const aDl = isDownloadPak(a);
  const bDl = isDownloadPak(b);
  if (aDl && !bDl) return 1;
  if (!aDl && bDl) return -1;
  return pathCompare(baseName(a), baseName(b));
}

/** Return package names in winner-first order. */
export function sortPaksByPriority(paks: Iterable<string>): string[] {
  return [...paks].sort((a, b) => comparePakPriority(b, a));
}
