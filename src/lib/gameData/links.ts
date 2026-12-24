// Cross-file dependency graph for MB2/JA game data:
// map (.siege) -> team (.mbtc/.team) -> class (.mbch/.scl) -> assets.
import { isBlockToken, isKeyValueToken, walkTokens } from "../fa/token";
import { createDiagnostic, sortDiagnostics, type GameDataDiagnostic } from "./diagnostics";
import { buildDuplicateReportForFiles, type DuplicateReport } from "./duplicates";
import { GameAssetIndex, type GameAssetKind, type GameAssetRef } from "./gameAssetIndex";
import type { GameFile } from "./gameFile";
import { getScalarValuesInTokens } from "./format";
import { baseNameWithoutExtension, extensionOf } from "./profile";
import { BUILTIN_TEMPLATE_REGISTRY, type TemplateRegistry } from "./registry";
import type { FieldTemplate, ResolvedTemplate } from "./template";

export type LinkTargetKind =
  | "team" | "class" | "model" | "skin" | "shader" | "sound" | "effect" | "icon" | "map";

export type LinkFileKind = "map" | "team" | "class";

export interface LinkTarget {
  kind: LinkTargetKind;
  name: string;
  virtualPath: string;
  fromLoadedFile: boolean;
  shadowed: boolean;
}

export interface DependencyEdge {
  fromFile: string;
  fromKind: LinkFileKind;
  field: string;
  targetKind: LinkTargetKind;
  targetName: string;
  resolved: boolean;
  status: "resolved" | "missing" | "unverified";
  targets: LinkTarget[];
  shadowed: boolean;
  caseCollision: boolean;
}

export interface DependencyNode {
  id: string;
  kind: LinkTargetKind;
  name: string;
  virtualPath?: string;
  fileId?: string;
}

export interface DependencyGraphOptions {
  registry?: TemplateRegistry;
  assetIndex?: GameAssetIndex;
  duplicates?: DuplicateReport;
}

interface FileInfo {
  file: GameFile;
  kind: LinkFileKind;
  stem: string;
  aliases: string[];
}

function fileKind(file: GameFile): LinkFileKind | null {
  const ext = extensionOf(file.virtualPath);
  if (ext === ".siege") return "map";
  if (ext === ".mbtc" || ext === ".team") return "team";
  if (ext === ".mbch" || ext === ".scl") return "class";
  return null;
}

function internalName(file: GameFile): string | undefined {
  const header = file.document.findBlock("ClassInfo");
  const scope = header ? header.children : file.document.tokens;
  return getScalarValuesInTokens(scope, "name")[0];
}

function aliasesFor(file: GameFile, kind: LinkFileKind): string[] {
  const out = new Set<string>();
  const stem = baseNameWithoutExtension(file.virtualPath);
  out.add(stem.toLowerCase());
  const name = internalName(file);
  if (name) out.add(name.toLowerCase());
  if (kind === "map") {
    // missionname is an optional alias for direct lookup
    const mission = file.document.getValue("missionname");
    if (mission) out.add(mission.toLowerCase());
  }
  return [...out];
}

function hasCaseVariants(paths: string[]): boolean {
  const raw = new Set(paths);
  const lower = new Set(paths.map(p => p.toLowerCase()));
  return raw.size > 1 && lower.size < raw.size;
}

function targetKey(kind: LinkTargetKind, name: string): string {
  return `${kind}:${name.trim().toLowerCase()}`;
}

function collectFieldTypes(fields: FieldTemplate[], map: Map<string, FieldTemplate>): void {
  for (const field of fields) {
    const lower = field.field.toLowerCase();
    if (!map.has(lower)) map.set(lower, field);
    if (field.fields) collectFieldTypes(field.fields, map);
  }
}

