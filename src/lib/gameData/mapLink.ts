// Cross-file map linkage: .siege UseTeam -> .mbtc/.team -> .mbch/.scl.
import { isBlockToken, isKeyValueToken, walkTokens } from "../fa/token";
import type { GameFile } from "./gameFile";
import { baseNameWithoutExtension, extensionOf } from "./profile";

export interface MapTeamLink {
  mapName: string;
  teamName: string;
  sourceFileId: string;
}

export interface TeamClassLink {
  teamName: string;
  className: string;
  sourceFileId: string;
}

/**
 * Bidirectional reference graph for map -> team -> class.
 * All lookups are case-insensitive and aliases (file stem, internal name)
 * are resolved to the team/class file that supplied them.
 */
export class MapLink {
  readonly mapTeams: MapTeamLink[] = [];
  readonly teamClasses: TeamClassLink[] = [];
  private readonly teamAliasToKey = new Map<string, string>();
  private readonly teamAliases = new Map<string, Set<string>>();
  private readonly classAliasToStem = new Map<string, string>();
  private readonly classAliases = new Map<string, Set<string>>();

  private static uniquePush<T>(list: T[], item: T, same: (a: T, b: T) => boolean): void {
    if (!list.some(existing => same(existing, item))) list.push(item);
  }

  private addTeamAlias(teamKey: string, alias: string): void {
    const key = teamKey.toLowerCase();
    const aliasKey = alias.trim().toLowerCase();
    if (!aliasKey) return;
    this.teamAliasToKey.set(aliasKey, key);
    const set = this.teamAliases.get(key) ?? new Set<string>();
    set.add(aliasKey);
    this.teamAliases.set(key, set);
  }

  private addClassAlias(classKey: string, alias: string): void {
    const key = classKey.toLowerCase();
    const aliasKey = alias.trim().toLowerCase();
    if (!aliasKey) return;
    this.classAliasToStem.set(aliasKey, key);
    const set = this.classAliases.get(key) ?? new Set<string>();
    set.add(aliasKey);
    this.classAliases.set(key, set);
  }

  addFromSiegeDocument(file: GameFile): void {
    const mapName = baseNameWithoutExtension(file.virtualPath);
    for (const token of walkTokens(file.document.tokens)) {
      if (!isKeyValueToken(token) || token.key.toLowerCase() !== "useteam") continue;
      const teamName = token.value.trim();
      if (!teamName) continue;
      MapLink.uniquePush(this.mapTeams,
        { mapName, teamName, sourceFileId: file.id },
        (a, b) => a.mapName.toLowerCase() === b.mapName.toLowerCase()
          && a.teamName.toLowerCase() === b.teamName.toLowerCase());
    }
  }

  addFromTeamDocument(file: GameFile): void {
    const teamName = baseNameWithoutExtension(file.virtualPath);
    const teamKey = teamName.toLowerCase();
    this.addTeamAlias(teamKey, teamName);
    const displayName = file.document.getValue("name");
    if (displayName) this.addTeamAlias(teamKey, displayName);

    for (const token of file.document.tokens) {
      if (!isBlockToken(token)) continue;
      const key = token.key.toLowerCase();
      if (key === "classes") {
        for (const child of token.children) {
          if (isKeyValueToken(child) && /^class\d+$/i.test(child.key) && child.value.trim()) {
            const className = child.value.trim();
            MapLink.uniquePush(this.teamClasses,
              { teamName, className, sourceFileId: file.id },
              (a, b) => a.teamName.toLowerCase() === b.teamName.toLowerCase()
                && a.className.toLowerCase() === b.className.toLowerCase());
          }
        }
      } else if (/^subclassesforclass\d+$/i.test(token.key)) {
        for (const child of token.children) {
          if (isKeyValueToken(child) && /^subclass\d+$/i.test(child.key) && child.value.trim()) {
            const className = child.value.trim();
            MapLink.uniquePush(this.teamClasses,
              { teamName, className, sourceFileId: file.id },
              (a, b) => a.teamName.toLowerCase() === b.teamName.toLowerCase()
                && a.className.toLowerCase() === b.className.toLowerCase());
          }
        }
      }
    }
  }

  addFromClassDocument(file: GameFile): void {
    const className = baseNameWithoutExtension(file.virtualPath);
    const classKey = className.toLowerCase();
    this.addClassAlias(classKey, className);
    const internalName = file.document.getValue("name", "ClassInfo");
    if (internalName) this.addClassAlias(classKey, internalName);
  }

  /** All aliases for a class reference (file stem and internal name). */
  classAliasesFor(className: string): Set<string> {
    const lower = className.trim().toLowerCase();
    const stem = this.classAliasToStem.get(lower) ?? lower;
    return new Set(this.classAliases.get(stem) ?? [lower]);
  }

  /** Canonical team key for a UseTeam value or team display name. */
  resolveTeamKey(teamName: string): string {
    const lower = teamName.trim().toLowerCase();
    return this.teamAliasToKey.get(lower) ?? lower;
  }

  /** Maps whose UseTeam resolves to the given team name or alias. */
  mapsForTeam(teamName: string): string[] {
    const key = this.resolveTeamKey(teamName);
    const out: string[] = [];
    for (const link of this.mapTeams) {
      if (this.resolveTeamKey(link.teamName) === key) {
        if (!out.some(x => x.toLowerCase() === link.mapName.toLowerCase())) out.push(link.mapName);
      }
    }
    return out;
  }

  /** Teams whose Classes or subclasses include the class (alias-aware). */
  teamsUsingClass(className: string): string[] {
    const aliases = this.classAliasesFor(className);
    const out: string[] = [];
    for (const link of this.teamClasses) {
      if (aliases.has(link.className.toLowerCase())
        && !out.some(x => x.toLowerCase() === link.teamName.toLowerCase())) {
        out.push(link.teamName);
      }
    }
    return out;
  }

  /** Maps that reach the class through a team. */
  mapsForClass(className: string): string[] {
    const out: string[] = [];
    for (const team of this.teamsUsingClass(className)) {
      for (const map of this.mapsForTeam(team)) {
        if (!out.some(x => x.toLowerCase() === map.toLowerCase())) out.push(map);
      }
    }
    return out;
  }

  /** Direct for team/siege files; team->class chain for class files. */
  mapsUsingFile(file: GameFile): string[] {
    const ext = extensionOf(file.virtualPath);
    const stem = baseNameWithoutExtension(file.virtualPath);
    if (ext === ".mbtc" || ext === ".team") return this.mapsForTeam(stem);
    if (ext === ".mbch" || ext === ".scl") return this.mapsForClass(stem);
    if (ext === ".siege") return [stem];
    return [];
  }

  static fromFiles(files: GameFile[]): MapLink {
    const links = new MapLink();
    for (const file of files) {
      const ext = extensionOf(file.virtualPath);
      if (ext === ".siege") links.addFromSiegeDocument(file);
    }
    for (const file of files) {
      const ext = extensionOf(file.virtualPath);
      if (ext === ".mbtc" || ext === ".team") links.addFromTeamDocument(file);
    }
    for (const file of files) {
      const ext = extensionOf(file.virtualPath);
      if (ext === ".mbch" || ext === ".scl") links.addFromClassDocument(file);
    }
    return links;
  }
}
