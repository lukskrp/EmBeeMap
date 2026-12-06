// pack-project: build a GameData-ready .pk3 from a project file, headlessly.
// Pure app libs only (buildPack/packZip); no UI store, no GUI.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPack, packZip, type PackExtra } from "../../../src/lib/pack";
import { BUILTIN_PACK_TEXTURES } from "../../../src/lib/builtinTextures";
import { validateProject } from "../../../src/lib/validation";
import type { LoadedProject } from "../project";
import { CodedError, fail, ok, type Envelope } from "../envelope";

export interface PackProjectArgs {
  out: string;
  bsp?: string;
  longName?: string;
  arenaType?: string;
  fraglimit?: number;
  includeMapSource?: boolean;
}

const here = dirname(fileURLToPath(import.meta.url));
/** Works from both mcp/src/ops (vitest) and the bundled mcp/dist (plain node). */
function findRepoRoot(): string {
  let dir = here;
  for (let i = 0; i < 6 && dir !== dirname(dir); i++) {
    if (existsSync(join(dir, "src", "assets", "textures"))) return dir;
    dir = dirname(dir);
  }
  return join(here, "..", "..", "..");
}
const repoRoot = findRepoRoot();

/** Bundled CC0 textures live as local source files; game path -> source path. */
function builtinPresetFiles(): PackExtra[] {
  const out: PackExtra[] = [];
  for (const path of BUILTIN_PACK_TEXTURES) {
    const localRel = path.replace(/^textures\/embeemap_starter\//, "textures/starter/");
    try {
      out.push({ path, data: new Uint8Array(readFileSync(join(repoRoot, "src", "assets", localRel))) });
    } catch {
      // A missing bundled texture is a build problem, not a map error — pack
      // continues and reports via the normal preset-missing path in the UI.
    }
  }
  return out;
}

export function packProjectOp(proj: LoadedProject, a: PackProjectArgs): Envelope<Record<string, unknown>> {
  const f = proj.file;
  const issues = validateProject(f.mapDoc, f.siege, f.icarusScripts ?? [], f.presets ?? [], f.generatedSkies ?? []);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length) {
    return fail("VALIDATION", `pack blocked: ${errors.map((e) => e.code).join(", ")}`, {
      errors: errors.map((e) => ({ code: e.code, severity: "error" as const, message: e.message })),
      warnings: [],
    });
  }
  let bsp: { fileName: string; data: Uint8Array } | undefined;
  if (a.bsp) {
    try {
      bsp = { fileName: a.bsp.split(/[\\/]/).pop() || "map.bsp", data: new Uint8Array(readFileSync(a.bsp)) };
    } catch {
      throw new CodedError("IO", `cannot read bsp: ${a.bsp}`);
    }
  }
  const build = buildPack(f.mapDoc, f.siege, f.teamConfigs, {
    includeMapSource: a.includeMapSource === true,
    bsp,
    extras: [],
    arenaLongName: a.longName || f.mapDoc.mapName,
    arenaType: a.arenaType || "MB",
    arenaFraglimit: a.fraglimit,
    presetFiles: builtinPresetFiles(),
    generatedSkies: f.generatedSkies ?? [],
  });
  if (build.errors.length) {
    return fail("VALIDATION", `pack blocked: ${build.errors.join("; ")}`, {
      errors: build.errors.map((message) => ({ code: "PACK", severity: "error" as const, message })),
      warnings: build.warnings.map((message) => ({ code: "PACK", severity: "warn" as const, message })),
    });
  }
  const data = packZip(build.entries);
  try {
    writeFileSync(a.out, data);
  } catch {
    throw new CodedError("IO", `cannot write pk3: ${a.out}`);
  }
  return ok({
    path: a.out, bytes: data.length,
    entries: build.manifest.map((m) => m.path),
    warnings: build.warnings,
  });
}