const CLASSIFIER_OVERRIDES: { pattern: RegExp; kind: LinkTargetKind }[] = [
  { pattern: /^uishader(_\d+)?$/i, kind: "icon" },
  { pattern: /^customspecicon_\d+$/i, kind: "icon" },
  { pattern: /^class_shader$/i, kind: "icon" },
  { pattern: /^uioverlay(_[lcr])?$/i, kind: "shader" },
  { pattern: /^icon$/i, kind: "icon" },
  { pattern: /^(newworldmodel|newviewmodel|newhandsmodel|newhandmodel|newbarrelmodel|correctedworldmodel|missilemodel|altmissilemodel|headswapmodel)$/i, kind: "model" },
  { pattern: /^(flashsound\d+|altflashsound\d+|chargesound|primchargesound|altchargesound|missilesound|altmissilesound|selectsound|bargesoundoverride|ragesoundoverride)$/i, kind: "sound" },
  { pattern: /^(muzzleeffect|altmuzzleeffect|missileeffect|missilemisseffect|missilemisseffectenhanced|altmissilemisseffect|altmissilemisseffectenhanced|missilehithumaneffect|missilehitdroideffect|altmissilehithumaneffect|altmissilehitdroideffect|missile3effect|altmissileeffect|powerupshoteffect|coneeffect)$/i, kind: "effect" },
  { pattern: /^(handshader|handshader2)$/i, kind: "shader" },
];

function classifyClassReference(fieldName: string, template: ResolvedTemplate | null): LinkTargetKind | null {
  for (const override of CLASSIFIER_OVERRIDES) {
    if (override.pattern.test(fieldName)) return override.kind;
  }
  if (!template) return null;
  const map = new Map<string, FieldTemplate>();
  collectFieldTypes(template.fields, map);
  const field = map.get(fieldName.toLowerCase());
  if (!field) return null;
  switch (field.type) {
    case "modelRef": return "model";
    case "skinRef": return "skin";
    case "shaderRef": return "shader";
    case "soundRef": return "sound";
    case "effectRef": return "effect";
    default: return null;
  }
}

export class DependencyGraph {
  readonly files: GameFile[];
  readonly edges: DependencyEdge[];
  readonly nodes: DependencyNode[];
  readonly assetIndex: GameAssetIndex;
  readonly duplicates: DuplicateReport;
  readonly infos: FileInfo[];

  constructor(files: GameFile[], edges: DependencyEdge[], nodes: DependencyNode[],
    assetIndex: GameAssetIndex, duplicates: DuplicateReport, infos: FileInfo[]) {
    this.files = files;
    this.edges = edges;
    this.nodes = nodes;
    this.assetIndex = assetIndex;
    this.duplicates = duplicates;
    this.infos = infos;
  }

  private infoFor(input: GameFile | string): FileInfo | undefined {
    if (typeof input !== "string") {
      return this.infos.find(i => i.file === input)
        ?? this.infos.find(i => i.file.virtualPath.toLowerCase() === input.virtualPath.toLowerCase());
    }
    const lower = input.toLowerCase();
    const byPath = this.infos.find(i => i.file.virtualPath.toLowerCase() === lower);
    if (byPath) return byPath;
    return this.infos.find(i => i.aliases.includes(lower));
  }

  private aliasesForInput(input: GameFile | string): Set<string> {
    const info = this.infoFor(input);
    if (info) return new Set(info.aliases);
    if (typeof input === "string") return new Set([input.toLowerCase()]);
    return new Set([
      input.virtualPath.toLowerCase(),
      baseNameWithoutExtension(input.virtualPath).toLowerCase(),
    ]);
  }

  private teamInfoFor(input: GameFile | string): FileInfo | undefined {
    const info = this.infoFor(input);
    if (info && info.kind === "team") return info;
    const aliases = this.aliasesForInput(input);
    return this.infos.find(i => i.kind === "team" && i.aliases.some(a => aliases.has(a)));
  }

  /** Outgoing dependency edges from a loaded file. */
  dependenciesOf(input: GameFile | string): DependencyEdge[] {
    const info = this.infoFor(input);
    if (!info) return [];
    return this.edges.filter(e => e.fromFile.toLowerCase() === info.file.virtualPath.toLowerCase());
  }

  /** Incoming dependency edges whose target resolves to this file or name. */
  dependentsOf(input: GameFile | string): DependencyEdge[] {
    const aliases = this.aliasesForInput(input);
    return this.edges.filter(e => aliases.has(e.targetName.toLowerCase())
      || e.targets.some(t => aliases.has(baseNameWithoutExtension(t.virtualPath).toLowerCase())));
  }

