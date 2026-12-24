// Duplicate, override and exact-copy detection for game text sources.
import type { GameFile } from "./gameFile";
import { comparePakPriority, isDownloadPak } from "./pk3Order";

export type GameSourceKind = "loose" | "pk3";

export interface GameSourceDescriptor {
  fileId: string;
  /** Game-relative virtual path. Matching is case-insensitive. */
  path: string;
  kind: GameSourceKind;
  /** PK3 relative path or file name when kind is "pk3". */
  container?: string;
  /** Loose-file load order / explicit ordering; higher wins ties. */
  order?: number;
  /** Stable content fingerprint for exact-copy grouping. */
  fingerprint?: string;
  bytes?: number;
}

export interface DuplicateGroup {
  path: string;
  /** Winner first, then shadowed entries from highest to lowest priority. */
  entries: GameSourceDescriptor[];
  winner: GameSourceDescriptor;
  shadowed: GameSourceDescriptor[];
}

export interface ExactCopyGroup {
  fingerprint: string;
  entries: GameSourceDescriptor[];
}

export interface DuplicateReport {
  groups: DuplicateGroup[];
  byPath: Map<string, DuplicateGroup>;
  exactCopies: ExactCopyGroup[];
}

export interface DuplicateOptions {
  /** OpenJK default is false (PK3 packs searched before loose files). */
  looseBeforePaks?: boolean;
}

function pathKey(path: string): string {
  return path.replace(/\\/g, "/").toLowerCase();
}

/**
 * Compare source priority. Positive means `a` wins over `b`.
 * PK3 priority follows paksort (`dl_` last = searched first); loose files use
 * their load order unless `looseBeforePaks` is enabled.
 */
export function compareSourcePriority(
  a: GameSourceDescriptor,
  b: GameSourceDescriptor,
  options: DuplicateOptions = {},
): number {
  const looseBeforePaks = options.looseBeforePaks ?? false;
  const aLoose = a.kind === "loose";
  const bLoose = b.kind === "loose";
  if (aLoose !== bLoose) {
    return aLoose === looseBeforePaks ? 1 : -1;
  }
  if (!aLoose && !bLoose) {
    const pakCompare = comparePakPriority(a.container ?? "", b.container ?? "");
    if (pakCompare !== 0) return pakCompare;
  }
  const orderCompare = (a.order ?? 0) - (b.order ?? 0);
  if (orderCompare !== 0) return orderCompare;
  return a.fileId < b.fileId ? -1 : a.fileId > b.fileId ? 1 : 0;
}

export function sortSourcesWinnerFirst(
  entries: GameSourceDescriptor[],
  options: DuplicateOptions = {},
): GameSourceDescriptor[] {
  return [...entries].sort((a, b) => -compareSourcePriority(a, b, options));
}

export function buildDuplicateReport(
  descriptors: GameSourceDescriptor[],
  options: DuplicateOptions = {},
): DuplicateReport {
  const ordered = descriptors.map((d, i) => ({ ...d, order: d.order ?? i }));
  const grouped = new Map<string, GameSourceDescriptor[]>();
  for (const descriptor of ordered) {
    const key = pathKey(descriptor.path);
    const list = grouped.get(key) ?? [];
    list.push(descriptor);
    grouped.set(key, list);
  }
  const groups: DuplicateGroup[] = [];
  const byPath = new Map<string, DuplicateGroup>();
  for (const [key, list] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (list.length < 2) continue;
    const entries = sortSourcesWinnerFirst(list, options);
    const group: DuplicateGroup = {
      path: entries[0].path,
      entries,
      winner: entries[0],
      shadowed: entries.slice(1),
    };
    groups.push(group);
    byPath.set(key, group);
  }

  const copies = new Map<string, GameSourceDescriptor[]>();
  for (const descriptor of ordered) {
    if (!descriptor.fingerprint) continue;
    const list = copies.get(descriptor.fingerprint) ?? [];
    list.push(descriptor);
    copies.set(descriptor.fingerprint, list);
  }
  const exactCopies: ExactCopyGroup[] = [...copies.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([fingerprint, entries]) => ({ fingerprint, entries }))
    .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));

  return { groups, byPath, exactCopies };
}

export function descriptorsFromGameFiles(files: GameFile[]): GameSourceDescriptor[] {
  return files.map((file, index) => ({
    fileId: file.id,
    path: file.virtualPath,
    kind: file.source.kind,
    ...(file.source.kind === "pk3" ? { container: file.source.pk3 } : {}),
    order: index,
    fingerprint: file.originalFingerprint,
    bytes: file.originalBytes.length,
  }));
}

export function buildDuplicateReportForFiles(
  files: GameFile[],
  options: DuplicateOptions = {},
): DuplicateReport {
  return buildDuplicateReport(descriptorsFromGameFiles(files), options);
}

/** Convenience: true when a descriptor comes from a download pak. */
export function isDownloadPakSource(source: GameSourceDescriptor): boolean {
  return source.kind === "pk3" && isDownloadPak(source.container ?? "");
}