  /** Team file stems whose Classes/subclasses reference the class. */
  teamsForClass(input: GameFile | string): string[] {
    const aliases = this.aliasesForInput(input);
    const out: string[] = [];
    for (const edge of this.edges) {
      if (edge.targetKind !== "class") continue;
      if (!aliases.has(edge.targetName.toLowerCase())) continue;
      const info = this.infos.find(i => i.file.virtualPath.toLowerCase() === edge.fromFile.toLowerCase());
      const name = info?.stem ?? baseNameWithoutExtension(edge.fromFile);
      if (!out.some(n => n.toLowerCase() === name.toLowerCase())) out.push(name);
    }
    return out;
  }

  /** Class target names referenced by a team (Classes and SubclassesForClassN). */
  classesForTeam(input: GameFile | string): string[] {
    const info = this.teamInfoFor(input);
    if (!info) return [];
    const out: string[] = [];
    for (const edge of this.edges) {
      if (edge.targetKind !== "class") continue;
      if (edge.fromFile.toLowerCase() !== info.file.virtualPath.toLowerCase()) continue;
      if (!out.some(n => n.toLowerCase() === edge.targetName.toLowerCase())) out.push(edge.targetName);
    }
    return out;
  }

  /** Maps whose UseTeam chain reaches the given team or class. */
  usedByMaps(input: GameFile | string): string[] {
    const info = this.infoFor(input);
    if (info?.kind === "map") return [info.stem];
    const teams = new Set<string>();
    if (info?.kind === "team") {
      for (const alias of info.aliases) teams.add(alias);
    } else {
      for (const team of this.teamsForClass(input)) teams.add(team.toLowerCase());
      // Also allow a direct team alias passed as a string
      for (const alias of this.aliasesForInput(input)) {
        if (this.infos.some(i => i.kind === "team" && i.aliases.includes(alias))) teams.add(alias);
      }
    }
    const out: string[] = [];
    for (const edge of this.edges) {
      if (edge.targetKind !== "team") continue;
      const targetAliases = new Set([edge.targetName.toLowerCase()]);
      const targetInfo = this.infos.find(i => i.kind === "team" && i.aliases.includes(edge.targetName.toLowerCase()));
      if (targetInfo) for (const alias of targetInfo.aliases) targetAliases.add(alias);
      if (![...teams].some(team => targetAliases.has(team))) continue;
      const mapInfo = this.infos.find(i => i.file.virtualPath.toLowerCase() === edge.fromFile.toLowerCase());
      const name = mapInfo?.stem ?? baseNameWithoutExtension(edge.fromFile);
      if (!out.some(n => n.toLowerCase() === name.toLowerCase())) out.push(name);
    }
    return out;
  }

  /** All dependency edges that mention a team or class name. */
  edgesForTarget(kind: LinkTargetKind, name: string): DependencyEdge[] {
    const key = name.trim().toLowerCase();
    return this.edges.filter(e => e.targetKind === kind && e.targetName.toLowerCase() === key);
  }
}

/** Build the map -> team -> class -> asset dependency graph. */
export function buildDependencyGraph(
  files: GameFile[],
  options: DependencyGraphOptions = {},
): DependencyGraph {
  const registry = options.registry ?? BUILTIN_TEMPLATE_REGISTRY;
  const assetIndex = options.assetIndex ?? (() => {
    const index = new GameAssetIndex();
    for (const file of files) {
      index.addPath(file.virtualPath, file.id);
      index.addDocument(file);
    }
    return index;
  })();
  const duplicates = options.duplicates ?? buildDuplicateReportForFiles(files);

  const infos: FileInfo[] = [];
  for (const file of files) {
    const kind = fileKind(file);
    if (!kind) continue;
    infos.push({ file, kind, stem: baseNameWithoutExtension(file.virtualPath), aliases: aliasesFor(file, kind) });
  }
  const classInfos = infos.filter(i => i.kind === "class");
  const teamInfos = infos.filter(i => i.kind === "team");

  const shadowedPath = (path: string): boolean => {
    const group = duplicates.byPath.get(path.replace(/\\/g, "/").toLowerCase());
    return (group?.shadowed.length ?? 0) > 0;
  };
  const caseCollisionForPath = (path: string): boolean => {
    const group = duplicates.byPath.get(path.replace(/\\/g, "/").toLowerCase());
    if (!group || group.entries.length < 2) return false;
    return hasCaseVariants(group.entries.map(e => e.path));
  };

  function resolveClassTeam(kind: "class" | "team", name: string): {
    targets: LinkTarget[]; resolved: boolean; shadowed: boolean; caseCollision: boolean;
  } {
    const wanted = name.trim().toLowerCase();
    const fileInfos = kind === "class" ? classInfos : teamInfos;
    const targets: LinkTarget[] = [];
    for (const info of fileInfos) {
      if (!info.aliases.includes(wanted)) continue;
      targets.push({
        kind, name, virtualPath: info.file.virtualPath, fromLoadedFile: true,
        shadowed: shadowedPath(info.file.virtualPath),
      });
    }
    const indexed = assetIndex.find(kind, name);
    for (const ref of indexed) {
      if (targets.some(t => t.virtualPath.toLowerCase() === ref.path.toLowerCase())) continue;
      targets.push({
        kind, name: ref.name, virtualPath: ref.path, fromLoadedFile: false,
        shadowed: shadowedPath(ref.path),
      });
    }
    const paths = targets.map(t => t.virtualPath);
    return {
      targets,
      resolved: targets.length > 0,
      shadowed: targets.some(t => t.shadowed),
      caseCollision: hasCaseVariants(paths)
        || paths.some(p => caseCollisionForPath(p)),
    };
  }

  function resolveAsset(kind: GameAssetKind, name: string): {
    targets: LinkTarget[]; resolved: boolean; caseCollision: boolean; indexed: boolean;
  } {
    const indexed = assetIndex.count(kind) > 0;
    let refs: GameAssetRef[] = assetIndex.find(kind, name);
    if (refs.length === 0 && kind === "icon") refs = assetIndex.find("shader", name);
    if (refs.length === 0 && (kind === "model" || kind === "skin" || kind === "icon")) {
      const wanted = name.trim().toLowerCase();
      refs = assetIndex.all(kind).filter(ref => {
        const lower = ref.path.toLowerCase();
        return lower === wanted || lower.endsWith("/" + wanted)
          || lower.includes("/" + wanted + "/");
      });
    }
    const paths = refs.map(r => r.path);
    return {
      indexed,
      targets: refs.map(r => ({
        kind, name: r.name, virtualPath: r.path, fromLoadedFile: false,
        shadowed: shadowedPath(r.path),
      })),
      resolved: refs.length > 0,
      caseCollision: hasCaseVariants(paths)
        || refs.some(r => hasCaseVariants([r.name, r.path])),
    };
  }

  function edge(
    from: GameFile, fromKind: LinkFileKind, field: string, targetKind: LinkTargetKind,
    targetName: string, resolution: { targets: LinkTarget[]; resolved: boolean; shadowed?: boolean; caseCollision?: boolean; indexed?: boolean },
  ): DependencyEdge {
    const status: DependencyEdge["status"] = resolution.resolved
      ? "resolved"
      : resolution.indexed === false ? "unverified" : "missing";
    return {
      fromFile: from.virtualPath,
      fromKind,
      field,
      targetKind,
      targetName,
      resolved: resolution.resolved,
      status,
      targets: resolution.targets,
      shadowed: resolution.shadowed ?? resolution.targets.some(t => t.shadowed),
      caseCollision: resolution.caseCollision ?? false,
    };
  }

  const edges: DependencyEdge[] = [];
  for (const info of infos) {
    const { file, kind } = info;
    if (kind === "map") {
      for (const token of walkTokens(file.document.tokens)) {
        if (!isKeyValueToken(token) || token.key.toLowerCase() !== "useteam") continue;
        const value = token.value.trim();
        if (!value) continue;
        edges.push(edge(file, kind, "UseTeam", "team", value, { ...resolveClassTeam("team", value) }));
      }
    } else if (kind === "team") {
      for (const block of file.document.tokens) {
        if (!isBlockToken(block)) continue;
        const blockKey = block.key.toLowerCase();
        if (blockKey === "classes") {
          for (const child of block.children) {
            if (!isKeyValueToken(child) || !/^class\d+$/i.test(child.key)) continue;
            const value = child.value.trim();
            if (!value) continue;
            edges.push(edge(file, kind, `${block.key}.${child.key}`, "class", value, { ...resolveClassTeam("class", value) }));
          }
        } else if (/^subclassesforclass\d+$/i.test(block.key)) {
          for (const child of block.children) {
            if (!isKeyValueToken(child) || !/^subclass\d+$/i.test(child.key)) continue;
            const value = child.value.trim();
            if (!value) continue;
            edges.push(edge(file, kind, `${block.key}.${child.key}`, "class", value, { ...resolveClassTeam("class", value) }));
          }
        }
      }
    } else {
      const template = file.template ?? registry.getByExtension(extensionOf(file.virtualPath)) ?? null;
      for (const token of walkTokens(file.document.tokens)) {
        if (!isKeyValueToken(token) || !token.hasValue) continue;
        const refKind = classifyClassReference(token.key, template);
        if (!refKind) continue;
        for (const part of token.value.split("|")) {
          const value = part.trim();
          if (!value || value === "0" || value === "-1" || value.toLowerCase() === "none") continue;
          if (refKind === "model" || refKind === "skin" || refKind === "shader"
            || refKind === "sound" || refKind === "effect" || refKind === "icon") {
            edges.push(edge(file, kind, token.key, refKind, value, { ...resolveAsset(refKind, value) }));
          }
        }
      }
    }
  }

  const nodes: DependencyNode[] = [];
  for (const info of infos) {
    nodes.push({ id: `file:${info.file.virtualPath.toLowerCase()}`, kind: info.kind,
      name: info.stem, virtualPath: info.file.virtualPath, fileId: info.file.id });
  }
  const seenNodes = new Set(nodes.map(n => n.id));
  for (const e of edges) for (const target of e.targets) {
    const id = `asset:${target.kind}:${target.virtualPath.toLowerCase()}`;
    if (seenNodes.has(id)) continue;
    seenNodes.add(id);
    nodes.push({ id, kind: target.kind, name: target.name, virtualPath: target.virtualPath });
  }
  return new DependencyGraph(files, edges, nodes, assetIndex, duplicates, infos);
}

export interface LinkDiagnosticOptions {
  /** "pack" escalates missing class/team references to errors. */
  mode?: "validate" | "pack";
}

/** FG005/FG006/FG008 diagnostics from a dependency graph. */
export function validateDependencyGraph(
  graph: DependencyGraph,
  options: LinkDiagnosticOptions = {},
): GameDataDiagnostic[] {
  const pack = options.mode === "pack";
  const diagnostics: GameDataDiagnostic[] = [];
  for (const edge of graph.edges) {
    if (edge.status === "missing") {
      if (edge.targetKind === "class") {
        diagnostics.push(createDiagnostic({
          code: pack ? "FG008" : "FG005", severity: pack ? "error" : "warning",
          file: edge.fromFile, key: edge.field,
          message: `referenced class "${edge.targetName}" was not found in loaded game data${edge.fromKind === "team" ? " or the configured game install" : ""}`,
        }));
      } else if (edge.targetKind === "team") {
        diagnostics.push(createDiagnostic({
          code: "FG005", severity: pack ? "error" : "warning",
          file: edge.fromFile, key: edge.field,
          message: `referenced team "${edge.targetName}" was not found in loaded game data or the configured game install`,
        }));
      } else {
        diagnostics.push(createDiagnostic({
          code: "FG005", severity: "warning",
          file: edge.fromFile, key: edge.field,
          message: `referenced ${edge.targetKind} "${edge.targetName}" was not found in the asset index`,
        }));
      }
    }
    if (edge.shadowed) {
      diagnostics.push(createDiagnostic({
        code: "FG006", severity: "warning",
        file: edge.fromFile, key: edge.field,
        message: `referenced ${edge.targetKind} "${edge.targetName}" has shadowed or overridden copies`,
      }));
    }
    if (edge.caseCollision) {
      diagnostics.push(createDiagnostic({
        code: "FG006", severity: "warning",
        file: edge.fromFile, key: edge.field,
        message: `referenced ${edge.targetKind} "${edge.targetName}" has targets that differ only by case`,
      }));
    }
  }
  return sortDiagnostics(diagnostics);
}

export interface PackReadinessOptions {
  /** Waive a missing target explicitly, e.g. "class:Siege_Soldier". */
  waived?: string[];
  /** Class names known to be provided by the game install outside the pack. */
  gameClasses?: string[];
  /** Team names known to be provided by the game install outside the pack. */
  gameTeams?: string[];
}

export interface PackReadiness {
  ready: boolean;
  blockers: GameDataDiagnostic[];
  warnings: GameDataDiagnostic[];
  waived: string[];
  missingClasses: string[];
  missingTeams: string[];
  fromGameInstall: string[];
}

/**
 * Pack readiness: every referenced class/team must resolve to a loaded pack
 * file, an installed game asset, or an explicit waiver. Missing class/team
 * references block packing; shadowing and missing assets are warnings.
 */
export function buildPackReadiness(
  graph: DependencyGraph,
  options: PackReadinessOptions = {},
): PackReadiness {
  const waivedSet = new Set((options.waived ?? []).map(w => w.trim().toLowerCase()));
  const gameClasses = new Set((options.gameClasses ?? []).map(n => n.trim().toLowerCase()));
  const gameTeams = new Set((options.gameTeams ?? []).map(n => n.trim().toLowerCase()));
  const loadedClassPaths = new Set(graph.infos.filter(i => i.kind === "class")
    .map(i => i.file.virtualPath.toLowerCase()));
  const loadedTeamPaths = new Set(graph.infos.filter(i => i.kind === "team")
    .map(i => i.file.virtualPath.toLowerCase()));
  const blockers: GameDataDiagnostic[] = [];
  const warnings: GameDataDiagnostic[] = [];
  const waived: string[] = [];
  const missingClasses: string[] = [];
  const missingTeams: string[] = [];
  const fromGameInstall: string[] = [];

  for (const edge of graph.edges) {
    const key = targetKey(edge.targetKind, edge.targetName);
    if (edge.targetKind === "class" || edge.targetKind === "team") {
      const fromPack = edge.targets.some(t =>
        (edge.targetKind === "class" ? loadedClassPaths : loadedTeamPaths).has(t.virtualPath.toLowerCase()));
      const gameSet = edge.targetKind === "class" ? gameClasses : gameTeams;
      const fromGame = !fromPack && (gameSet.has(edge.targetName.toLowerCase())
        || (edge.resolved && edge.targets.some(t => !t.fromLoadedFile)));
      if (!fromPack) {
        if (fromGame) {
          if (!fromGameInstall.includes(key)) fromGameInstall.push(key);
        } else if (waivedSet.has(key)) {
          if (!waived.includes(key)) waived.push(key);
        } else if (edge.targetKind === "class") {
          if (!missingClasses.some(n => n.toLowerCase() === edge.targetName.toLowerCase())) missingClasses.push(edge.targetName);
          blockers.push(createDiagnostic({
            code: "FG008", severity: "error", file: edge.fromFile, key: edge.field,
            message: `referenced custom class "${edge.targetName}" is missing from the pack and the game install`,
          }));
        } else {
          if (!missingTeams.some(n => n.toLowerCase() === edge.targetName.toLowerCase())) missingTeams.push(edge.targetName);
          blockers.push(createDiagnostic({
            code: "FG005", severity: "error", file: edge.fromFile, key: edge.field,
            message: `referenced team "${edge.targetName}" is missing from the pack and the game install`,
          }));
        }
      }
    } else if (edge.status === "missing") {
      warnings.push(createDiagnostic({
        code: "FG005", severity: "warning", file: edge.fromFile, key: edge.field,
        message: `referenced ${edge.targetKind} "${edge.targetName}" was not found in the asset index`,
      }));
    }
    if (edge.shadowed) {
      warnings.push(createDiagnostic({
        code: "FG006", severity: "warning", file: edge.fromFile, key: edge.field,
        message: `referenced ${edge.targetKind} "${edge.targetName}" has shadowed or overridden copies`,
      }));
    }
  }
  return {
    ready: blockers.length === 0,
    blockers: sortDiagnostics(blockers),
    warnings: sortDiagnostics(warnings),
    waived,
    missingClasses,
    missingTeams,
    fromGameInstall,
  };
}
