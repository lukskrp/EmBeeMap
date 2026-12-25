// embee: headless CLI for EmBeeMap project files. Read-only except for
// explicit --out writes (copies-first: never overwrites the input).
//
//   embee [--json] <command> [options]
//   validate --project F            run the app validator
//   inspect --project F             counts, bbox, spawns, objectives
//   export-map --project F (--out F | --stdout)
//   export-siege --project F (--out F | --stdout)
//   palette [--search q]            droppable entities + NPCs
//   registry [--classname C]        entity definitions
//   help [command] | version
//
// Exit codes: 0 ok (warnings allowed) · 1 validation errors · 2 usage/IO errors.
// --json prints one envelope JSON object to stdout (except --stdout raw artifacts).
import { validateOp } from "./ops/validate";
import { inspectOp } from "./ops/inspect";
import { exportMapOp, exportSiegeOp } from "./ops/export";
import { paletteOp } from "./ops/palette";
import { registryOp } from "./ops/registry";
import { placeBrickOp, placeGlassOp, placeKitOp, placeEntityOp } from "./ops/place";
import { cutBrushOp, setFieldOp, moveBrushOp, deleteBrushOp, deleteEntityOp } from "./ops/modify";
import { siegeObjectiveAddOp } from "./ops/siege";
import { siegeBlockSetOp, skyGenerateOp, skyListOp, skySetOp, teamClassAddOp, teamClassRemoveOp, teamConfigSeedOp, teamConfigSetOp, worldspawnSetOp } from "./ops/world";
import { skyboxPlaceOp } from "./ops/skybox";
import { brushBoxOp } from "./ops/box";
import { brushQueryOp } from "./ops/brushes";
import { entityQueryOp } from "./ops/entities";
import { enclosureScanOp } from "./ops/enclosure";
import { lightScanOp } from "./ops/light";
import { readinessOp } from "./ops/readiness";
import { projectDiffOp } from "./ops/diff";
import { captureZoneOp } from "./ops/zone";
import { dressingFollowOp } from "./ops/follow";
import { alignBrushesOp, distributeBrushesOp } from "./ops/layout";
import { arrayPlaceOp } from "./ops/array";
import { facesQueryOp } from "./ops/faces";
import { supportScanOp } from "./ops/support";
import { paintFacesOp } from "./ops/paint";
import { overlapResolveOp } from "./ops/resolve";
import { packProjectOp } from "./ops/pack";
import { loadProjectFile } from "./project";
import { readFileSync } from "node:fs";
import { selectionSaveOp, selectionListOp, selectionDeleteOp, selectionSaveArgs } from "./ops/selections";
import { waypointAddOp, waypointDeleteOp, waypointLinkOp, waypointListOp, waypointValidateOp } from "./ops/waypoints";
import { overlayScoreOp } from "./ops/overlay";
import { bspScanOp } from "./ops/bsp";
import { bspImportOp, buildImportedProject, type ImportedProject } from "./ops/bsp-import";
import { verifyCompile as runCompileVerification, type CompileVerifyResult } from "./ops/compile-verify";
import { buildAssetIndex } from "./ops/uv-resolver";
import { playtestCopyOp, playtestScoreOp } from "./ops/playtest";
import { parseRecipe, runRecipeSteps, RecipeStepError, type RecipeStepResult } from "./ops/recipe";
import { architecturePlaceOp, generateMapOp, layoutScanOp } from "./ops/generation";
import {
  enumListOp, gameDataDiffOp, gameDataImportOp, gameDataListOp, gameDataReadOp,
  gameDataRemoveOp, gameDataRosterClassAddOp, gameDataRosterClassRemoveOp,
  gameDataRosterClassSetOp, gameDataRosterListOp, gameDataRosterSubclassAddOp,
  gameDataRosterSubclassMoveOp, gameDataRosterSubclassRemoveOp,
  gameDataRosterSubclassSetOp, gameDataSetOp, gameDataValidateOp, templateListOp,
} from "./ops/gameData";
import { presetNames } from "./ops/layout-options";
import { DETAIL_CHOICES } from "./ops/detail-options";
import { ARCHITECTURE_PARAMS } from "./ops/architecture";
import { stampPlaceOp, mirrorBrushesOp } from "./ops/stamp";
import { snapshotSaveOp, snapshotListOp, snapshotRestoreOp, snapshotDeleteOp } from "./ops/snapshots";
import { CodedError, type Envelope } from "./envelope";
import { commitChange, normalizeEditorArrays, parseNumber, parseSide, parseVec3, resolveRegion, resolveWriteTarget, validateNow } from "./ops/common";
import { serializeProject } from "../../src/lib/projectFile";
import type { LoadedProject } from "./project";
import appPkg from "../../package.json";

const VERSION = (appPkg as { version?: string }).version ?? "0.1.0";

type GlobalFlags = { json: boolean; help: boolean };

function parseArgs(argv: string[]): { cmd: string; rest: string[]; flags: GlobalFlags; opts: Record<string, string | true | string[]> } {
  const rest: string[] = [];
  const opts: Record<string, string | true | string[]> = Object.create(null);
  let json = false;
  let help = false;
  const setOpt = (key: string, value: string | true) => {
    const cur = opts[key];
    if (cur === undefined) opts[key] = value;
    else if (Array.isArray(cur)) cur.push(value as string);
    else opts[key] = [cur as string, value as string];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") { json = true; continue; }
    if (a === "--help" || a === "-h") { help = true; continue; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq >= 0) {
        setOpt(a.slice(2, eq), a.slice(eq + 1));
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) { setOpt(key, next); i++; }
        else setOpt(key, true);
      }
      continue;
    }
    rest.push(a);
  }
  const [cmd, ...tail] = rest;
  return { cmd: cmd ?? "", rest: tail, flags: { json, help }, opts };
}

function optString(opts: Record<string, unknown>, name: string): string | undefined {
  const v = opts[name];
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return typeof v[v.length - 1] === "string" ? (v[v.length - 1] as string) : undefined;
  return undefined;
}

function optList(opts: Record<string, unknown>, name: string): string[] {
  const v = opts[name];
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
  return [];
}

function optFlag(opts: Record<string, unknown>, name: string): boolean | undefined {
  const v = opts[name];
  if (v === undefined) return undefined;
  return v === true || v === "true";
}

function usageError(message: string): never {
  throw new CodedError("USAGE", message);
}

const detailFlags = {
  "detail-level": "level",
  "corridor-profile": "corridorProfile",
  "corridor-width": "corridorWidth",
  pillars: "pillars",
  "ceiling-ribs": "ceilingRibs",
  "utility-detail": "utilityDetail",
  "lighting-style": "lightingStyle",
} as const satisfies Record<string, keyof typeof DETAIL_CHOICES>;
const detailUsage = Object.entries(detailFlags).map(([flag, key]) => `  [--${flag} ${DETAIL_CHOICES[key].join("|")}]`).join("\n");
const planningNote = "Corridor width shapes the shell. Profiles, ribs, pilasters, wall utilities and lighting fixtures are built from the resolved choices below.";
const generateUsage = `generate-map [--layout file.json] [--preset ID] [--name NAME] [--seed N] [--size small|medium|large] [--floors N] [--rooms N] [--routes N] [--crates none|low|medium|high] [--barrels none|low|medium|high]
${detailUsage}
  [--verify-compile] [--q3map2 PATH] [--verify-workdir DIR] (--out FILE | --stdout | --dry-run)`;
const HELP: Record<string, string> = {
  "": `embee — headless CLI for EmBeeMap projects
usage: embee [--json] <command> [options]
  validate --project F              run the app validator
  inspect --project F               counts, bbox, spawns, objectives
  ${generateUsage}
  architecture-place --project F --part JSON (--out F | --in-place | --stdout)
  layout-scan --project F           static layout and wiring diagnostics
  export-map --project F (--out F | --stdout)
  export-siege --project F (--out F | --stdout)
  palette [--search q]              droppable entities + NPCs
  registry [--classname C]          entity definitions
  place-brick --project F --brick ID --at x,y,z [--texture T] [--yaw N] [--allow-overlaps] (--out F | --in-place | --stdout)
  place-glass --project F --glass ID --at x,y,z [--texture T] [--yaw N] [--allow-overlaps] (--out F | --in-place | --stdout)
  place-kit --project F --kit ID --at x,y,z [--side 1|2] (--out F | --in-place | --stdout)
  place-entity --project F --class C --at x,y,z [--set k=v ...] [--side 1|2] [--npc-behavior B] (--out F | --in-place | --stdout)
  cut-brush --project F --at x,y,z [--radius R] --plane xy|xz|yz --rect u0,v0,u1,v1 --mode in|out (--out F | --in-place | --stdout)
  set-field --project F (--id ID | --targetname T) --key K [--value V | --delete] (--out F | --in-place | --stdout)
  move-brush --project F --at x,y,z [--radius R] --by dx,dy,dz (--out F | --in-place | --stdout)
  delete-brush --project F --at x,y,z [--radius R] (--out F | --in-place | --stdout)
  delete-entity --project F (--id ID | --targetname T) (--out F | --in-place | --stdout)
  siege-objective-add --project F --team team1|team2 --index N [--goalname G] [--final -1|0|1] [--message-team1 M1] [--message-team2 M2] [--objdesc D] (--out F | --in-place | --stdout)
  sky-set --project F --sky skies/NAME (--out F | --in-place | --stdout)
  sky-generate --project F --description "plain-language sky" [--name NAME] (--out F | --in-place | --stdout)
  sky-list [--project F]
  siege-block-set --project F --team team1|team2 [--required-objectives N] [--timed N] [--use-team NAME] [--mbmode-override V] [--mbmodes-allowed V] [--briefing T] [--wonround T] [--lostround T] [--roundover-sound-wewon P] [--roundover-sound-welost P] [--roundover-target T] [--attackers 0|1] (--out F | --in-place | --stdout)
  teamconfig-set --project F --team team1|team2 [--name N] [--time-period N] [--eu-allowed 0|1] [--friendly-shader S] [--class NAME ...] (--out F | --in-place | --stdout)
  teamconfig-seed --project F --team team1|team2 (--out F | --in-place | --stdout)
  teamconfig-class-add --project F --team team1|team2 --class NAME [--subclass NAME ...] (--out F | --in-place | --stdout)
  teamconfig-class-remove --project F --team team1|team2 --class NAME (--out F | --in-place | --stdout)
  game-data-list --project F
  game-data-read --project F --path V [--raw]
  game-data-import --project F --path V --in FILE [--force] (--out F | --in-place | --stdout)
  game-data-set --project F --path V --field K [--value V | --delete] [--block B] [--entry E] [--occurrence N] [--quoted] (--out F | --in-place | --stdout)
  game-data-remove --project F --path V (--out F | --in-place | --stdout)
  game-data-validate --project F [--path V]
  game-data-diff --project F --path V [--against FILE]
  game-data-roster-list --project F --path V
  game-data-roster-class-add --project F --path V [--class NAME] (--out F | --in-place | --stdout)
  game-data-roster-class-remove --project F --path V --slot N (--out F | --in-place | --stdout)
  game-data-roster-class-set --project F --path V --slot N --class NAME (--out F | --in-place | --stdout)
  game-data-roster-subclass-add --project F --path V --slot N [--class NAME] (--out F | --in-place | --stdout)
  game-data-roster-subclass-remove --project F --path V --slot N --key K (--out F | --in-place | --stdout)
  game-data-roster-subclass-set --project F --path V --slot N --key K --class NAME (--out F | --in-place | --stdout)
  game-data-roster-subclass-move --project F --path V --from N --key K --to M (--out F | --in-place | --stdout)
  template-list
  enum-list
  pack-project --project F --out F.pk3 [--bsp F.bsp] [--long-name T] [--arena-type MB] [--fraglimit N] [--include-map-source]
  skybox-place --project F --min x,y,z --max x,y,z --lid N [--sky S] (--out F | --in-place | --stdout)
  brush-box --project F --min x,y,z --max x,y,z --texture T [--face AXIS=T ...] [--yaw N] [--entity C] [--set k=v ...] [--targetname N] [--allow-overlaps] (--out F | --in-place | --stdout)
  paint-faces --project F --to TEX [--from TEX] [--unpainted] [--at x,y,z [--radius R] | --index N] [--face N | --normal x,y,z] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--dry-run] (--out F | --in-place | --stdout)
  faces-query --project F [--from TEX] [--unpainted] [--at x,y,z [--radius R] | --index N] [--normal x,y,z] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--group-by brush] [--limit N]
  brush-query --project F [--at x,y,z [--radius R] | --index N] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--texture TEX] [--origin BRICK] [--unpainted] [--min-size dx,dy,dz] [--max-size dx,dy,dz] [--limit N]
  entity-query --project F [--classname C] [--targetname T] [--id ID] [--side 1|2] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--search Q] [--xref NAME] [--limit N]
  support-scan --project F [--drop N] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--limit N]
  enclosure-scan --project F [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--depth N] [--min-area N] [--limit N]
  light-scan --project F [--spacing N] [--eye N] [--dark N] [--min-area N] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--limit N]
  pack-readiness --project F [--limit N]
  project-diff --project NEW --against OLD [--limit N]
  capture-zone --project F --at x,y,z [--side 1|2] [--stem NAME] [--size N] [--height N] [--radius N] [--usetime N] [--spawnflags N] [--texture T] [--light N] [--allow-overlaps] [--dry-run] (--out F | --in-place | --stdout)
  dressing-follow --project F --brick ID [--anchor SUBSTR] [--region ... | --sel NAME] [--offset dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)
  align-brushes --project F --axis x|y --edge min|max|center [--to N] [--region ... | --sel NAME | --texture T | --origin BRICK | --at x,y,z] [--dry-run] (--out F | --in-place | --stdout)
  distribute-brushes --project F --axis x|y --mode center|edge [--region ... | --sel NAME | --texture T | --origin BRICK] [--dry-run] (--out F | --in-place | --stdout)
  array-place --project F --brick ID --at x,y,z --along dx,dy,dz --count N [--rows R --row-step dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)
  stamp-place --project F --stamp NAME --at x,y,z [--yaw N] [--allow-overlaps] [--dry-run] (--out F | --in-place | --stdout)
  mirror-brushes --project F --axis x|y [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--dry-run] (--out F | --in-place | --stdout)
  worldspawn-set --project F --key K [--value V | --delete] (--out F | --in-place | --stdout)
  overlap-resolve --project F [--max-rounds N] [--strict] (--out F | --in-place | --stdout)
  run --project F --recipe R.json [--dry-run] (--out F | --in-place | --stdout)
  run (--source-bsp F.bsp | --source-map F.map) --recipe R.json [--assets DIR ...] [--pk3 F.pk3 ...] [--q3map2 PATH] [--verify-compile] [--verify-workdir DIR] [--dry-run] --out F
  selection-save --project F --name NAME --region x0,y0,z0,x1,y1,z1 [--note T] (--out F | --in-place)
  selection-list --project F
  selection-delete --project F --name NAME (--out F | --in-place)
  waypoint-add --project F --at x,y,z [--flags N] [--weight N] (--out F | --in-place | --stdout)
  waypoint-list --project F
  waypoint-link --project F --a ID --b ID [--force-jump] (--out F | --in-place | --stdout)
  waypoint-delete --project F --id ID (--out F | --in-place | --stdout)
  waypoint-validate --project F
  overlay-score --project F --bookmark NAME --screenshot F.png [--reference NAME] [--size N]
  playtest-copy --project F [--name NAME] [--region x0,y0,z0,x1,y1,z1 | --sel NAME]
  playtest-score --project F --run RUN [--reference NAME] [--size N]
  bsp-scan --bsp F.bsp
  bsp-import (--bsp F.bsp | --map F.map) [--assets DIR ...] [--pk3 F.pk3 ...] [--q3map2 PATH] [--verify-compile] [--verify-workdir DIR] (--out F | --in-place | --stdout)
  snapshot-save --project F --name NAME
  snapshot-list --project F
  snapshot-restore --project F --name NAME (--out F | --in-place)
  snapshot-delete --project F --name NAME
  completion --shell bash|powershell|zsh
  help [command] | version
exit codes: 0 ok (warnings allowed) · 1 validation errors/refusals · 2 usage/IO errors`,
  validate: "usage: embee [--json] validate --project <file.embeemap.json>",
  inspect: "usage: embee [--json] inspect --project <file.embeemap.json>",
  "generate-map": `usage: embee [--json] ${generateUsage}
Presets: ${presetNames.join(", ")}.
Layout version 2 is the default. Version 1 preserves legacy geometry and rejects detailing.
CLI options override individual layout fields, including detailing. --routes sets layout.mainRoutes.
Detail flags list the default first. Blockout requires a plain shell and neutral lighting.
${planningNote}
Auto width resolves per run; narrow, medium and wide reserve 128u, 224u and 384u clear respectively.
Compiler options require --verify-compile.
Example: embee generate-map --layout mcp/examples/imperial-reactor.json --dry-run --json`,
  "architecture-place": `usage: embee [--json] architecture-place --project <file> --part <inline JSON object> (--out F | --in-place | --stdout)
Example part: '{"kind":"stairs","at":[1024,0,0],"steps":8}'
Geometry (at = bottom center, optional yaw and texture):
${Object.entries(ARCHITECTURE_PARAMS).map(([k, p]) => `  ${k}: ${p.join(", ")}`).join("\n")}
Gameplay requires id, at, width, height; door needs mode (automatic-double, automatic, button).
Elevator, shaft, water and death also require length. Shaft anchor is the top.`,
  "layout-scan": "usage: embee [--json] layout-scan --project <file>",
  "export-map": "usage: embee export-map --project <file> (--out <file.map> | --stdout)",
  "export-siege": "usage: embee export-siege --project <file> (--out <file.siege> | --stdout)",
  palette: "usage: embee [--json] palette [--search <query>]",
  registry: "usage: embee [--json] registry [--classname <classname>]",
  "place-brick": "usage: embee [--json] place-brick --project <file> --brick <id> --at x,y,z [--texture T] [--yaw N] [--allow-overlaps] (--out F | --in-place | --stdout)",
  "place-glass": "usage: embee [--json] place-glass --project <file> --glass <id> --at x,y,z [--texture T] [--yaw N] [--allow-overlaps] (--out F | --in-place | --stdout)",
  "place-kit": "usage: embee [--json] place-kit --project <file> --kit <id> --at x,y,z [--side 1|2] (--out F | --in-place | --stdout)",
  "place-entity": "usage: embee [--json] place-entity --project <file> --class <classname> --at x,y,z [--set k=v ...] [--side 1|2] [--npc-behavior guard|patrol|wander] (--out F | --in-place | --stdout)",
  "cut-brush": "usage: embee [--json] cut-brush --project <file> --at x,y,z [--radius R] --plane xy|xz|yz --rect u0,v0,u1,v1 --mode in|out (--out F | --in-place | --stdout)",
  "set-field": "usage: embee [--json] set-field --project <file> (--id ID | --targetname T) --key K [--value V | --delete] (--out F | --in-place | --stdout)",
  "move-brush": "usage: embee [--json] move-brush --project <file> --at x,y,z [--radius R] --by dx,dy,dz (--out F | --in-place | --stdout)",
  "delete-brush": "usage: embee [--json] delete-brush --project <file> --at x,y,z [--radius R] (--out F | --in-place | --stdout)",
  "delete-entity": "usage: embee [--json] delete-entity --project <file> (--id ID | --targetname T) (--out F | --in-place | --stdout)",
  "siege-objective-add": "usage: embee [--json] siege-objective-add --project <file> --team team1|team2 --index 1..32 [--goalname G] [--final -1|0|1] [--message-team1 M1] [--message-team2 M2] [--objdesc D] (--out F | --in-place | --stdout)",
  "sky-set": "usage: embee [--json] sky-set --project <file> --sky skies/NAME (--out F | --in-place | --stdout)",
  "sky-generate": 'usage: embee [--json] sky-generate --project <file> --description "plain-language sky" [--name NAME] (--out F | --in-place | --stdout)',
  "sky-list": "usage: embee [--json] sky-list [--project <file>]",
  "siege-block-set": "usage: embee [--json] siege-block-set --project <file> --team team1|team2 [--required-objectives N] [--timed N] [--use-team NAME] [--mbmode-override V] [--mbmodes-allowed V] [--briefing T] [--wonround T] [--lostround T] [--roundover-sound-wewon P] [--roundover-sound-welost P] [--roundover-target T] [--attackers 0|1] (--out F | --in-place | --stdout)",
  "teamconfig-set": "usage: embee [--json] teamconfig-set --project <file> --team team1|team2 [--name N] [--time-period N] [--eu-allowed 0|1] [--friendly-shader S] [--class NAME ...] (--out F | --in-place | --stdout)",
  "teamconfig-seed": "usage: embee [--json] teamconfig-seed --project <file> --team team1|team2 (--out F | --in-place | --stdout)",
  "teamconfig-class-add": "usage: embee [--json] teamconfig-class-add --project <file> --team team1|team2 --class NAME [--subclass NAME ...] (--out F | --in-place | --stdout)",
  "teamconfig-class-remove": "usage: embee [--json] teamconfig-class-remove --project <file> --team team1|team2 --class NAME (--out F | --in-place | --stdout)",
  "game-data-list": "usage: embee [--json] game-data-list --project <file>",
  "game-data-read": "usage: embee [--json] game-data-read --project <file> --path <virtual-path> [--raw]",
  "game-data-import": "usage: embee [--json] game-data-import --project <file> --path <virtual-path> --in <file> [--force] (--out F | --in-place | --stdout)",
  "game-data-set": "usage: embee [--json] game-data-set --project <file> --path <virtual-path> --field <key> [--value <v> | --delete] [--block <block>] [--entry <name|N>] [--occurrence N] [--quoted] (--out F | --in-place | --stdout)",
  "game-data-remove": "usage: embee [--json] game-data-remove --project <file> --path <virtual-path> (--out F | --in-place | --stdout)",
  "game-data-validate": "usage: embee [--json] game-data-validate --project <file> [--path <virtual-path>]",
  "game-data-diff": "usage: embee [--json] game-data-diff --project <file> --path <virtual-path> [--against <file>]",
  "game-data-roster-list": "usage: embee [--json] game-data-roster-list --project <file> --path <virtual-path>",
  "game-data-roster-class-add": "usage: embee [--json] game-data-roster-class-add --project <file> --path <virtual-path> [--class NAME] (--out F | --in-place | --stdout)",
  "game-data-roster-class-remove": "usage: embee [--json] game-data-roster-class-remove --project <file> --path <virtual-path> --slot N (--out F | --in-place | --stdout)",
  "game-data-roster-class-set": "usage: embee [--json] game-data-roster-class-set --project <file> --path <virtual-path> --slot N --class NAME (--out F | --in-place | --stdout)",
  "game-data-roster-subclass-add": "usage: embee [--json] game-data-roster-subclass-add --project <file> --path <virtual-path> --slot N [--class NAME] (--out F | --in-place | --stdout)",
  "game-data-roster-subclass-remove": "usage: embee [--json] game-data-roster-subclass-remove --project <file> --path <virtual-path> --slot N --key K (--out F | --in-place | --stdout)",
  "game-data-roster-subclass-set": "usage: embee [--json] game-data-roster-subclass-set --project <file> --path <virtual-path> --slot N --key K --class NAME (--out F | --in-place | --stdout)",
  "game-data-roster-subclass-move": "usage: embee [--json] game-data-roster-subclass-move --project <file> --path <virtual-path> --from N --key K --to M (--out F | --in-place | --stdout)",
  "template-list": "usage: embee [--json] template-list",
  "enum-list": "usage: embee [--json] enum-list",
  "pack-project": "usage: embee [--json] pack-project --project <file> --out <file.pk3> [--bsp <file.bsp>] [--long-name T] [--arena-type MB] [--fraglimit N] [--include-map-source]",
  "skybox-place": "usage: embee [--json] skybox-place --project <file> --min x,y,z --max x,y,z --lid N [--sky S] (--out F | --in-place | --stdout)",
  "brush-box": "usage: embee [--json] brush-box --project <file> --min x,y,z --max x,y,z --texture T [--face AXIS=T ...] [--yaw N] [--entity C] [--set k=v ...] [--targetname N] [--allow-overlaps] (--out F | --in-place | --stdout)",
  "paint-faces": "usage: embee [--json] paint-faces --project <file> --to <shader> [--from <shader>] [--unpainted] [--at x,y,z [--radius R] | --index N] [--face N | --normal x,y,z] [--region x0,y0,z0,x1,y1,z1] [--dry-run] (--out F | --in-place | --stdout)",
  "faces-query": "usage: embee [--json] faces-query --project <file> [--from <shader>] [--unpainted] [--at x,y,z [--radius R] | --index N] [--normal x,y,z] [--region x0,y0,z0,x1,y1,z1] [--group-by brush] [--limit N]",
  "brush-query": "usage: embee [--json] brush-query --project <file> [--at x,y,z [--radius R] | --index N] [--region x0,y0,z0,x1,y1,z1] [--texture <shader>] [--origin <brick>] [--unpainted] [--min-size dx,dy,dz] [--max-size dx,dy,dz] [--limit N]",
  "entity-query": "usage: embee [--json] entity-query --project <file> [--classname <substr>] [--targetname T] [--id ID] [--side 1|2] [--region x0,y0,z0,x1,y1,z1] [--search Q] [--xref NAME] [--limit N]",
  "support-scan": "usage: embee [--json] support-scan --project <file> [--drop N] [--region x0,y0,z0,x1,y1,z1] [--limit N]",
  "enclosure-scan": "usage: embee [--json] enclosure-scan --project <file> [--region x0,y0,z0,x1,y1,z1] [--depth N] [--min-area N] [--limit N]",
  "light-scan": "usage: embee [--json] light-scan --project <file> [--spacing N] [--eye N] [--dark N] [--min-area N] [--region x0,y0,z0,x1,y1,z1] [--limit N]",
  "pack-readiness": "usage: embee [--json] pack-readiness --project <file> [--limit N]",
  "project-diff": "usage: embee [--json] project-diff --project <new file> --against <old file> [--limit N]",
  "capture-zone": "usage: embee [--json] capture-zone --project <file> --at x,y,z [--side 1|2] [--stem NAME] [--size N] [--height N] [--radius N] [--usetime N] [--spawnflags N] [--texture T] [--light N] [--allow-overlaps] [--dry-run] (--out F | --in-place | --stdout)",
  "dressing-follow": "usage: embee [--json] dressing-follow --project <file> --brick <id> [--anchor <substr>] [--region x0,y0,z0,x1,y1,z1] [--offset dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)",
  "align-brushes": "usage: embee [--json] align-brushes --project <file> --axis x|y --edge min|max|center [--to N] [--region ... | --texture T | --origin BRICK | --at x,y,z] [--dry-run] (--out F | --in-place | --stdout)",
  "distribute-brushes": "usage: embee [--json] distribute-brushes --project <file> --axis x|y --mode center|edge [--region ... | --texture T | --origin BRICK] [--dry-run] (--out F | --in-place | --stdout)",
  "array-place": "usage: embee [--json] array-place --project <file> --brick <id> --at x,y,z --along dx,dy,dz --count N [--rows R --row-step dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)",
  "stamp-place": "usage: embee [--json] stamp-place --project <file> --stamp <name> --at x,y,z [--yaw N] [--allow-overlaps] [--dry-run] (--out F | --in-place | --stdout)",
  "mirror-brushes": "usage: embee [--json] mirror-brushes --project <file> --axis x|y [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--dry-run] (--out F | --in-place | --stdout)",
  "worldspawn-set": "usage: embee [--json] worldspawn-set --project <file> --key K [--value V | --delete] (--out F | --in-place | --stdout)",
  "overlap-resolve": "usage: embee [--json] overlap-resolve --project <file> [--max-rounds N] [--strict] (--out F | --in-place | --stdout)",
  "run": "usage: embee [--json] run (--project <file> | --source-bsp <file.bsp> | --source-map <file.map>) --recipe <file.json> [--assets <dir> ...] [--pk3 <file.pk3> ...] [--q3map2 <path>] [--verify-compile] [--verify-workdir <dir>] [--dry-run] (--out <file> | --in-place | --stdout; source mode requires --out)",
  "selection-save": "usage: embee [--json] selection-save --project <file> --name NAME --region x0,y0,z0,x1,y1,z1 [--note T] (--out F | --in-place)",
  "selection-list": "usage: embee [--json] selection-list --project <file>",
  "selection-delete": "usage: embee [--json] selection-delete --project <file> --name NAME (--out F | --in-place)",
  "waypoint-add": "usage: embee [--json] waypoint-add --project <file> --at x,y,z [--flags N] [--weight N] (--out F | --in-place | --stdout)",
  "waypoint-list": "usage: embee [--json] waypoint-list --project <file>",
  "waypoint-link": "usage: embee [--json] waypoint-link --project <file> --a ID --b ID [--force-jump] (--out F | --in-place | --stdout)",
  "waypoint-delete": "usage: embee [--json] waypoint-delete --project <file> --id ID (--out F | --in-place | --stdout)",
  "waypoint-validate": "usage: embee [--json] waypoint-validate --project <file>",
  "overlay-score": "usage: embee [--json] overlay-score --project <file> --bookmark NAME --screenshot <file.png> [--reference NAME] [--size N]",
  "playtest-copy": "usage: embee [--json] playtest-copy --project <file> [--name NAME] [--region x0,y0,z0,x1,y1,z1 | --sel NAME]",
  "playtest-score": "usage: embee [--json] playtest-score --project <file> --run RUN [--reference NAME] [--size N]",
  "bsp-scan": "usage: embee [--json] bsp-scan --bsp <file.bsp>",
  "bsp-import": "usage: embee [--json] bsp-import (--bsp <file.bsp> | --map <file.map>) [--assets <dir> ...] [--pk3 <file.pk3> ...] [--q3map2 <path>] [--verify-compile] [--verify-workdir <dir>] (--out <file> | --in-place | --stdout)",
  "snapshot-save": "usage: embee [--json] snapshot-save --project <file> --name NAME",
  "snapshot-list": "usage: embee [--json] snapshot-list --project <file>",
  "snapshot-restore": "usage: embee [--json] snapshot-restore --project <file> --name NAME (--out F | --in-place)",
  "snapshot-delete": "usage: embee [--json] snapshot-delete --project <file> --name NAME",
  "completion": "usage: embee completion --shell bash|powershell|zsh",
};

function humanIssues(env: Envelope<unknown>): string[] {
  const lines: string[] = [];
  for (const e of env.validation.errors) lines.push(`${e.code} [error] ${e.message}`);
  for (const w of env.validation.warnings) lines.push(`${w.code} [${w.severity}] ${w.message}`);
  return lines;
}

function printMutating(env: Envelope<Record<string, unknown>>, raw: boolean): void {
  for (const l of humanIssues(env)) (raw ? console.error : console.log)(l);
  if (!env.ok) {
    if (env.error) console.log(env.error);
    return;
  }
  const d = (env.data ?? {}) as Record<string, unknown>;
  if (raw && typeof d["text"] === "string") {
    const t = d["text"];
    process.stdout.write(t.endsWith("\n") ? t : t + "\n");
    return;
  }
  if (typeof d["path"] === "string") console.log(`wrote ${d["path"]}`);
  else if (typeof d["text"] === "string") console.log(d["text"]);
  else console.log("ok");
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
}

function noteText(v: unknown): string {
  if (typeof v === "string") return v;
  const r = asRecord(v);
  if (r) {
    const msg = typeof r["message"] === "string" ? r["message"] : null;
    const code = typeof r["code"] === "string" ? r["code"] : null;
    if (msg && code) return `${code}: ${msg}`;
    if (msg) return msg;
  }
  return JSON.stringify(v);
}

function printGameDataHuman(cmd: string, env: Envelope<unknown>, rawMode = false): void {
  if (!env.ok && env.data === null) {
    console.log(env.error ?? "failed");
    for (const l of humanIssues(env)) console.log(l);
    return;
  }
  const d = asRecord(env.data) ?? {};
  if (cmd === "template-list") {
    const templates = Array.isArray(d.templates) ? d.templates.map(asRecord).filter(Boolean) as Record<string, unknown>[] : [];
    console.log(`${templates.length} template(s)`);
    for (const t of templates) {
      const exts = Array.isArray(t.extensions) ? t.extensions.join(",") : "";
      console.log(`  ${t.format} ${exts} (${t.entryType}) fields=${t.fieldCount}${t.rawOnly ? " rawOnly" : ""}`);
    }
    return;
  }
  if (cmd === "enum-list") {
    const enums = Array.isArray(d.enums) ? d.enums.map(asRecord).filter(Boolean) as Record<string, unknown>[] : [];
    console.log(`${enums.length} enum(s)`);
    for (const e of enums) console.log(`  ${e.id} (${e.valueCount} values)`);
    return;
  }
  if (cmd === "game-data-list") {
    const files = Array.isArray(d.files) ? d.files.map(asRecord).filter(Boolean) as Record<string, unknown>[] : [];
    console.log(`${files.length} game file(s)`);
    for (const f of files) {
      const codes = Array.isArray(f.diagnosticCodes) ? f.diagnosticCodes.join(",") : "";
      console.log(`  ${f.path} [${f.format}] ${f.bytes} bytes ${f.encoding}${f.bom ? " +BOM" : ""} origin=${f.origin} entries=${f.entries} errors=${f.errors} warnings=${f.warnings}${codes ? ` codes=${codes}` : ""}`);
    }
    return;
  }
  if (cmd === "game-data-read") {
    const text = typeof d.text === "string" ? d.text : "";
    if (rawMode) {
      process.stdout.write(text);
      return;
    }
    console.log(`${d.path} [${d.format}] ${d.bytes} bytes ${d.encoding}${d.bom ? " +BOM" : ""}`);
    const diagnostics = Array.isArray(d.diagnostics) ? d.diagnostics.map(asRecord).filter(Boolean) as Record<string, unknown>[] : [];
    for (const diag of diagnostics) console.log(`  ${diag.severity} ${diag.code}${diag.key ? ` (${diag.key})` : ""}: ${diag.message}`);
    if (text) {
      console.log("---");
      process.stdout.write(text.endsWith("\n") ? text : text + "\n");
    }
    return;
  }
  if (cmd === "game-data-validate") {
    console.log(`game-data-validate: ${env.ok ? "ok" : "errors"} — ${d.fileCount} file(s), ${d.errors} error(s), ${d.warnings} warning(s)`);
    const diagnostics = Array.isArray(d.diagnostics) ? d.diagnostics.map(asRecord).filter(Boolean) as Record<string, unknown>[] : [];
    for (const diag of diagnostics) {
      console.log(`  ${String(diag.severity).toUpperCase()} ${diag.code} [${diag.file}]${diag.key ? ` (${diag.key})` : ""}: ${diag.message}`);
    }
    return;
  }
  if (cmd === "game-data-diff") {
    console.log(`${d.path} vs ${d.baseline} — ${d.identical ? "identical" : `+${d.added} -${d.removed}`}`);
    const unified = Array.isArray(d.unified) ? d.unified : [];
    for (const line of unified) console.log(String(line));
    return;
  }
  if (cmd === "game-data-roster-list") {
    console.log(`${d.path} [${d.format}]`);
    const classes = Array.isArray(d.classes) ? d.classes.map(asRecord).filter(Boolean) as Record<string, unknown>[] : [];
    if (classes.length === 0) console.log("  (no classes)");
    for (const cls of classes) {
      const subs = Array.isArray(cls.subclasses) ? cls.subclasses.map(asRecord).filter(Boolean) as Record<string, unknown>[] : [];
      console.log(`  ${cls.key} ${cls.className}${subs.length ? ` :: ${subs.map(s => `${s.key}=${s.className}`).join(", ")}` : ""}`);
    }
    return;
  }
  console.log(JSON.stringify(env.data));
}

function countFrom(records: (Record<string, unknown> | null)[], keys: string[]): number | null {
  for (const r of records) {
    if (!r) continue;
    for (const k of keys) {
      const v = r[k];
      if (typeof v === "number") return v;
      if (Array.isArray(v)) return v.length;
    }
  }
  return null;
}

/** Source path for a bsp-import summary (string or {bsp|map|path|...} record). */
function sourceLabel(d: Record<string, unknown>): string | null {
  const from = (v: unknown): string | null => {
    if (typeof v === "string") return v;
    const r = asRecord(v);
    if (!r) return null;
    for (const k of ["bsp", "map", "path", "file", "input", "converted"]) {
      if (typeof r[k] === "string") return r[k] as string;
    }
    return null;
  };
  return from(d["source"]) ?? from(d["converted"]);
}

/** Folded verify-compile failure check over an import summary's compile report. */
function compileFailed(summary: Record<string, unknown>): boolean {
  const c = asRecord(summary["compile"]);
  if (!c) return false;
  if (c["ok"] === false) return true;
  const cmp = asRecord(c["compare"]);
  if (cmp && cmp["ok"] === false) return true;
  const stages = Array.isArray(c["stages"]) ? c["stages"] : [];
  return stages.some((s) => {
    const r = asRecord(s);
    const ex = r?.["exit"] ?? r?.["exitCode"];
    return typeof ex === "number" && ex !== 0;
  });
}

/** One-line verify-compile status for human output ("ok (bsp exit 0, ...)"). */
function compileStatus(d: Record<string, unknown>): string | null {
  const c = asRecord(d["compile"]);
  if (!c) return null;
  const stages = Array.isArray(c["stages"]) ? c["stages"] : [];
  const stageTxt = stages.map((s) => {
    const r = asRecord(s);
    const name = typeof r?.["stage"] === "string" ? r["stage"] : typeof r?.["name"] === "string" ? r["name"] : "?";
    const ex = r?.["exit"] ?? r?.["exitCode"];
    return `${name} exit ${typeof ex === "number" ? ex : "?"}`;
  }).join(", ");
  let ok: boolean | null = typeof c["ok"] === "boolean" ? c["ok"] : null;
  if (ok === null) {
    const cmp = asRecord(c["compare"]);
    if (typeof cmp?.["ok"] === "boolean") ok = cmp["ok"];
  }
  if (ok === null && stages.length) ok = !compileFailed(d);
  const bspPath = typeof c["bspPath"] === "string" ? c["bspPath"] : null;
  return `${ok === null ? "ran" : ok ? "ok" : "FAILED"}${stageTxt ? ` (${stageTxt})` : ""}${bspPath ? ` → ${bspPath}` : ""}`;
}

/** Per-stage notes of a bsp-import summary as display lines (parse/uv/origin/canonical). */
function importNoteLines(d: Record<string, unknown> | null): string[] {
  if (!d) return [];
  const lines: string[] = [];
  const stage = (label: string, v: unknown) => {
    if (!Array.isArray(v) || v.length === 0) return;
    for (const n of v.slice(0, 10)) lines.push(`  ${label}: ${noteText(n)}`);
    if (v.length > 10) lines.push(`  ${label}: ... and ${v.length - 10} more`);
  };
  stage("parse", d["parseWarnings"]);
  const uvRec = asRecord(d["uvRestore"]);
  if (typeof d["uvRestore"] === "string" && d["uvRestore"]) {
    lines.push(`  uv: ${d["uvRestore"]}`);
  } else if (uvRec) {
    if (typeof uvRec["skipped"] === "string") {
      lines.push(`  uv: skipped (${uvRec["skipped"]})`);
    } else {
      const parts: string[] = [];
      for (const k of ["restored", "failed", "refitted", "hidden", "skippedTool", "degenerateSurfaces", "orphanSurfaces"]) {
        if (typeof uvRec[k] === "number") parts.push(`${k}=${uvRec[k]}`);
      }
      if (parts.length) lines.push(`  uv: ${parts.join(" ")}`);
    }
    stage("uv", uvRec["notes"]);
  }
  stage("origin", d["originNotes"]);
  stage("canonical", d["canonicalNotes"]);
  return lines;
}

function parseRectArg(raw: string | undefined): [number, number, number, number] {
  if (typeof raw !== "string") throw new CodedError("USAGE", 'missing --rect "u0,v0,u1,v1"');
  const parts = raw.split(",").map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new CodedError("USAGE", `rect must be four finite numbers "u0,v0,u1,v1", got "${raw}"`);
  }
  return [parts[0], parts[1], parts[2], parts[3]];
}

function parseTeam(raw: string | undefined): "team1" | "team2" {
  if (raw !== "team1" && raw !== "team2") throw new CodedError("USAGE", "--team must be team1 or team2");
  return raw;
}

function parseIntFlag(opts: Record<string, unknown>, name: string): number {
  const raw = optString(opts, name);
  if (raw === undefined) throw new CodedError("USAGE", `missing --${name} N`);
  const n = parseNumber(raw, `--${name}`);
  if (!Number.isInteger(n)) throw new CodedError("USAGE", `--${name} must be an integer`);
  return n;
}

function checkOpts(opts: Record<string, unknown>, cmd: string, allowed: string[]): void {
  // --format is a global output switch honored by the list/scan commands.
  const allow = new Set([...allowed, "format"]);
  for (const k of Object.keys(opts)) {
    if (!allow.has(k)) throw new CodedError("USAGE", `--${k} does not apply to ${cmd} (see: embee help ${cmd})`);
  }
}

function jsonObject(text: string, label: string): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { return usageError(`${label} is not valid JSON`); }
  return asRecord(value) ?? usageError(`${label} must be a JSON object`);
}

function generationLayout(opts: Record<string, unknown>): Record<string, unknown> {
  const path = optString(opts, "layout");
  let config: Record<string, unknown> = {};
  if (path) {
    let text: string;
    try { text = readFileSync(path, "utf8"); }
    catch { throw new CodedError("IO", `cannot read layout: ${path}`); }
    config = jsonObject(text, `layout ${path}`);
  }
  for (const key of ["name", "preset", "size"]) {
    if (opts[key] !== undefined) config[key] = opts[key];
  }
  for (const key of ["seed", "floors"]) {
    if (opts[key] !== undefined) config[key] = parseNumber(optString(opts, key), `--${key}`);
  }
  for (const key of ["rooms", "routes", "crates", "barrels"]) {
    const raw = optString(opts, key);
    if (raw === undefined) continue;
    const group = key === "rooms" || key === "routes" ? "layout" : "dressing";
    if (config[group] === undefined) config[group] = {};
    const section = asRecord(config[group]) ?? usageError(`${group} must be an object`);
    section[key === "routes" ? "mainRoutes" : key] = group === "layout" ? parseNumber(raw, `--${key}`) : raw;
  }
  for (const [flag, key] of Object.entries(detailFlags)) {
    if (opts[flag] === undefined) continue;
    if (config.detailing === undefined) config.detailing = {};
    const detailing = asRecord(config.detailing) ?? usageError("detailing must be an object");
    detailing[key] = opts[flag];
  }
  return config;
}

function generationCommand(cmd: string, opts: Record<string, unknown>): Envelope<Record<string, unknown>> {
  const allowed = cmd === "generate-map"
    ? ["layout", "preset", "name", "seed", "size", "floors", "rooms", "routes", "crates", "barrels", ...Object.keys(detailFlags), "verify-compile", "q3map2", "verify-workdir", "out", "stdout", "dry-run"]
    : cmd === "architecture-place" ? ["project", "part", "out", "in-place", "stdout"] : ["project"];
  checkOpts(opts, cmd, allowed);
  for (const [key, value] of Object.entries(opts)) {
    if (["stdout", "dry-run", "in-place", "verify-compile"].includes(key)) {
      if (value !== true && value !== "true") return usageError(`--${key} takes no value`);
    } else if (typeof value !== "string" || !value.trim()) return usageError(`--${key} needs one value`);
  }
  const out = optString(opts, "out");
  const stdout = optFlag(opts, "stdout");
  if (cmd === "generate-map") {
    const dryRun = optFlag(opts, "dry-run");
    if ([out, stdout, dryRun].filter(Boolean).length !== 1) return usageError("generate-map requires exactly one of --out, --stdout or --dry-run");
    const verifyCompile = optFlag(opts, "verify-compile");
    if (dryRun && verifyCompile) return usageError("--verify-compile cannot be combined with --dry-run");
    const q3map2 = optString(opts, "q3map2");
    const verifyWorkdir = optString(opts, "verify-workdir");
    if (!verifyCompile && (q3map2 || verifyWorkdir)) return usageError("--q3map2 and --verify-workdir require --verify-compile");
    return generateMapOp({ layout: generationLayout(opts), out, stdout, dryRun, verifyCompile, q3map2, verifyWorkdir });
  }
  const project = optString(opts, "project") ?? usageError("missing --project <file>");
  if (cmd === "layout-scan") return layoutScanOp(loadProjectFile(project));
  const part = jsonObject(optString(opts, "part") ?? usageError("missing --part JSON"), "--part");
  const target = resolveWriteTarget({ out, stdout, inPlace: optFlag(opts, "in-place") }, cmd);
  return architecturePlaceOp(loadProjectFile(project), part, target);
}

/** Closest known command by edit distance (typo recovery for 44+ commands). */
export function suggestCommand(cmd: string, candidates: string[]): string | null {
  const dist = (a: string, b: string): number => {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return d[m][n];
  };
  let best: string | null = null;
  let bestD = Infinity;
  for (const c of candidates) {
    const v = dist(cmd, c);
    if (v < bestD) { bestD = v; best = c; }
  }
  if (best === null) return null;
  // Tolerance scales with length: short names need near-exact matches.
  return bestD <= Math.max(2, Math.floor(best.length / 2)) ? best : null;
}

/** Shell completion scripts generated from the live command list. */
export function completionScript(shell: string, commands: string[]): string {
  const list = commands.filter((c) => c && c !== "help").sort();
  const flags = "--project --out --in-place --stdout --dry-run --format --sel --region --at --limit --help --json --bsp --map --assets --pk3 --q3map2 --verify-compile --verify-workdir --source-bsp --source-map --layout --preset --name --seed --size --floors --rooms --routes --crates --barrels --part --path --in --field --value --delete --block --entry --occurrence --quoted --force --against --raw --slot --from --to --key --class --" + Object.keys(detailFlags).join(" --");
  if (shell === "bash") {
    return `# embee bash completion: source this file or drop it in /etc/bash_completion.d/\n_embee() {\n  local cur cmds="${list.join(" ")}"\n  COMPREPLY=()\n  cur="\${COMP_WORDS[COMP_CWORD]}"\n  if [ "$COMP_CWORD" -eq 1 ]; then\n    COMPREPLY=( $(compgen -W "$cmds" -- "$cur") )\n  else\n    COMPREPLY=( $(compgen -W "${flags}" -- "$cur") )\n  fi\n  return 0\n}\ncomplete -F _embee embee\n`;
  }
  if (shell === "powershell") {
    return `# embee PowerShell completion: dot-source this file from $PROFILE\nRegister-ArgumentCompleter -Native -CommandName embee -ScriptBlock {\n  param($wordToComplete, $commandAst, $cursorPosition)\n  $commands = @(${list.map((c) => `'${c}'`).join(", ")})\n  $flags = @('${flags.split(" ").join("','")}')\n  $list = if ($commandAst.ToString() -match '^\\s*embee\\s+\\S+\\s') { $flags } else { $commands }\n  $list | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {\n    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)\n  }\n}\n`;
  }
  if (shell === "zsh") {
    return `#compdef embee\n# embee zsh completion: drop in a $fpath dir and run compinit\n_embee() {\n  local -a commands flags\n  commands=(${list.map((c) => `'${c}:embee command'`).join("\n  ")})\n  flags=(${flags})\n  if (( CURRENT == 2 )); then\n    _describe 'command' commands\n  else\n    _values 'flags' $flags\n  fi\n}\n_embee\n`;
  }
  throw new CodedError("USAGE", `--shell must be bash, powershell, or zsh (got "${shell}")`);
}

function finishMutating(env: Envelope<Record<string, unknown>>, json: boolean, raw: boolean): void {
  if (json) console.log(JSON.stringify(env));
  else printMutating(env, raw);
}

/** Aligned-column tables for --format table (list/scan commands). Falls back to
 * human text when the shape is unexpected. Long cells truncate at 64 chars. */
function printTable(cmd: string, env: Envelope<unknown>): boolean {
  const d = env.data as Record<string, unknown> | null;
  if (!d) return false;
  const cell = (v: unknown): string => {
    const s = Array.isArray(v) ? `[${v.join(",")}]` : String(v ?? "");
    return s.length > 64 ? s.slice(0, 61) + "..." : s;
  };
  const table = (headers: string[], rows: unknown[][]) => {
    const cells = rows.map((r) => r.map(cell));
    const widths = headers.map((h, i) => Math.max(h.length, ...cells.map((r) => r[i].length)));
    const line = (cs: string[]) => cs.map((c, i) => c.padEnd(widths[i])).join("  ");
    console.log(line(headers));
    console.log(widths.map((w) => "-".repeat(Math.max(w, 1))).join("  "));
    for (const r of cells) console.log(line(r));
  };
  try {
    if (cmd === "faces-query") {
      const dd = d as unknown as {
        groups: { brush: number; faces: number; factoryFaces: number; paintedFaces: number; textures: string[] }[] | null;
        matches: { brush: number; face: number; texture: string; area: number | null }[];
      };
      if (dd.groups !== null) {
        table(["brush", "faces", "factory", "painted", "textures"],
          dd.groups.map((g) => [g.brush, g.faces, g.factoryFaces, g.paintedFaces, g.textures.join(",")]));
      } else {
        table(["brush", "face", "texture", "area"],
          dd.matches.map((m) => [m.brush, m.face, m.texture, m.area === null ? "-" : `~${m.area}`]));
      }
      return true;
    }
    if (cmd === "brush-query") {
      const dd = d as unknown as {
        matches: { brush: number; dims: number[]; volume: number; faces: number; factoryFaces: number; at: number[] }[];
      };
      table(["brush", "dims", "vol", "faces", "factory", "at"],
        dd.matches.map((m) => [m.brush, `[${m.dims.join(",")}]`, m.volume, m.faces, m.factoryFaces, `[${m.at.join(",")}]`]));
      return true;
    }
    if (cmd === "entity-query") {
      const dd = d as unknown as {
        matches: { id: string; classname: string; origin: number[]; targetname: string | null }[];
      };
      table(["id", "classname", "origin", "targetname"],
        dd.matches.map((m) => [m.id, m.classname, `[${m.origin.join(",")}]`, m.targetname ?? "-"]));
      return true;
    }
    if (cmd === "support-scan" || cmd === "enclosure-scan") {
      const dd = d as unknown as {
        findings: { status: string; kind: string; id: string; at: number[]; detail: string }[];
      };
      table(["status", "kind", "id", "at", "detail"],
        dd.findings.map((f) => [f.status, f.kind, f.id, `[${f.at.join(",")}]`, f.detail]));
      return true;
    }
    if (cmd === "light-scan") {
      const dd = d as unknown as {
        findings: { level: number; at: number[]; nearestBrush: number | null }[];
      };
      table(["level", "at", "brush"],
        dd.findings.map((f) => [f.level, `[${f.at.join(",")}]`, f.nearestBrush === null ? "-" : `#${f.nearestBrush}`]));
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function printHuman(cmd: string, env: Envelope<unknown>, extra: { out?: string }, table = false): void {
  if (table) {
    if (cmd === "faces-query" || cmd === "brush-query" || cmd === "entity-query" ||
        cmd === "support-scan" || cmd === "enclosure-scan" || cmd === "light-scan") {
      if (printTable(cmd, env)) return;
    }
    // table is advisory: commands without a table layout fall back to human text.
  }
  if (cmd === "validate") {
    for (const l of humanIssues(env)) console.log(l);
    const n = env.validation.errors.length, m = env.validation.warnings.length;
    console.log(`${n} error${n === 1 ? "" : "s"}, ${m} warning${m === 1 ? "" : "s"}`);
    return;
  }
  if (cmd === "inspect") {
    const d = env.data as { mapName: string; worldBrushes: number; entities: number; bbox: { min: number[]; max: number[] } | null; spawns: { team1: number; team2: number }; intermissions: number; objectives: number; entitiesByClass: Record<string, number> };
    console.log(`map: ${d.mapName}`);
    console.log(`world brushes: ${d.worldBrushes}  entities: ${d.entities}`);
    console.log(`bbox: ${d.bbox ? `[${d.bbox.min.join(", ")}] → [${d.bbox.max.join(", ")}]` : "(empty)"}`);
    console.log(`spawns: T1=${d.spawns.team1} T2=${d.spawns.team2}  intermissions: ${d.intermissions}  objectives: ${d.objectives}`);
    return;
  }
  if (cmd === "export-map" || cmd === "export-siege") {
    const d = env.data as { path: string | null; bytes: number } | null;
    if (extra.out === "-") return; // artifact already on stdout
    if (d?.path) console.log(`wrote ${d.path} (${d.bytes} bytes)`);
    for (const l of humanIssues(env)) console.log(l);
    return;
  }
  if (cmd === "palette") {
    for (const e of (env.data ?? []) as { classname: string; category: string; hint: string }[]) {
      console.log(`${e.classname} — ${e.category}${e.hint ? ` — ${e.hint}` : ""}`);
    }
    return;
  }
  if (cmd === "registry") {
    console.log(JSON.stringify(env.data, null, 2));
    return;
  }
  if (cmd === "bsp-scan") {
    const d = env.data as {
      file: string; map: string; ident: string; version: number; fileBytes: number;
      entities: number; shaders: string[]; verts: number; indexes: number;
      faces: number; facesByType: Record<string, number>; skippedFaces: number;
      bounds: { min: number[]; max: number[] } | null; triangles: number;
    };
    console.log(`${d.map} — ${d.ident} v${d.version} (${d.fileBytes} bytes)`);
    console.log(`entities: ${d.entities}  shaders: ${d.shaders.length}  verts: ${d.verts}  faces: ${d.faces} (tris: ${d.triangles}, skipped: ${d.skippedFaces})`);
    console.log(`bounds: ${d.bounds ? `[${d.bounds.min.join(",")}] → [${d.bounds.max.join(",")}]` : "(empty)"}`);
    const types = Object.entries(d.facesByType).sort((a, b) => b[1] - a[1]);
    for (const [t, n] of types.slice(0, 8)) console.log(`  ${n}  ${t}`);
    for (const s of d.shaders.slice(0, 12)) console.log(`  shader ${s}`);
    if (d.shaders.length > 12) console.log(`  ... and ${d.shaders.length - 12} more shaders`);
    return;
  }
  if (cmd === "bsp-import") {
    const d = env.data as Record<string, unknown> | null;
    if (!d) {
      if (env.error) console.log(env.error);
      for (const l of humanIssues(env)) console.log(l);
      return;
    }
    const docRec = asRecord(d["doc"]);
    const mapName = typeof d["mapName"] === "string" ? d["mapName"]
      : typeof docRec?.["mapName"] === "string" ? docRec["mapName"] as string : null;
    const src = sourceLabel(d);
    if (src || mapName) console.log(mapName ? (src ? `${mapName} — ${src}` : mapName) : src);
    const brushes = countFrom([docRec, asRecord(d["census"]), d], ["brushes", "worldBrushes", "brushCount"]);
    const entities = countFrom([docRec, asRecord(d["census"]), d], ["entities", "entityCount"]);
    if (brushes !== null || entities !== null) {
      console.log(`${brushes !== null ? `brushes: ${brushes}` : ""}${brushes !== null && entities !== null ? "  " : ""}${entities !== null ? `entities: ${entities}` : ""}`);
    }
    for (const l of importNoteLines(d)) console.log(l);
    const vs = compileStatus(d);
    if (vs) console.log(`verify-compile: ${vs}`);
    const outRec = asRecord(d["out"]);
    const path = typeof d["path"] === "string" ? d["path"]
      : typeof outRec?.["path"] === "string" ? outRec["path"] as string
      : typeof d["out"] === "string" ? d["out"] : null;
    const bytes = typeof d["bytes"] === "number" ? d["bytes"]
      : typeof outRec?.["bytes"] === "number" ? outRec["bytes"] as number : null;
    if (path) console.log(`wrote ${path}${bytes !== null ? ` (${bytes} bytes)` : ""}`);
    else if (extra.out !== "-" && bytes !== null) console.log(`wrote (${bytes} bytes)`);
    for (const l of humanIssues(env)) console.log(l);
    return;
  }
  if (cmd === "faces-query") {
    const d = env.data as {
      totalFaces: number; matchingFaces: number; matchingBrushes: number; truncated: boolean;
      census: Record<string, number>;
      matches: { brush: number; face: number; normal: number[]; texture: string; originBrick: string | null; placeholder: string | null; area: number | null }[];
      groups: { brush: number; at: number[] | null; originBrick: string | null; faces: number; factoryFaces: number; paintedFaces: number; textures: string[] }[] | null;
      matchingGroups: number | null;
    };
    const entries = Object.entries(d.census).sort((a, b) => b[1] - a[1]);
    for (const [t, n] of entries) console.log(`  ${n}  ${t}`);
    console.log(`${d.matchingFaces} matching faces on ${d.matchingBrushes} brushes (of ${d.totalFaces} faces)${d.truncated ? " — truncated, raise --limit" : ""}`);
    if (d.groups !== null) {
      console.log(`${d.matchingGroups} brush groups:`);
      for (const g of d.groups) {
        const org = g.originBrick ? ` origin=${g.originBrick}` : "";
        console.log(`  brush #${g.brush} faces=${g.faces} factory=${g.factoryFaces} painted=${g.paintedFaces}${org} at=[${g.at?.join(",") ?? "?"}] ${g.textures.join(", ")}`);
      }
    }
    for (const m of d.matches) {
      const org = m.originBrick ? ` origin=${m.originBrick}` : "";
      const unp = m.placeholder ? " UNPAINTED" : "";
      console.log(`  brush #${m.brush} face ${m.face} n=[${m.normal.join(",")}] ${m.texture}${org}${unp}${m.area === null ? "" : ` ~${m.area}u²`}`);
    }
    return;
  }
  if (cmd === "support-scan") {
    const d = env.data as {
      drop: number; checked: { stands: number; volumes: number; brushes: number }; ok: number;
      issues: number; counts: { far: number; unsupported: number; buried: number }; truncated: boolean;
      findings: { kind: string; id: string; classname: string; at: number[]; supportZ: number | null; drop: number | null; supportBrush: number | null; status: string; detail: string }[];
    };
    console.log(`checked stands=${d.checked.stands} volumes=${d.checked.volumes} brushes=${d.checked.brushes} ok=${d.ok} (drop allowance ${d.drop}u)`);
    console.log(`${d.issues} findings (far=${d.counts.far} unsupported=${d.counts.unsupported} buried=${d.counts.buried})${d.truncated ? " — truncated, raise --limit" : ""}`);
    for (const f of d.findings) {
      const sup = f.supportZ === null ? "no support" : `support z=${f.supportZ}${f.supportBrush === null ? "" : ` brush #${f.supportBrush}`}`;
      const drop = f.drop === null ? "" : ` drop=${f.drop}u`;
      console.log(`  [${f.status}] ${f.kind} ${f.id} ${f.classname} [${f.at.join(",")}] — ${sup}${drop} — ${f.detail}`);
    }
    return;
  }
  if (cmd === "enclosure-scan") {
    const d = env.data as {
      depth: number; checked: { skySamples: number; tops: number }; covered: number;
      issues: number; counts: { outside: number; poking: number; uncovered: number }; truncated: boolean;
      findings: { kind: string; id: string; at: number[]; status: string; detail: string }[];
    };
    console.log(`checked sky-samples=${d.checked.skySamples} walkable-tops=${d.checked.tops} covered=${d.covered} (kill depth ${d.depth}u)`);
    console.log(`${d.issues} findings (outside=${d.counts.outside} poking=${d.counts.poking} uncovered=${d.counts.uncovered})${d.truncated ? " — truncated, raise --limit" : ""}`);
    for (const f of d.findings) {
      console.log(`  [${f.status}] ${f.kind} ${f.id} [${f.at.join(",")}] — ${f.detail}`);
    }
    return;
  }
  if (cmd === "light-scan") {
    const d = env.data as {
      spacing: number; eye: number; threshold: number; ambient: number; lights: number;
      samples: number; min: number | null; p10: number | null; median: number | null; max: number | null;
      darkCells: number; truncated: boolean;
      findings: { at: number[]; level: number; nearestLight: number | null; nearestBrush: number | null }[];
    };
    console.log(`samples=${d.samples} lights=${d.lights} ambient=${d.ambient} threshold=${d.threshold} (heuristic, no occlusion)`);
    console.log(`levels min=${d.min} p10=${d.p10} median=${d.median} max=${d.max} — ${d.darkCells} dark cells${d.truncated ? " (truncated, raise --limit)" : ""}`);
    for (const f of d.findings) {
      console.log(`  dark ${f.level} at [${f.at.join(",")}]${f.nearestBrush === null ? "" : ` over brush #${f.nearestBrush}`}`);
    }
    return;
  }
  if (cmd === "pack-readiness") {
    const d = env.data as {
      mapName: string;
      sky: { value: string | null; status: string };
      textures: { total: number; byClass: Record<string, number>; unknown: string[] };
      entries: { generated: string[]; generatedBytes: number; bundledFiles: string[]; bsp: string };
      presets: { total: number; autoPack: number; flagged: number };
      findings: { severity: string; code: string; message: string }[];
      truncated: boolean;
    };
    console.log(`map: ${d.mapName} — sky: ${d.sky.value ?? "(unset)"} [${d.sky.status}]`);
    const t = d.textures;
    console.log(`faces: ${t.total} (bundled=${t.byClass["bundled"] ?? 0} base=${t.byClass["base"] ?? 0} sky=${t.byClass["sky"] ?? 0} system=${t.byClass["system"] ?? 0} unknown=${t.byClass["unknown"] ?? 0})`);
    console.log(`pack entries: ${d.entries.generated.length} generated (${d.entries.generatedBytes} bytes) + ${d.entries.bundledFiles.length} bundled textures + BSP`);
    console.log(`presets: ${d.presets.total} total, ${d.presets.autoPack} auto-pack, ${d.presets.flagged} flagged`);
    for (const f of d.findings) console.log(`  [${f.severity}] ${f.code}: ${f.message}`);
    if (d.truncated) console.log(`  (unknown-texture list truncated, raise --limit)`);
    for (const l of humanIssues(env)) console.log(l);
    return;
  }
  if (cmd === "project-diff") {
    const d = env.data as {
      brushes: { before: number; after: number; unchanged: number; moved: number; repainted: number; created: number; deleted: number };
      entities: { before: number; after: number; added: string[]; removed: string[]; changed: { id: string }[]; changedTotal: number };
      textures: { texture: string; before: number; after: number }[];
      worldspawn: { added: string[]; removed: string[]; changed: { key: string }[] };
      siege: { changedBlocks: string[]; missionChanged: boolean };
      truncated: boolean;
    };
    const b = d.brushes;
    console.log(`brushes: ${b.before} → ${b.after} (unchanged=${b.unchanged} moved=${b.moved} repainted=${b.repainted} created=${b.created} deleted=${b.deleted})`);
    console.log(`entities: ${d.entities.before} → ${d.entities.after} (+${d.entities.added.length} -${d.entities.removed.length} ~${d.entities.changedTotal})`);
    for (const id of d.entities.added.slice(0, 10)) console.log(`  + entity ${id}`);
    for (const id of d.entities.removed.slice(0, 10)) console.log(`  - entity ${id}`);
    for (const c of d.entities.changed.slice(0, 10)) console.log(`  ~ entity ${c.id}`);
    for (const t of d.textures.slice(0, 10)) console.log(`  texture ${t.texture}: ${t.before} → ${t.after}`);
    for (const k of d.worldspawn.added) console.log(`  + worldspawn.${k}`);
    for (const k of d.worldspawn.removed) console.log(`  - worldspawn.${k}`);
    for (const k of d.worldspawn.changed) console.log(`  ~ worldspawn.${k.key}`);
    for (const k of d.siege.changedBlocks) console.log(`  ~ siege block ${k}`);
    if (d.siege.missionChanged) console.log(`  ~ siege missionname`);
    if (d.truncated) console.log(`  (detail lists truncated, raise --limit)`);
    return;
  }
  if (cmd === "capture-zone") {
    const d = env.data as {
      stem: string; side: number; floorZ: number; dryRun?: boolean; group: string;
      trigger: { id: string; targetname: string; bbox: { min: number[]; max: number[] } | null };
      entities: { id: string; classname: string; targetname: string | null }[];
      ring: { bars: number; radius: number; texture: string };
      light: string | null;
      siegePatched: string[];
    };
    console.log(`capture zone "${d.stem}" (side ${d.side}) on floor z=${d.floorZ}${d.dryRun ? " (dry run — no write)" : ""}`);
    console.log(`  trigger ${d.trigger.targetname} [${d.trigger.bbox ? `${d.trigger.bbox.min.join(",")} → ${d.trigger.bbox.max.join(",")}` : "?"}]`);
    for (const e of d.entities) console.log(`  entity ${e.id} ${e.classname}${e.targetname ? ` targetname=${e.targetname}` : ""}`);
    console.log(`  ring: ${d.ring.bars} bars R=${d.ring.radius} ${d.ring.texture}${d.light ? ` + light ${d.light}` : ""}`);
    console.log(`  siege: ${d.siegePatched.length ? `patched ${d.siegePatched.join(", ")}` : "Objective2 entries already present"} · group ${d.group}`);
    return;
  }
  if (cmd === "dressing-follow" || cmd === "array-place") {
    const d = env.data as {
      brick: string; anchors?: number; requested?: number; placed: number; dryRun?: boolean;
      skipped: { anchor?: string; at?: number[]; reason: string }[];
      details: { anchor?: string; at: number[] }[]; truncated?: boolean;
    };
    const scope = cmd === "dressing-follow" ? `${d.anchors} anchors` : `${d.requested} requested`;
    console.log(`${d.brick}: ${scope} → placed ${d.placed}, skipped ${d.skipped.length}${d.dryRun ? " (dry run — no write)" : ""}${d.truncated ? " — truncated" : ""}`);
    for (const m of d.details.slice(0, 20)) {
      console.log(`  placed ${m.anchor !== undefined ? `for ${m.anchor} ` : ""}at [${m.at.join(",")}]`);
    }
    if (d.details.length > 20) console.log(`  ... and ${d.details.length - 20} more`);
    for (const s of d.skipped.slice(0, 10)) {
      console.log(`  skipped ${s.anchor ?? `[${s.at?.join(",")}]`}: ${s.reason}`);
    }
    return;
  }
  if (cmd === "align-brushes" || cmd === "distribute-brushes") {
    const d = env.data as {
      axis: string; brushes: number; moved: number; dryRun?: boolean; to?: number; mode?: string; edge?: string;
      details: { brush: number; by: number[] }[];
    };
    const what = cmd === "align-brushes" ? `edge=${d.edge} to=${d.to}` : `mode=${d.mode}`;
    console.log(`${d.axis}: ${d.brushes} brushes, moved ${d.moved} (${what})${d.dryRun ? " (dry run — no write)" : ""}`);
    for (const m of d.details.slice(0, 20)) {
      console.log(`  brush #${m.brush} by [${m.by.join(",")}]`);
    }
    if (d.details.length > 20) console.log(`  ... and ${d.details.length - 20} more`);
    return;
  }
  if (cmd === "brush-query") {
    const d = env.data as {
      totalBrushes: number; matchingBrushes: number; truncated: boolean;
      matches: { brush: number; bbox: { min: number[]; max: number[] }; dims: number[]; volume: number; faces: number; textures: string[]; originBrick: string | null; factoryFaces: number; paintedFaces: number; at: number[] }[];
    };
    console.log(`${d.matchingBrushes} matching brushes (of ${d.totalBrushes})${d.truncated ? " — truncated, raise --limit" : ""}`);
    for (const m of d.matches) {
      const org = m.originBrick ? ` origin=${m.originBrick}` : "";
      console.log(`  brush #${m.brush} dims=[${m.dims.join(",")}] vol=${m.volume} faces=${m.faces} factory=${m.factoryFaces} painted=${m.paintedFaces}${org} at=[${m.at.join(",")}]`);
      console.log(`    bbox [${m.bbox.min.join(",")}] → [${m.bbox.max.join(",")}]`);
      console.log(`    textures: ${m.textures.join(", ")}`);
    }
    return;
  }
  if (cmd === "entity-query") {
    const d = env.data as {
      totalEntities: number; matchingEntities: number; truncated: boolean;
      census: Record<string, number>;
      matches: { id: string; classname: string; origin: number[]; side: number | null; targetname: string | null; targets: { key: string; value: string; resolvedId: string | null }[]; hasBrushes: boolean }[];
      xref: {
        name: string; truncated: boolean;
        bearers: { id: string; classname: string; origin: number[] }[];
        incoming: { id: string; classname: string; origin: number[]; via: string[] }[];
        outgoing: { fromId: string; key: string; value: string; resolvedId: string | null }[];
      } | null;
    };
    const entries = Object.entries(d.census).sort((a, b) => b[1] - a[1]);
    for (const [c, n] of entries) console.log(`  ${n}  ${c}`);
    console.log(`${d.matchingEntities} matching entities (of ${d.totalEntities})${d.truncated ? " — truncated, raise --limit" : ""}`);
    for (const m of d.matches) {
      const tn = m.targetname ? ` targetname=${m.targetname}` : "";
      const side = m.side === null ? "" : ` side=${m.side}`;
      const links = m.targets.length ? ` -> ${m.targets.map((t) => `${t.key}=${t.value}${t.resolvedId ? "" : " (dangling)"}`).join(", ")}` : "";
      console.log(`  ${m.id} ${m.classname} [${m.origin.join(",")}]${tn}${side}${m.hasBrushes ? " +brushes" : ""}${links}`);
    }
    if (d.xref) {
      const x = d.xref;
      console.log(`xref ${x.name}${x.truncated ? " (truncated, raise --limit)" : ""}:`);
      for (const b of x.bearers) console.log(`  bears: ${b.id} ${b.classname} [${b.origin.join(",")}]`);
      for (const i of x.incoming) console.log(`  in: ${i.id} ${i.classname} via ${i.via.join(",")}`);
      for (const o of x.outgoing) console.log(`  out: ${o.fromId} ${o.key}=${o.value}${o.resolvedId ? ` -> ${o.resolvedId}` : " (dangling)"}`);
    }
    return;
  }
  if (cmd === "run") {
    const d = env.data as {
      recipe?: string; applied?: number; dryRun?: boolean; import?: Record<string, unknown>;
      steps: { step: number; op: string; note?: string; ok: boolean; error?: string }[];
    } | null;
    if (d) {
      console.log(`recipe ${d.recipe ?? ""} — ${d.applied ?? d.steps.filter((s) => s.ok).length}/${d.steps.length} steps ok${d.dryRun ? " (dry run — no write)" : ""}`);
      if (d.import) {
        const src = sourceLabel(d.import);
        if (src) console.log(`  import: ${src}`);
        const vs = compileStatus(d.import);
        if (vs) console.log(`  verify-compile: ${vs}`);
      }
      for (const s of d.steps) {
        console.log(`  ${s.ok ? "ok" : "FAIL"} ${s.step}. ${s.op}${s.note ? ` — ${s.note}` : ""}${s.error ? `: ${s.error}` : ""}`);
      }
    } else if (!env.ok) {
      console.log(env.error);
    }
    for (const l of humanIssues(env)) console.log(l);
    return;
  }
  if (cmd === "selection-list") {
    const d = env.data as {
      count: number;
      selections: { name: string; min: number[]; max: number[]; note: string | null }[];
    } | null;
    if (d) {
      console.log(`${d.count} selection${d.count === 1 ? "" : "s"}`);
      for (const s of d.selections) {
        console.log(`  ${s.name} [${s.min.join(",")}] → [${s.max.join(",")}]${s.note ? ` — ${s.note}` : ""}`);
      }
    }
    return;
  }
}

function runMutating(
  cmd: string,
  opts: Record<string, unknown>,
  mutate: (proj: LoadedProject) => Record<string, unknown>
): { code: number; envelope: Envelope<Record<string, unknown>> } {
  const project = optString(opts, "project");
  if (!project) throw new CodedError("USAGE", `missing --project <file> (${HELP[cmd] ?? cmd})`);
  if ("out" in opts && typeof opts["out"] !== "string") throw new CodedError("USAGE", "--out needs a file path");
  const target = resolveWriteTarget(
    { out: optString(opts, "out"), inPlace: optFlag(opts, "in-place"), stdout: optFlag(opts, "stdout") },
    cmd
  );
  const proj = loadProjectFile(project);
  normalizeEditorArrays(proj.file);
  const before = validateNow(proj.file).errors;
  let summary: Record<string, unknown>;
  try {
    summary = mutate(proj);
  } catch (e) {
    if (e instanceof CodedError) {
      return {
        code: e.code === "VALIDATION" ? 1 : 2,
        envelope: { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(proj.file) },
      };
    }
    throw e;
  }
  const env = commitChange(proj, before, target, summary, serializeProject);
  return { code: env.ok ? 0 : 1, envelope: env };
}

/**
 * Dry-run path for builders (agent-instructed read-only mode): clone the
 * project file, run the mutation against the clone with full placement
 * rules, then discard it. No write target allowed.
 */
function runPreview(
  cmd: string,
  opts: Record<string, unknown>,
  mutate: (proj: LoadedProject) => Record<string, unknown>
): { code: number; envelope: Envelope<unknown> } {
  const project = optString(opts, "project");
  if (!project) throw new CodedError("USAGE", `missing --project <file> (${HELP[cmd] ?? cmd})`);
  if (opts["out"] !== undefined || optFlag(opts, "in-place") === true || opts["stdout"] !== undefined) {
    throw new CodedError("USAGE", `${cmd} --dry-run takes no write target (drop --out/--in-place/--stdout)`);
  }
  const live = loadProjectFile(project);
  const file = JSON.parse(JSON.stringify(live.file)) as typeof live.file;
  const clone: LoadedProject = { ...live, file };
  try {
    const summary = mutate(clone);
    return { code: 0, envelope: { ok: true, data: { ...summary, dryRun: true }, error: null, code: null, validation: validateNow(clone.file) } };
  } catch (e) {
    if (e instanceof CodedError) {
      return { code: e.code === "VALIDATION" ? 1 : 2, envelope: { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(clone.file) } };
    }
    throw e;
  }
}

function finishPreview(r: { code: number; envelope: Envelope<unknown> }, json: boolean, cmd: string): number {
  if (json) {
    console.log(JSON.stringify(r.envelope));
    return r.code;
  }
  if (!r.envelope.ok) {
    console.error(`error: ${r.envelope.error}`);
    return r.envelope.code === "VALIDATION" ? 1 : 2;
  }
  printHuman(cmd, r.envelope, {});
  return 0;
}

async function main(): Promise<number> {
  const { cmd, rest, flags, opts } = parseArgs(process.argv.slice(2));
  if (cmd === "" || cmd === "help" || flags.help) {
    const topic = cmd === "help" ? rest[0] ?? "" : cmd;
    if (topic && !Object.hasOwn(HELP, topic)) {
      const sug = suggestCommand(topic, Object.keys(HELP).filter((k) => k));
      return usageError(`unknown command "${topic}".${sug ? ` did you mean "${sug}"?` : ""} ${HELP[""]}`);
    }
    console.log(HELP[topic] ?? HELP[""]);
    return 0;
  }
  if (cmd === "version") {
    console.log(`embeemap-mcp ${VERSION} (app ${VERSION})`);
    return 0;
  }
  try {
    // --format json is the long form of --json; table selects column output on list/scan commands.
    const formatS = optString(opts, "format");
    if (formatS !== undefined) {
      if (formatS === "json") flags.json = true;
      else if (formatS !== "table") throw new CodedError("USAGE", `--format must be json or table (got "${formatS}")`);
    }
    if (rest.length > 0) return usageError(`unexpected argument "${rest[0]}"`);
    const needOut = cmd === "export-map" || cmd === "export-siege";
    if (needOut && opts["out"] !== undefined && opts["stdout"] !== undefined) {
      return usageError("--out and --stdout are mutually exclusive");
    }
    const out = opts["stdout"] !== undefined ? "-" : optString(opts, "out");
    switch (cmd) {
      case "generate-map":
      case "architecture-place":
      case "layout-scan": {
        const env = generationCommand(cmd, opts);
        if (flags.json) console.log(JSON.stringify(env));
        else if (opts.stdout && env.ok) printMutating(env, true);
        else {
          const d = env.data ?? {};
          console.log(`${cmd}: ${env.ok ? "ok" : "refused"}${opts["dry-run"] ? " (dry run)" : ""}`);
          if (d.path) console.log(`wrote ${d.path}`);
          const counts = asRecord(d.counts);
          if (counts) console.log(Object.entries(counts).map(([k, v]) => `${k}=${noteText(v)}`).join("  "));
          const reservations = asRecord(d.reservations);
          if (reservations && Array.isArray(reservations.runs)) {
            console.log(`Reservations (${reservations.stage}): ${reservations.runs.length} runs, ${Array.isArray(reservations.exclusions) ? reservations.exclusions.length : 0} exclusions.`);
            console.log(planningNote);
            for (const { id, role, detail, clearWidth, shellWidth } of reservations.runs) {
              console.log(`  ${id} (${role}): ${detail.corridorWidth}, clear ${clearWidth}u, shell ${shellWidth}u; ${detail.level}, ${detail.corridorProfile}, pillars=${detail.pillars}, ribs=${detail.ceilingRibs}, utilities=${detail.utilityDetail}, lighting=${detail.lightingStyle}`);
            }
            const details = Array.isArray(reservations.details) ? reservations.details : [];
            if (details.length) {
              const sum = (feature: string) => details.reduce((n, item) => {
                const f = asRecord(asRecord(item)?.byFeature)?.[feature];
                return n + (typeof f === "number" ? f : 0);
              }, 0);
              const skipped = details.reduce((n, item) => {
                const s = asRecord(item)?.skipped;
                return n + (Array.isArray(s) ? s.length : 0);
              }, 0);
              const budgets = details.map(item => asRecord(asRecord(item)?.budget));
              const used = Math.max(...budgets.map(x => typeof x?.brushes === "number" ? x.brushes : 0));
              const cap = Math.max(...budgets.map(x => typeof x?.cap === "number" ? x.cap : 0));
              console.log(`Detail: ${sum("fill")} roof, ${sum("rib")} rib, ${sum("pilaster")} pilaster, ${sum("utility")} utility brushes; busiest run ${used}/${cap}; ${skipped} skipped.`);
            }
          }
          const diagnostics = asRecord(d.diagnostics) ?? (cmd === "layout-scan" ? d : null);
          if (diagnostics) {
            const { mode, spawns, movers, hazards, routesChecked, routesClear } = diagnostics;
            if (mode) console.log(`${mode}: ${spawns} spawns, ${movers} movers, ${hazards} hazards, ${routesClear}/${routesChecked} routes clear`);
            for (const key of ["errors", "warnings"]) {
              const items = diagnostics[key];
              if (Array.isArray(items)) for (const item of items) console.log(`  ${key}: ${noteText(item)}`);
            }
          }
          const status = compileStatus(d);
          if (status) console.log(`verify-compile: ${status}`);
          for (const issue of humanIssues(env)) console.log(issue);
          if (env.error) console.error(env.error);
        }
        return env.ok ? 0 : env.code === "IO" || env.code === "USAGE" ? 2 : 1;
      }
      case "validate":
      case "inspect":
      case "export-map":
      case "export-siege": {
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        if (opts["search"] !== undefined || opts["classname"] !== undefined) {
          return usageError(`--search/--classname do not apply to ${cmd}`);
        }
        if (!needOut && out !== undefined) return usageError(`--out/--stdout only apply to export-map and export-siege`);
        const proj = loadProjectFile(project);
        let env: Envelope<unknown>;
        if (cmd === "validate") env = validateOp(proj);
        else if (cmd === "inspect") env = inspectOp(proj);
        else if (cmd === "export-map") env = exportMapOp(proj, out) as Envelope<unknown>;
        else env = exportSiegeOp(proj, out) as Envelope<unknown>;
        const failed = env.validation.errors.length > 0;
        if (flags.json) {
          console.log(JSON.stringify(env));
          return failed ? 1 : 0;
        }
        if (needOut && out === "-") {
          const text = (env.data as { text?: string } | null)?.text ?? "";
          process.stdout.write(text.endsWith("\n") ? text : text + "\n");
          for (const l of humanIssues(env)) console.error(l);
          return failed ? 1 : 0;
        }
        printHuman(cmd, env, { out });
        return failed ? 1 : 0;
      }
      case "palette":
      case "registry": {        if (opts["project"] !== undefined || opts["out"] !== undefined || opts["stdout"] !== undefined) {
          return usageError(`--project/--out/--stdout do not apply to ${cmd}`);
        }
        if (cmd === "palette" && opts["classname"] !== undefined) return usageError(`palette takes --search, not --classname`);
        if (cmd === "registry" && opts["search"] !== undefined) return usageError(`registry takes --classname, not --search`);
        const env: Envelope<unknown> = cmd === "palette"
          ? paletteOp(optString(opts, "search"))
          : registryOp(optString(opts, "classname"));
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {});
        return 0;
      }
      case "faces-query": {
        checkOpts(opts, cmd, ["project", "from", "unpainted", "at", "index", "radius", "normal", "region", "sel", "group-by", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const atS = optString(opts, "at");
        const indexS = optString(opts, "index");
        const normalS = optString(opts, "normal");
        const regionS = optString(opts, "region");
        const groupByS = optString(opts, "group-by");
        const limitS = optString(opts, "limit");
        const radiusS = optString(opts, "radius");
        if (atS !== undefined && indexS !== undefined) throw new CodedError("USAGE", "use one of --at or --index, not both");
        const proj = loadProjectFile(project);
        const region = resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file);
        if (groupByS !== undefined && groupByS !== "brush") throw new CodedError("USAGE", '--group-by must be brush');
        const env: Envelope<unknown> = {
          ok: true,
          data: facesQueryOp(proj, {
            from: optString(opts, "from"),
            unpainted: optFlag(opts, "unpainted") === true,
            at: atS === undefined ? undefined : parseVec3(atS, "--at", true),
            index: indexS === undefined ? undefined : parseNumber(indexS, "--index"),
            radius: radiusS === undefined ? undefined : parseNumber(radiusS, "--radius"),
            normal: normalS === undefined ? undefined : parseVec3(normalS, "--normal", false),
            region,
            groupBy: groupByS === undefined ? undefined : "brush",
            limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {}, optString(opts, "format") === "table");
        return 0;
      }
      case "brush-query": {
        checkOpts(opts, cmd, ["project", "at", "index", "radius", "region", "sel", "texture", "origin", "unpainted", "min-size", "max-size", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const atS = optString(opts, "at");
        const indexS = optString(opts, "index");
        const radiusS = optString(opts, "radius");
        const regionS = optString(opts, "region");
        const minSizeS = optString(opts, "min-size");
        const maxSizeS = optString(opts, "max-size");
        const limitS = optString(opts, "limit");
        if (atS !== undefined && indexS !== undefined) throw new CodedError("USAGE", "use one of --at or --index, not both");
        const proj = loadProjectFile(project);
        const region = resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file);
        const env: Envelope<unknown> = {
          ok: true,
          data: brushQueryOp(proj, {
            at: atS === undefined ? undefined : parseVec3(atS, "--at", true),
            index: indexS === undefined ? undefined : parseNumber(indexS, "--index"),
            radius: radiusS === undefined ? undefined : parseNumber(radiusS, "--radius"),
            region,
            texture: optString(opts, "texture"),
            origin: optString(opts, "origin"),
            unpainted: optFlag(opts, "unpainted") === true,
            minSize: minSizeS === undefined ? undefined : parseVec3(minSizeS, "--min-size", false),
            maxSize: maxSizeS === undefined ? undefined : parseVec3(maxSizeS, "--max-size", false),
            limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {}, optString(opts, "format") === "table");
        return 0;
      }
      case "entity-query": {
        checkOpts(opts, cmd, ["project", "classname", "targetname", "id", "side", "region", "sel", "search", "xref", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const sideS = optString(opts, "side");
        const side = sideS === undefined ? undefined : sideS === "1" ? 1 : sideS === "2" ? 2 : usageError("--side must be 1 or 2") as 1 | 2;
        const regionS = optString(opts, "region");
        const limitS = optString(opts, "limit");
        const proj = loadProjectFile(project);
        const region = resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file);
        const env: Envelope<unknown> = {
          ok: true,
          data: entityQueryOp(proj, {
            classname: optString(opts, "classname"),
            targetname: optString(opts, "targetname"),
            id: optString(opts, "id"),
            side,
            region,
            search: optString(opts, "search"),
            xref: optString(opts, "xref"),
            limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {}, optString(opts, "format") === "table");
        return 0;
      }
      case "support-scan": {
        checkOpts(opts, cmd, ["project", "drop", "region", "sel", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const dropS = optString(opts, "drop");
        const regionS = optString(opts, "region");
        const limitS = optString(opts, "limit");
        const proj = loadProjectFile(project);
        const region = resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file);
        const env: Envelope<unknown> = {
          ok: true,
          data: supportScanOp(proj, {
            drop: dropS === undefined ? undefined : parseNumber(dropS, "--drop"),
            region,
            limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {}, optString(opts, "format") === "table");
        return 0;
      }
      case "enclosure-scan": {
        checkOpts(opts, cmd, ["project", "region", "sel", "depth", "min-area", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const depthS = optString(opts, "depth");
        const minAreaS = optString(opts, "min-area");
        const regionS = optString(opts, "region");
        const limitS = optString(opts, "limit");
        const proj = loadProjectFile(project);
        const region = resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file);
        const env: Envelope<unknown> = {
          ok: true,
          data: enclosureScanOp(proj, {
            region,
            depth: depthS === undefined ? undefined : parseNumber(depthS, "--depth"),
            minArea: minAreaS === undefined ? undefined : parseNumber(minAreaS, "--min-area"),
            limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {}, optString(opts, "format") === "table");
        return 0;
      }
      case "light-scan": {
        checkOpts(opts, cmd, ["project", "spacing", "eye", "dark", "min-area", "region", "sel", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const spacingS = optString(opts, "spacing");
        const eyeS = optString(opts, "eye");
        const darkS = optString(opts, "dark");
        const minAreaS = optString(opts, "min-area");
        const regionS = optString(opts, "region");
        const limitS = optString(opts, "limit");
        const proj = loadProjectFile(project);
        const region = resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file);
        const env: Envelope<unknown> = {
          ok: true,
          data: lightScanOp(proj, {
            spacing: spacingS === undefined ? undefined : parseNumber(spacingS, "--spacing"),
            eye: eyeS === undefined ? undefined : parseNumber(eyeS, "--eye"),
            dark: darkS === undefined ? undefined : parseNumber(darkS, "--dark"),
            minArea: minAreaS === undefined ? undefined : parseNumber(minAreaS, "--min-area"),
            region,
            limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {}, optString(opts, "format") === "table");
        return 0;
      }
      case "place-brick": {
        checkOpts(opts, cmd, ["project", "brick", "at", "texture", "yaw", "allow-overlaps", "out", "stdout", "in-place"]);
        const brick = optString(opts, "brick");
        if (!brick) throw new CodedError("USAGE", "missing --brick <id>");
        const at = parseVec3(optString(opts, "at"), "--at", true);
        const yawS = optString(opts, "yaw");
        const { envelope } = runMutating(cmd, opts, (proj) =>
          placeBrickOp(proj, {
            brick, at,
            texture: optString(opts, "texture"),
            yaw: yawS === undefined ? undefined : parseNumber(yawS, "--yaw"),
            allowOverlap: optFlag(opts, "allow-overlaps") === true,
          })
        );
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "place-glass": {
        checkOpts(opts, cmd, ["project", "glass", "at", "texture", "yaw", "allow-overlaps", "out", "stdout", "in-place"]);
        const glass = optString(opts, "glass");
        if (!glass) throw new CodedError("USAGE", "missing --glass <id>");
        const at = parseVec3(optString(opts, "at"), "--at", true);
        const yawS = optString(opts, "yaw");
        const { envelope } = runMutating(cmd, opts, (proj) =>
          placeGlassOp(proj, {
            glass, at,
            texture: optString(opts, "texture"),
            yaw: yawS === undefined ? undefined : parseNumber(yawS, "--yaw"),
            allowOverlap: optFlag(opts, "allow-overlaps") === true,
          })
        );
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "place-kit": {
        checkOpts(opts, cmd, ["project", "kit", "at", "side", "out", "stdout", "in-place"]);
        const kit = optString(opts, "kit");
        if (!kit) throw new CodedError("USAGE", "missing --kit <id>");
        const at = parseVec3(optString(opts, "at"), "--at", true);
        const side = parseSide(optString(opts, "side"));
        const { envelope } = runMutating(cmd, opts, (proj) => placeKitOp(proj, { kit, at, side }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "place-entity": {
        checkOpts(opts, cmd, ["project", "class", "at", "set", "side", "npc-behavior", "out", "stdout", "in-place"]);
        const classname = optString(opts, "class");
        if (!classname) throw new CodedError("USAGE", "missing --class <classname>");
        const at = parseVec3(optString(opts, "at"), "--at", true);
        const set: Record<string, string> = {};
        for (const s of optList(opts, "set")) {
          const eq = s.indexOf("=");
          if (eq < 1) throw new CodedError("USAGE", `--set entries must be key=value, got "${s}"`);
          set[s.slice(0, eq)] = s.slice(eq + 1);
        }
        const side = parseSide(optString(opts, "side"));
        const npcBehavior = optString(opts, "npc-behavior") ?? "guard";
        const { envelope } = runMutating(cmd, opts, (proj) => placeEntityOp(proj, { classname, at, set, side, npcBehavior }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "cut-brush": {
        checkOpts(opts, cmd, ["project", "at", "radius", "plane", "rect", "mode", "out", "stdout", "in-place"]);
        const at = parseVec3(optString(opts, "at"), "--at", true);
        const plane = optString(opts, "plane");
        if (!plane) throw new CodedError("USAGE", "missing --plane xy|xz|yz");
        const mode = optString(opts, "mode");
        if (!mode) throw new CodedError("USAGE", "missing --mode in|out");
        const rect = parseRectArg(optString(opts, "rect"));
        const radiusS = optString(opts, "radius");
        const { envelope } = runMutating(cmd, opts, (proj) => cutBrushOp(proj, {
          at, plane, mode, rect,
          radius: radiusS === undefined ? undefined : parseNumber(radiusS, "--radius"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "set-field": {
        checkOpts(opts, cmd, ["project", "id", "targetname", "key", "value", "delete", "out", "stdout", "in-place"]);
        const key = optString(opts, "key");
        if (!key) throw new CodedError("USAGE", "missing --key");
        const del = optFlag(opts, "delete");
        const value = optString(opts, "value");
        const { envelope } = runMutating(cmd, opts, (proj) => setFieldOp(proj, {
          id: optString(opts, "id"), targetname: optString(opts, "targetname"), key, value, remove: del,
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "move-brush": {
        checkOpts(opts, cmd, ["project", "at", "radius", "by", "out", "stdout", "in-place"]);
        const at = parseVec3(optString(opts, "at"), "--at", true);
        const byRaw = parseVec3(optString(opts, "by"), "--by", false);
        const radiusS = optString(opts, "radius");
        const { envelope } = runMutating(cmd, opts, (proj) => moveBrushOp(proj, {
          at, by: [byRaw[0], byRaw[1], byRaw[2]],
          radius: radiusS === undefined ? undefined : parseNumber(radiusS, "--radius"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "delete-brush": {
        checkOpts(opts, cmd, ["project", "at", "radius", "out", "stdout", "in-place"]);
        const at = parseVec3(optString(opts, "at"), "--at", true);
        const radiusS = optString(opts, "radius");
        const { envelope } = runMutating(cmd, opts, (proj) => deleteBrushOp(proj, {
          at, radius: radiusS === undefined ? undefined : parseNumber(radiusS, "--radius"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "delete-entity": {
        checkOpts(opts, cmd, ["project", "id", "targetname", "out", "stdout", "in-place"]);
        const id = optString(opts, "id"), targetname = optString(opts, "targetname");
        const { envelope } = runMutating(cmd, opts, (proj) => deleteEntityOp(proj, { id, targetname }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "siege-objective-add": {
        checkOpts(opts, cmd, [
          "project", "team", "index", "goalname", "final", "message-team1", "message-team2", "objdesc",
          "out", "stdout", "in-place",
        ]);
        const team = optString(opts, "team");
        if (team !== "team1" && team !== "team2") throw new CodedError("USAGE", "--team must be team1 or team2");
        const index = parseNumber(optString(opts, "index"), "--index");
        const finalRaw = optString(opts, "final");
        const final = finalRaw === undefined ? undefined
          : finalRaw === "-1" || finalRaw === "0" || finalRaw === "1" ? Number(finalRaw) as -1 | 0 | 1
          : usageError("--final must be -1, 0, or 1");
        const { envelope } = runMutating(cmd, opts, (proj) => siegeObjectiveAddOp(proj, {
          team,
          index,
          goalname: optString(opts, "goalname"),
          final,
          message_team1: optString(opts, "message-team1"),
          message_team2: optString(opts, "message-team2"),
          objdesc: optString(opts, "objdesc"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "sky-set": {
        checkOpts(opts, cmd, ["project", "sky", "out", "stdout", "in-place"]);
        const sky = optString(opts, "sky");
        if (!sky) throw new CodedError("USAGE", "missing --sky <shader>");
        const { envelope } = runMutating(cmd, opts, (proj) => skySetOp(proj, { sky }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "sky-generate": {
        checkOpts(opts, cmd, ["project", "description", "name", "out", "stdout", "in-place"]);
        const description = optString(opts, "description");
        if (!description) throw new CodedError("USAGE", "missing --description \"plain-language sky\"");
        const { envelope } = runMutating(cmd, opts, (proj) => skyGenerateOp(proj, { description, name: optString(opts, "name") }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "sky-list": {
        checkOpts(opts, cmd, ["project"]);
        const project = optString(opts, "project");
        const env = skyListOp(project ? loadProjectFile(project) : null);
        console.log(JSON.stringify({ ok: true, data: env, error: null, code: null, validation: { errors: [], warnings: [] } }));
        return 0;
      }
      case "siege-block-set": {
        checkOpts(opts, cmd, [
          "project", "team", "required-objectives", "timed", "use-team", "mbmode-override", "mbmodes-allowed",
          "missionname", "briefing", "wonround", "lostround", "roundover-sound-wewon", "roundover-sound-welost", "roundover-target", "attackers",
          "out", "stdout", "in-place",
        ]);
        const team = parseTeam(optString(opts, "team"));
        const ro = optString(opts, "required-objectives"), timed = optString(opts, "timed");
        const atk = optString(opts, "attackers");
        const { envelope } = runMutating(cmd, opts, (proj) => siegeBlockSetOp(proj, {
          team,
          RequiredObjectives: ro === undefined ? undefined : parseNumber(ro, "--required-objectives"),
          Timed: timed === undefined ? undefined : timed === "null" ? null : parseNumber(timed, "--timed"),
          UseTeam: optString(opts, "use-team"),
          MBModeOverride: optString(opts, "mbmode-override"),
          MBModesAllowed: optString(opts, "mbmodes-allowed"),
          missionname: optString(opts, "missionname"),
          briefing: optString(opts, "briefing"),
          wonround: optString(opts, "wonround"),
          lostround: optString(opts, "lostround"),
          roundover_sound_wewon: optString(opts, "roundover-sound-wewon"),
          roundover_sound_welost: optString(opts, "roundover-sound-welost"),
          roundover_target: optString(opts, "roundover-target"),
          attackers: atk === undefined ? undefined : atk === "0" ? 0 : atk === "1" ? 1 : usageError("--attackers must be 0 or 1"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "teamconfig-set": {
        checkOpts(opts, cmd, [
          "project", "team", "name", "time-period", "eu-allowed", "friendly-shader", "class",
          "out", "stdout", "in-place",
        ]);
        const eu = optString(opts, "eu-allowed");
        const tp = optString(opts, "time-period");
        const { envelope } = runMutating(cmd, opts, (proj) => teamConfigSetOp(proj, {
          team: parseTeam(optString(opts, "team")),
          name: optString(opts, "name"),
          timePeriod: tp === undefined ? undefined : parseNumber(tp, "--time-period"),
          euAllowed: eu === undefined ? undefined : eu === "0" ? 0 : eu === "1" ? 1 : usageError("--eu-allowed must be 0 or 1"),
          friendlyShader: optString(opts, "friendly-shader"),
          classes: optList(opts, "class").length ? optList(opts, "class") : undefined,
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "teamconfig-seed": {
        checkOpts(opts, cmd, ["project", "team", "out", "stdout", "in-place"]);
        const { envelope } = runMutating(cmd, opts, (proj) => teamConfigSeedOp(proj, { team: parseTeam(optString(opts, "team")) }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "teamconfig-class-add": {
        checkOpts(opts, cmd, ["project", "team", "class", "subclass", "out", "stdout", "in-place"]);
        const className = optString(opts, "class");
        if (!className) throw new CodedError("USAGE", "missing --class <name>");
        const { envelope } = runMutating(cmd, opts, (proj) => teamClassAddOp(proj, {
          team: parseTeam(optString(opts, "team")), className,
          subclasses: optList(opts, "subclass").length ? optList(opts, "subclass") : undefined,
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "teamconfig-class-remove": {
        checkOpts(opts, cmd, ["project", "team", "class", "out", "stdout", "in-place"]);
        const className = optString(opts, "class");
        if (!className) throw new CodedError("USAGE", "missing --class <name>");
        const { envelope } = runMutating(cmd, opts, (proj) => teamClassRemoveOp(proj, { team: parseTeam(optString(opts, "team")), className }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "template-list": {
        checkOpts(opts, cmd, []);
        const env: Envelope<unknown> = {
          ok: true, data: templateListOp(), error: null, code: null,
          validation: { errors: [], warnings: [] },
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printGameDataHuman(cmd, env);
        return 0;
      }
      case "enum-list": {
        checkOpts(opts, cmd, []);
        const env: Envelope<unknown> = {
          ok: true, data: enumListOp(), error: null, code: null,
          validation: { errors: [], warnings: [] },
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printGameDataHuman(cmd, env);
        return 0;
      }
      case "game-data-list": {
        checkOpts(opts, cmd, ["project"]);
        const project = optString(opts, "project");
        if (!project) throw new CodedError("USAGE", "missing --project <file> (game-data-list --project F)");
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true, data: gameDataListOp(proj), error: null, code: null,
          validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printGameDataHuman(cmd, env);
        return 0;
      }
      case "game-data-read": {
        checkOpts(opts, cmd, ["project", "path", "raw"]);
        const project = optString(opts, "project");
        if (!project) throw new CodedError("USAGE", "missing --project <file> (game-data-read --project F --path V)");
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true,
          data: gameDataReadOp(proj, { path, raw: optFlag(opts, "raw") === true }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printGameDataHuman(cmd, env, optFlag(opts, "raw") === true);
        return 0;
      }
      case "game-data-import": {
        checkOpts(opts, cmd, ["project", "path", "in", "force", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const input = optString(opts, "in");
        if (!input) throw new CodedError("USAGE", "missing --in <file>");
        const { code, envelope } = runMutating(cmd, opts, (proj) => gameDataImportOp(proj, {
          path, input, force: optFlag(opts, "force") === true,
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-set": {
        checkOpts(opts, cmd, [
          "project", "path", "field", "value", "delete", "block", "entry", "occurrence",
          "quoted", "out", "stdout", "in-place",
        ]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const field = optString(opts, "field");
        if (!field) throw new CodedError("USAGE", "missing --field <key>");
        const occRaw = optString(opts, "occurrence");
        const { code, envelope } = runMutating(cmd, opts, (proj) => gameDataSetOp(proj, {
          path, field,
          value: optString(opts, "value"),
          block: optString(opts, "block"),
          entry: optString(opts, "entry"),
          occurrence: occRaw === undefined ? undefined : parseNumber(occRaw, "--occurrence"),
          delete: optFlag(opts, "delete") === true,
          quoted: optFlag(opts, "quoted"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-remove": {
        checkOpts(opts, cmd, ["project", "path", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const { code, envelope } = runMutating(cmd, opts, (proj) => gameDataRemoveOp(proj, { path }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-validate": {
        checkOpts(opts, cmd, ["project", "path"]);
        const project = optString(opts, "project");
        if (!project) throw new CodedError("USAGE", "missing --project <file> (game-data-validate --project F)");
        const proj = loadProjectFile(project);
        const env = gameDataValidateOp(proj, { path: optString(opts, "path") });
        if (flags.json) console.log(JSON.stringify(env));
        else printGameDataHuman(cmd, env);
        return env.ok ? 0 : 1;
      }
      case "game-data-diff": {
        checkOpts(opts, cmd, ["project", "path", "against"]);
        const project = optString(opts, "project");
        if (!project) throw new CodedError("USAGE", "missing --project <file> (game-data-diff --project F --path V)");
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true,
          data: gameDataDiffOp(proj, { path, against: optString(opts, "against") }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printGameDataHuman(cmd, env);
        return 0;
      }
      case "game-data-roster-list": {
        checkOpts(opts, cmd, ["project", "path"]);
        const project = optString(opts, "project");
        if (!project) throw new CodedError("USAGE", "missing --project <file>");
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true, data: gameDataRosterListOp(proj, { path }), error: null, code: null,
          validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printGameDataHuman(cmd, env);
        return 0;
      }
      case "game-data-roster-class-add": {
        checkOpts(opts, cmd, ["project", "path", "class", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const { code, envelope } = runMutating(cmd, opts, (proj) =>
          gameDataRosterClassAddOp(proj, { path, className: optString(opts, "class") }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-roster-class-remove": {
        checkOpts(opts, cmd, ["project", "path", "slot", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const slot = parseIntFlag(opts, "slot");
        const { code, envelope } = runMutating(cmd, opts, (proj) =>
          gameDataRosterClassRemoveOp(proj, { path, slot }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-roster-class-set": {
        checkOpts(opts, cmd, ["project", "path", "slot", "class", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const slot = parseIntFlag(opts, "slot");
        const className = optString(opts, "class");
        if (className === undefined) throw new CodedError("USAGE", "missing --class <NAME>");
        const { code, envelope } = runMutating(cmd, opts, (proj) =>
          gameDataRosterClassSetOp(proj, { path, slot, className }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-roster-subclass-add": {
        checkOpts(opts, cmd, ["project", "path", "slot", "class", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const classSlot = parseIntFlag(opts, "slot");
        const { code, envelope } = runMutating(cmd, opts, (proj) =>
          gameDataRosterSubclassAddOp(proj, { path, classSlot, className: optString(opts, "class") }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-roster-subclass-remove": {
        checkOpts(opts, cmd, ["project", "path", "slot", "key", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const classSlot = parseIntFlag(opts, "slot");
        const key = optString(opts, "key");
        if (!key) throw new CodedError("USAGE", "missing --key <SubclassN>");
        const { code, envelope } = runMutating(cmd, opts, (proj) =>
          gameDataRosterSubclassRemoveOp(proj, { path, classSlot, key }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-roster-subclass-set": {
        checkOpts(opts, cmd, ["project", "path", "slot", "key", "class", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const classSlot = parseIntFlag(opts, "slot");
        const key = optString(opts, "key");
        if (!key) throw new CodedError("USAGE", "missing --key <SubclassN>");
        const className = optString(opts, "class");
        if (className === undefined) throw new CodedError("USAGE", "missing --class <NAME>");
        const { code, envelope } = runMutating(cmd, opts, (proj) =>
          gameDataRosterSubclassSetOp(proj, { path, classSlot, key, className }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "game-data-roster-subclass-move": {
        checkOpts(opts, cmd, ["project", "path", "from", "key", "to", "out", "stdout", "in-place"]);
        const path = optString(opts, "path");
        if (!path) throw new CodedError("USAGE", "missing --path <virtual-path>");
        const from = parseIntFlag(opts, "from");
        const to = parseIntFlag(opts, "to");
        const key = optString(opts, "key");
        if (!key) throw new CodedError("USAGE", "missing --key <SubclassN>");
        const { code, envelope } = runMutating(cmd, opts, (proj) =>
          gameDataRosterSubclassMoveOp(proj, { path, from, key, to }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return code;
      }
      case "skybox-place": {
        checkOpts(opts, cmd, ["project", "min", "max", "lid", "sky", "out", "stdout", "in-place"]);
        const lid = optString(opts, "lid");
        const { envelope } = runMutating(cmd, opts, (proj) => skyboxPlaceOp(proj, {
          min: parseVec3(optString(opts, "min"), "--min", false),
          max: parseVec3(optString(opts, "max"), "--max", false),
          lid: lid === undefined ? usageError("missing --lid N") : parseNumber(lid, "--lid"),
          sky: optString(opts, "sky"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "brush-box": {
        checkOpts(opts, cmd, [
          "project", "min", "max", "texture", "face", "yaw", "entity", "set", "targetname", "allow-overlaps",
          "out", "stdout", "in-place",
        ]);
        const texture = optString(opts, "texture");
        if (!texture) throw new CodedError("USAGE", "missing --texture <shader>");
        const faces: Record<string, string> = {};
        for (const f of optList(opts, "face")) {
          const eq = f.indexOf("=");
          if (eq < 1) throw new CodedError("USAGE", `--face entries must be AXIS=texture, got "${f}"`);
          faces[f.slice(0, eq)] = f.slice(eq + 1);
        }
        const set: Record<string, string> = {};
        for (const s of optList(opts, "set")) {
          const eq = s.indexOf("=");
          if (eq < 1) throw new CodedError("USAGE", `--set entries must be key=value, got "${s}"`);
          set[s.slice(0, eq)] = s.slice(eq + 1);
        }
        const yawS = optString(opts, "yaw");
        const { envelope } = runMutating(cmd, opts, (proj) => brushBoxOp(proj, {
          min: parseVec3(optString(opts, "min"), "--min", true),
          max: parseVec3(optString(opts, "max"), "--max", true),
          texture, faces,
          yaw: yawS === undefined ? undefined : parseNumber(yawS, "--yaw"),
          entity: optString(opts, "entity"), set,
          targetname: optString(opts, "targetname"),
          allowOverlap: optFlag(opts, "allow-overlaps") === true,
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "worldspawn-set": {
        checkOpts(opts, cmd, ["project", "key", "value", "delete", "out", "stdout", "in-place"]);
        const key = optString(opts, "key");
        if (!key) throw new CodedError("USAGE", "missing --key");
        const { envelope } = runMutating(cmd, opts, (proj) => worldspawnSetOp(proj, {
          key, value: optString(opts, "value"), remove: optFlag(opts, "delete"),
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "overlap-resolve": {
        checkOpts(opts, cmd, ["project", "max-rounds", "strict", "out", "stdout", "in-place"]);
        const mr = optString(opts, "max-rounds");
        const { envelope } = runMutating(cmd, opts, (proj) => overlapResolveOp(proj, {
          maxRounds: mr === undefined ? undefined : parseNumber(mr, "--max-rounds"),
          strict: optFlag(opts, "strict") === true,
        }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "paint-faces": {
        checkOpts(opts, cmd, ["project", "to", "from", "unpainted", "at", "index", "radius", "face", "normal", "region", "sel", "dry-run", "out", "stdout", "in-place"]);
        const to = optString(opts, "to");
        if (!to) throw new CodedError("USAGE", "missing --to <shader>");
        const indexS = optString(opts, "index");
        const faceS = optString(opts, "face");
        const radiusS = optString(opts, "radius");
        const atS = optString(opts, "at");
        const normalS = optString(opts, "normal");
        const regionS = optString(opts, "region");
        const dry = optFlag(opts, "dry-run") === true;
        if (atS !== undefined && indexS !== undefined) throw new CodedError("USAGE", "use one of --at or --index, not both");
        if (faceS !== undefined && normalS !== undefined) throw new CodedError("USAGE", "use one of --face or --normal, not both");
        if (dry && (opts["out"] !== undefined || optFlag(opts, "in-place") === true || opts["stdout"] !== undefined)) {
          throw new CodedError("USAGE", "paint-faces --dry-run takes no write target (drop --out/--in-place/--stdout)");
        }
        const buildArgs = (proj: LoadedProject) => ({
          to,
          from: optString(opts, "from"),
          unpainted: optFlag(opts, "unpainted") === true,
          at: atS === undefined ? undefined : parseVec3(atS, "--at", true),
          index: indexS === undefined ? undefined : parseNumber(indexS, "--index"),
          radius: radiusS === undefined ? undefined : parseNumber(radiusS, "--radius"),
          face: faceS === undefined ? undefined : parseNumber(faceS, "--face"),
          normal: normalS === undefined ? undefined : parseVec3(normalS, "--normal", false),
          region: resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file),
        });
        if (dry) {
          const project = optString(opts, "project");
          if (!project) throw new CodedError("USAGE", `missing --project <file> (${HELP[cmd]})`);
          const proj = loadProjectFile(project);
          let env: Envelope<unknown>;
          try {
            const summary = paintFacesOp(proj, buildArgs(proj));
            env = { ok: true, data: { ...summary, dryRun: true }, error: null, code: null, validation: validateNow(proj.file) };
          } catch (e) {
            if (e instanceof CodedError) {
              env = { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(loadProjectFile(project).file) };
            } else throw e;
          }
          if (flags.json) {
            console.log(JSON.stringify(env));
          } else if (env.ok) {
            const d = env.data as { brushes: number; faces: number };
            console.log(`would paint ${d.faces} faces on ${d.brushes} brushes (dry run — no write)`);
          } else {
            console.error(`error: ${env.error}`);
          }
          return env.ok ? 0 : 1;
        }
        const { envelope } = runMutating(cmd, opts, (proj) => paintFacesOp(proj, buildArgs(proj)));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "capture-zone": {
        checkOpts(opts, cmd, ["project", "at", "side", "stem", "size", "height", "radius", "usetime", "spawnflags", "texture", "light", "allow-overlaps", "dry-run", "out", "stdout", "in-place"]);
        const atS = optString(opts, "at");
        if (!atS) throw new CodedError("USAGE", "missing --at x,y,z");
        const sideS = optString(opts, "side");
        const side = sideS === undefined ? undefined : sideS === "1" ? 1 : sideS === "2" ? 2 : usageError("--side must be 1 or 2") as 1 | 2;
        const intOpt = (name: string): number | undefined => {
          const s = optString(opts, name);
          return s === undefined ? undefined : parseNumber(s, `--${name}`);
        };
        const buildArgs = () => ({
          at: parseVec3(atS, "--at", true),
          side,
          stem: optString(opts, "stem"),
          size: intOpt("size"),
          height: intOpt("height"),
          radius: intOpt("radius"),
          usetime: intOpt("usetime"),
          spawnflags: intOpt("spawnflags"),
          texture: optString(opts, "texture"),
          light: intOpt("light"),
          allowOverlap: optFlag(opts, "allow-overlaps") === true,
        });
        if (optFlag(opts, "dry-run") === true) {
          const { code, envelope } = runPreview(cmd, opts, (proj) => captureZoneOp(proj, buildArgs()));
          return finishPreview({ code, envelope }, flags.json, cmd);
        }
        const { envelope } = runMutating(cmd, opts, (proj) => captureZoneOp(proj, buildArgs()));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "dressing-follow": {
        checkOpts(opts, cmd, ["project", "brick", "anchor", "region", "sel", "offset", "texture", "yaw", "allow-overlaps", "limit", "dry-run", "out", "stdout", "in-place"]);
        const brick = optString(opts, "brick");
        if (!brick) throw new CodedError("USAGE", "missing --brick <id>");
        const regionS = optString(opts, "region");
        const offsetS = optString(opts, "offset");
        const yawS = optString(opts, "yaw");
        const limitS = optString(opts, "limit");
        const buildArgs = (proj: LoadedProject) => ({
          brick,
          anchor: optString(opts, "anchor"),
          region: resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file),
          offset: offsetS === undefined ? undefined : parseVec3(offsetS, "--offset", false),
          texture: optString(opts, "texture"),
          yaw: yawS === undefined ? undefined : parseNumber(yawS, "--yaw"),
          allowOverlap: optFlag(opts, "allow-overlaps") === true,
          limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
        });
        if (optFlag(opts, "dry-run") === true) {
          const { code, envelope } = runPreview(cmd, opts, (proj) => dressingFollowOp(proj, buildArgs(proj)));
          return finishPreview({ code, envelope }, flags.json, cmd);
        }
        const { envelope } = runMutating(cmd, opts, (proj) => dressingFollowOp(proj, buildArgs(proj)));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "align-brushes":
      case "distribute-brushes": {
        const isAlign = cmd === "align-brushes";
        checkOpts(opts, cmd, ["project", "axis", "edge", "mode", "to", "region", "sel", "texture", "origin", "at", "radius", "dry-run", "out", "stdout", "in-place"]);
        const axisS = optString(opts, "axis");
        if (axisS !== "x" && axisS !== "y") throw new CodedError("USAGE", "--axis must be x or y");
        const atS = optString(opts, "at");
        const radiusS = optString(opts, "radius");
        const regionS = optString(opts, "region");
        const sel = (proj: LoadedProject) => ({
          at: atS === undefined ? undefined : parseVec3(atS, "--at", true),
          radius: radiusS === undefined ? undefined : parseNumber(radiusS, "--radius"),
          region: resolveRegion({ region: regionS, sel: optString(opts, "sel") }, proj.file),
          texture: optString(opts, "texture"),
          origin: optString(opts, "origin"),
        });
        if (isAlign) {
          const edgeS = optString(opts, "edge");
          if (edgeS !== "min" && edgeS !== "max" && edgeS !== "center") throw new CodedError("USAGE", "--edge must be min, max, or center");
          const toS = optString(opts, "to");
          const buildArgs = (proj: LoadedProject) => ({ ...sel(proj), axis: axisS as "x" | "y", edge: edgeS as "min" | "max" | "center", to: toS === undefined ? undefined : parseNumber(toS, "--to") });
          if (optFlag(opts, "dry-run") === true) {
            const { code, envelope } = runPreview(cmd, opts, (proj) => alignBrushesOp(proj, buildArgs(proj)));
            return finishPreview({ code, envelope }, flags.json, cmd);
          }
          const { envelope } = runMutating(cmd, opts, (proj) => alignBrushesOp(proj, buildArgs(proj)));
          finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
          return envelope.ok ? 0 : 1;
        }
        const modeS = optString(opts, "mode");
        if (modeS !== "center" && modeS !== "edge") throw new CodedError("USAGE", "--mode must be center or edge");
        const buildArgs = (proj: LoadedProject) => ({ ...sel(proj), axis: axisS as "x" | "y", mode: modeS as "center" | "edge" });
        if (optFlag(opts, "dry-run") === true) {
          const { code, envelope } = runPreview(cmd, opts, (proj) => distributeBrushesOp(proj, buildArgs(proj)));
          return finishPreview({ code, envelope }, flags.json, cmd);
        }
        const { envelope } = runMutating(cmd, opts, (proj) => distributeBrushesOp(proj, buildArgs(proj)));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "array-place": {
        checkOpts(opts, cmd, ["project", "brick", "at", "along", "count", "rows", "row-step", "texture", "yaw", "allow-overlaps", "limit", "dry-run", "out", "stdout", "in-place"]);
        const brick = optString(opts, "brick");
        if (!brick) throw new CodedError("USAGE", "missing --brick <id>");
        const atS = optString(opts, "at");
        const alongS = optString(opts, "along");
        const countS = optString(opts, "count");
        if (!atS) throw new CodedError("USAGE", "missing --at x,y,z");
        if (!alongS) throw new CodedError("USAGE", "missing --along dx,dy,dz");
        if (countS === undefined) throw new CodedError("USAGE", "missing --count N");
        const rowsS = optString(opts, "rows");
        const rowStepS = optString(opts, "row-step");
        const yawS = optString(opts, "yaw");
        const limitS = optString(opts, "limit");
        const buildArgs = () => ({
          brick,
          at: parseVec3(atS, "--at", true),
          along: parseVec3(alongS, "--along", false),
          count: parseNumber(countS, "--count"),
          rows: rowsS === undefined ? undefined : parseNumber(rowsS, "--rows"),
          rowStep: rowStepS === undefined ? undefined : parseVec3(rowStepS, "--row-step", false),
          texture: optString(opts, "texture"),
          yaw: yawS === undefined ? undefined : parseNumber(yawS, "--yaw"),
          allowOverlap: optFlag(opts, "allow-overlaps") === true,
          limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
        });
        if (optFlag(opts, "dry-run") === true) {
          const { code, envelope } = runPreview(cmd, opts, (proj) => arrayPlaceOp(proj, buildArgs()));
          return finishPreview({ code, envelope }, flags.json, cmd);
        }
        const { envelope } = runMutating(cmd, opts, (proj) => arrayPlaceOp(proj, buildArgs()));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "pack-readiness": {
        checkOpts(opts, cmd, ["project", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const limitS = optString(opts, "limit");
        const proj = loadProjectFile(project);
        const data = readinessOp(proj, {
          limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
        }) as unknown as { packErrors: string[]; packWarnings: string[] } & Record<string, unknown>;
        const v = validateNow(proj.file);
        const env: Envelope<unknown> = {
          ok: true,
          data,
          error: null,
          code: null,
          validation: {
            errors: [...v.errors, ...data.packErrors.map((message) => ({ code: "PACK", message, severity: "error" as const }))],
            warnings: [...v.warnings, ...data.packWarnings.map((message) => ({ code: "PACK", message, severity: "warn" as const }))],
          },
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return env.validation.errors.length > 0 ? 1 : 0;
        }
        printHuman(cmd, env, {});
        return env.validation.errors.length > 0 ? 1 : 0;
      }
      case "project-diff": {
        checkOpts(opts, cmd, ["project", "against", "limit"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const against = optString(opts, "against");
        if (!against) return usageError(`missing --against <file> (${HELP[cmd]})`);
        const limitS = optString(opts, "limit");
        const proj = loadProjectFile(project);
        const base = loadProjectFile(against);
        const env: Envelope<unknown> = {
          ok: true,
          data: projectDiffOp(base, proj, {
            limit: limitS === undefined ? undefined : parseNumber(limitS, "--limit"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {});
        return 0;
      }
      case "pack-project": {
        checkOpts(opts, cmd, [
          "project", "out", "bsp", "long-name", "arena-type", "fraglimit", "include-map-source",
        ]);
        const project = optString(opts, "project");
        if (!project) throw new CodedError("USAGE", "missing --project <file>");
        const out = optString(opts, "out");
        if (!out) throw new CodedError("USAGE", "missing --out <file.pk3>");
        const frag = optString(opts, "fraglimit");
        const env = packProjectOp(loadProjectFile(project), {
          out,
          bsp: optString(opts, "bsp"),
          longName: optString(opts, "long-name"),
          arenaType: optString(opts, "arena-type"),
          fraglimit: frag === undefined ? undefined : parseNumber(frag, "--fraglimit"),
          includeMapSource: optFlag(opts, "include-map-source") === true,
        });
        if (flags.json) console.log(JSON.stringify(env));
        else if (!env.ok) console.error(env.error);
        else {
          const d = env.data!;
          console.log(`wrote ${d["path"]} (${d["bytes"]} bytes, ${(d["entries"] as string[]).length} files)`);
          for (const l of humanIssues(env)) console.log(l);
        }
        return env.ok ? 0 : 1;
      }
      case "stamp-place": {
        checkOpts(opts, cmd, ["project", "stamp", "at", "yaw", "allow-overlaps", "dry-run", "out", "stdout", "in-place"]);
        const stamp = optString(opts, "stamp");
        if (!stamp) throw new CodedError("USAGE", "missing --stamp <name>");
        const atS = optString(opts, "at");
        if (!atS) throw new CodedError("USAGE", "missing --at x,y,z");
        const yawS = optString(opts, "yaw");
        const buildArgs = () => ({
          stamp,
          at: parseVec3(atS, "--at", true),
          yaw: yawS === undefined ? undefined : parseNumber(yawS, "--yaw"),
          allowOverlap: optFlag(opts, "allow-overlaps") === true,
        });
        if (optFlag(opts, "dry-run") === true) {
          const { code, envelope } = runPreview(cmd, opts, (proj) => stampPlaceOp(proj, buildArgs()));
          return finishPreview({ code, envelope }, flags.json, cmd);
        }
        const { envelope } = runMutating(cmd, opts, (proj) => stampPlaceOp(proj, buildArgs()));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "mirror-brushes": {
        checkOpts(opts, cmd, ["project", "region", "sel", "axis", "dry-run", "out", "stdout", "in-place"]);
        const axisS = optString(opts, "axis");
        if (axisS !== "x" && axisS !== "y") throw new CodedError("USAGE", "--axis must be x or y");
        const buildArgs = () => ({
          region: optString(opts, "region"),
          sel: optString(opts, "sel"),
          axis: axisS,
        });
        if (optFlag(opts, "dry-run") === true) {
          const { code, envelope } = runPreview(cmd, opts, (proj) => mirrorBrushesOp(proj, buildArgs()));
          return finishPreview({ code, envelope }, flags.json, cmd);
        }
        const { envelope } = runMutating(cmd, opts, (proj) => mirrorBrushesOp(proj, buildArgs()));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "run": {
        checkOpts(opts, cmd, ["project", "recipe", "dry-run", "out", "stdout", "in-place", "source-bsp", "source-map", "assets", "pk3", "q3map2", "verify-compile", "verify-workdir"]);
        const project = optString(opts, "project");
        const sourceBsp = optString(opts, "source-bsp");
        const sourceMap = optString(opts, "source-map");
        const seeds = [project, sourceBsp, sourceMap].filter((v) => v !== undefined).length;
        if (seeds !== 1) {
          throw new CodedError("USAGE", "run needs exactly one seed: --project <file> | --source-bsp <file.bsp> | --source-map <file.map>");
        }
        const recipePath = optString(opts, "recipe");
        if (!recipePath) throw new CodedError("USAGE", "missing --recipe <file.json>");
        let recipeText: string;
        try {
          recipeText = readFileSync(recipePath, "utf8");
        } catch {
          throw new CodedError("IO", `cannot read recipe: ${recipePath}`);
        }
        const recipe = parseRecipe(recipeText, recipePath);
        const dry = optFlag(opts, "dry-run") === true;
        const verifyCompile = optFlag(opts, "verify-compile") === true;
        const sourceMode = sourceBsp !== undefined || sourceMap !== undefined;
        if (verifyCompile && dry) {
          throw new CodedError("USAGE", "run --verify-compile cannot be combined with --dry-run (verify runs on the written import)");
        }
        if (verifyCompile && !sourceMode) {
          throw new CodedError("USAGE", "run --verify-compile only applies with --source-bsp/--source-map (not --project)");
        }
        const assets = optList(opts, "assets");
        const pk3 = optList(opts, "pk3");
        const q3map2 = optString(opts, "q3map2");
        const verifyWorkdir = optString(opts, "verify-workdir");
        if (!sourceMode && (assets.length > 0 || pk3.length > 0 || q3map2 !== undefined || verifyWorkdir !== undefined)) {
          throw new CodedError("USAGE", "run --assets/--pk3/--q3map2/--verify-workdir only apply with --source-bsp/--source-map");
        }
        if (dry && (opts["out"] !== undefined || optFlag(opts, "in-place") === true || opts["stdout"] !== undefined)) {
          throw new CodedError("USAGE", "run --dry-run takes no write target (drop --out/--in-place/--stdout)");
        }
        if (sourceMode && !dry) {
          if (optFlag(opts, "in-place") === true || opts["stdout"] !== undefined) {
            throw new CodedError("USAGE", "run with --source-bsp/--source-map requires --out (drop --in-place/--stdout)");
          }
          if (optString(opts, "out") === undefined) {
            throw new CodedError("USAGE", "run with --source-bsp/--source-map needs --out <file> (source mode writes a new project file)");
          }
        }
        // Seed: headless import (source mode) or the --project file. The builder
        // throws USAGE/IO only (top-level exit 2); a VALIDATION escape, if one
        // ever surfaces, is a refusal (exit 1, no write), never a crash.
        let imported: ImportedProject | undefined;
        try {
          if (sourceMode) {
            imported = buildImportedProject({
              bsp: sourceBsp, map: sourceMap,
              assets: assets.length ? assets : undefined,
              pk3: pk3.length ? pk3 : undefined,
              q3map2, verifyCompile: verifyCompile ? true : undefined, verifyWorkdir,
            });
          }
        } catch (e) {
          if (e instanceof CodedError && e.code === "VALIDATION") {
            const env: Envelope<unknown> = {
              ok: false,
              data: { kind: "run", recipe: recipe.name ?? recipePath, steps: [], applied: 0, ...(dry ? { dryRun: true } : {}) },
              error: e.message, code: e.code, validation: { errors: [], warnings: [] },
            };
            if (flags.json) console.log(JSON.stringify(env));
            else printHuman(cmd, env, {});
            return 1;
          }
          throw e;
        }
        const summarize = (results: RecipeStepResult[]) => ({
          kind: "run",
          recipe: recipe.name ?? recipePath,
          steps: results,
          applied: results.filter((r) => r.ok).length,
          ...(imported ? { import: imported.summary } : {}),
        });
        if (dry) {
          const live = imported ? imported.proj : loadProjectFile(project!);
          const file = JSON.parse(JSON.stringify(live.file)) as typeof live.file;
          const clone: LoadedProject = { ...live, file };
          try {
            const results = runRecipeSteps(clone, recipe.steps);
            const env: Envelope<unknown> = {
              ok: true, data: { ...summarize(results), dryRun: true },
              error: null, code: null, validation: validateNow(clone.file),
            };
            if (flags.json) console.log(JSON.stringify(env));
            else printHuman(cmd, env, {});
            return 0;
          } catch (e) {
            if (e instanceof RecipeStepError) {
              const env: Envelope<unknown> = {
                ok: false, data: { recipe: recipe.name ?? recipePath, steps: e.results, dryRun: true, ...(imported ? { import: imported.summary } : {}) },
                error: e.message, code: e.code, validation: validateNow(clone.file),
              };
              if (flags.json) console.log(JSON.stringify(env));
              else printHuman(cmd, env, {});
              return e.code === "VALIDATION" ? 1 : 2;
            }
            throw e;
          }
        }
        const proj = imported ? imported.proj : loadProjectFile(project!);
        normalizeEditorArrays(proj.file);
        const before = imported ? imported.validation.errors : validateNow(proj.file).errors;
        try {
          const results = runRecipeSteps(proj, recipe.steps);
          // Run-level --verify-compile (source mode only; buildImportedProject
          // itself never verifies): locked 3-stage compile of the final
          // post-recipe doc, folded into both the run summary and
          // import.compile. Failure refuses the write (exit 1); binary/hash
          // IO throws out to the top-level exit-2 mapping.
          let compile: CompileVerifyResult | null = null;
          if (verifyCompile && imported) {
            compile = runCompileVerification({
              doc: proj.file.mapDoc,
              index: buildAssetIndex(assets, pk3),
              q3map2, verifyWorkdir,
            });
            imported.summary["compile"] = compile;
            if (!compile.ok) {
              const env: Envelope<unknown> = {
                ok: false,
                data: { kind: "run", recipe: recipe.name ?? recipePath, steps: results, applied: results.filter((r) => r.ok).length, import: imported.summary, compile },
                error: `verify-compile failed, refusing to write: ${compile.errors.join("; ")}`,
                code: "VALIDATION", validation: validateNow(proj.file),
              };
              if (flags.json) console.log(JSON.stringify(env));
              else printHuman(cmd, env, {});
              return 1;
            }
          }
          const target = resolveWriteTarget(
            { out: optString(opts, "out"), inPlace: optFlag(opts, "in-place"), stdout: optFlag(opts, "stdout") },
            cmd
          );
          const env = commitChange(proj, before, target, { ...summarize(results), ...(compile ? { compile } : {}) }, serializeProject);
          if (flags.json) console.log(JSON.stringify(env));
          else if (target.kind === "stdout") printMutating(env, true);
          else printHuman(cmd, env, {});
          return env.ok ? 0 : 1;
        } catch (e) {
          if (e instanceof RecipeStepError) {
            const env: Envelope<unknown> = {
              ok: false, data: { recipe: recipe.name ?? recipePath, steps: e.results, ...(imported ? { import: imported.summary } : {}) },
              error: e.message, code: e.code, validation: validateNow(proj.file),
            };
            if (flags.json) console.log(JSON.stringify(env));
            else printHuman(cmd, env, {});
            return e.code === "VALIDATION" ? 1 : 2;
          }
          throw e;
        }
      }
      case "selection-save": {
        checkOpts(opts, cmd, ["project", "name", "region", "note", "out", "in-place"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const name = optString(opts, "name");
        const regionS = optString(opts, "region");
        if (!name) throw new CodedError("USAGE", "missing --name NAME");
        if (!regionS) throw new CodedError("USAGE", "missing --region x0,y0,z0,x1,y1,z1");
        const { envelope } = runMutating(cmd, opts, (proj) =>
          selectionSaveOp(proj, selectionSaveArgs({ name, region: regionS, note: optString(opts, "note") })));
        finishMutating(envelope, flags.json, false);
        return envelope.ok ? 0 : 1;
      }
      case "selection-list": {
        checkOpts(opts, cmd, ["project"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true, data: selectionListOp(proj),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printHuman(cmd, env, {});
        return 0;
      }
      case "selection-delete": {
        checkOpts(opts, cmd, ["project", "name", "out", "in-place"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const name = optString(opts, "name");
        if (!name) throw new CodedError("USAGE", "missing --name NAME");
        const { envelope } = runMutating(cmd, opts, (proj) => selectionDeleteOp(proj, { name }));
        finishMutating(envelope, flags.json, false);
        return envelope.ok ? 0 : 1;
      }
      case "waypoint-add": {
        checkOpts(opts, cmd, ["project", "at", "flags", "weight", "out", "in-place", "stdout"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const at = optString(opts, "at");
        if (!at) throw new CodedError("USAGE", "missing --at x,y,z");
        const flagsRaw = optString(opts, "flags");
        const weightRaw = optString(opts, "weight");
        const flagBits = flagsRaw === undefined ? undefined : parseNumber(flagsRaw, "--flags");
        const wpWeight = weightRaw === undefined ? undefined : parseNumber(weightRaw, "--weight");
        if (flagBits !== undefined && (!Number.isInteger(flagBits) || flagBits < 0)) throw new CodedError("USAGE", "--flags must be a non-negative integer bitmask");
        if (wpWeight !== undefined && (!Number.isFinite(wpWeight) || wpWeight < 0)) throw new CodedError("USAGE", "--weight must be a non-negative number");
        const { envelope } = runMutating(cmd, opts, (proj) =>
          waypointAddOp(proj, { at: parseVec3(at, "--at", true), flags: flagBits, weight: wpWeight }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "waypoint-list": {
        checkOpts(opts, cmd, ["project"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true, data: waypointListOp(proj),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printHuman(cmd, env, {});
        return 0;
      }
      case "waypoint-link": {
        checkOpts(opts, cmd, ["project", "a", "b", "force-jump", "out", "in-place", "stdout"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const a = optString(opts, "a");
        const b = optString(opts, "b");
        if (!a) throw new CodedError("USAGE", "missing --a ID");
        if (!b) throw new CodedError("USAGE", "missing --b ID");
        const { envelope } = runMutating(cmd, opts, (proj) =>
          waypointLinkOp(proj, { a, b, forceJump: optFlag(opts, "force-jump") === true }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "waypoint-delete": {
        checkOpts(opts, cmd, ["project", "id", "out", "in-place", "stdout"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const id = optString(opts, "id");
        if (!id) throw new CodedError("USAGE", "missing --id ID");
        const { envelope } = runMutating(cmd, opts, (proj) => waypointDeleteOp(proj, { id }));
        finishMutating(envelope, flags.json, optFlag(opts, "stdout") === true);
        return envelope.ok ? 0 : 1;
      }
      case "waypoint-validate": {
        checkOpts(opts, cmd, ["project"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true, data: waypointValidateOp(proj),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printHuman(cmd, env, {});
        return 0;
      }
      case "overlay-score": {
        checkOpts(opts, cmd, ["project", "bookmark", "screenshot", "reference", "size"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const bookmark = optString(opts, "bookmark");
        if (!bookmark) throw new CodedError("USAGE", "missing --bookmark NAME");
        const screenshot = optString(opts, "screenshot");
        if (!screenshot) throw new CodedError("USAGE", "missing --screenshot F.png");
        const sizeRaw = optString(opts, "size");
        const size = sizeRaw === undefined ? undefined : parseNumber(sizeRaw, "--size");
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true, data: overlayScoreOp(proj, { bookmark, screenshot, reference: optString(opts, "reference"), size }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printHuman(cmd, env, {});
        return 0;
      }
      case "playtest-copy": {
        checkOpts(opts, cmd, ["project", "name", "region", "sel"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true,
          data: playtestCopyOp(project, {
            name: optString(opts, "name"),
            region: optString(opts, "region"),
            sel: optString(opts, "sel"),
          }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printHuman(cmd, env, {});
        return 0;
      }
      case "playtest-score": {
        checkOpts(opts, cmd, ["project", "run", "reference", "size"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const run = optString(opts, "run");
        if (!run) throw new CodedError("USAGE", "missing --run RUN");
        const sizeRaw = optString(opts, "size");
        const size = sizeRaw === undefined ? undefined : parseNumber(sizeRaw, "--size");
        const proj = loadProjectFile(project);
        const env: Envelope<unknown> = {
          ok: true, data: playtestScoreOp(proj, { run, reference: optString(opts, "reference"), size }),
          error: null, code: null, validation: validateNow(proj.file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printHuman(cmd, env, {});
        return 0;
      }
      case "bsp-scan": {
        checkOpts(opts, cmd, ["bsp"]);
        const bsp = optString(opts, "bsp");
        if (!bsp) throw new CodedError("USAGE", "missing --bsp F.bsp");
        const env: Envelope<unknown> = {
          ok: true, data: bspScanOp({ bsp }),
          error: null, code: null, validation: { errors: [], warnings: [] },
        };
        if (flags.json) console.log(JSON.stringify(env));
        else printHuman(cmd, env, {});
        return 0;
      }
      case "bsp-import": {
        // --project is not in the allow-list: standalone import has no baseline project.
        checkOpts(opts, cmd, ["bsp", "map", "out", "stdout", "in-place", "assets", "pk3", "q3map2", "verify-compile", "verify-workdir"]);
        const bsp = optString(opts, "bsp");
        const map = optString(opts, "map");
        if (("bsp" in opts && bsp === undefined) || ("map" in opts && map === undefined)) {
          throw new CodedError("USAGE", "--bsp/--map need a file path");
        }
        if ((bsp === undefined) === (map === undefined)) {
          throw new CodedError("USAGE", "bsp-import needs exactly one of --bsp <file.bsp> | --map <file.map>");
        }
        const target = resolveWriteTarget(
          { out: optString(opts, "out"), inPlace: optFlag(opts, "in-place"), stdout: optFlag(opts, "stdout") },
          cmd
        );
        const assets = optList(opts, "assets");
        const pk3 = optList(opts, "pk3");
        const env = bspImportOp({
          bsp, map,
          assets: assets.length ? assets : undefined,
          pk3: pk3.length ? pk3 : undefined,
          q3map2: optString(opts, "q3map2"),
          verifyCompile: optFlag(opts, "verify-compile") === true ? true : undefined,
          verifyWorkdir: optString(opts, "verify-workdir"),
        }, target);
        if (flags.json) {
          console.log(JSON.stringify(env));
        } else if (target.kind === "stdout") {
          const d = env.data as Record<string, unknown> | null;
          const text = typeof d?.["text"] === "string" ? d["text"] as string : null;
          if (text !== null) process.stdout.write(text.endsWith("\n") ? text : text + "\n");
          else if (!env.ok && env.error) console.error(env.error);
          for (const l of importNoteLines(d)) console.error(l);
          for (const l of humanIssues(env)) console.error(l);
        } else {
          printHuman(cmd, env, {});
        }
        return env.ok ? 0 : 1;
      }
      case "snapshot-save": {
        checkOpts(opts, cmd, ["project", "name"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const name = optString(opts, "name");
        if (!name) throw new CodedError("USAGE", "missing --name NAME");
        let env: Envelope<unknown>;
        try {
          env = { ok: true, data: snapshotSaveOp(project, name), error: null, code: null, validation: validateNow(loadProjectFile(project).file) };
        } catch (e) {
          if (e instanceof CodedError) {
            env = { ok: false, data: null, error: e.message, code: e.code, validation: { errors: [], warnings: [] } };
            if (flags.json) console.log(JSON.stringify(env));
            else console.error(`error: ${e.message}`);
            return e.code === "VALIDATION" ? 1 : 2;
          }
          throw e;
        }
        if (flags.json) console.log(JSON.stringify(env));
        else {
          const d = env.data as { name: string; path: string; bytes: number; updated: boolean };
          console.log(`${d.updated ? "updated" : "saved"} snapshot "${d.name}" → ${d.path} (${(d.bytes / 1024).toFixed(1)} KB)`);
        }
        return 0;
      }
      case "snapshot-list": {
        checkOpts(opts, cmd, ["project"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const env: Envelope<unknown> = {
          ok: true, data: snapshotListOp(project),
          error: null, code: null, validation: validateNow(loadProjectFile(project).file),
        };
        if (flags.json) console.log(JSON.stringify(env));
        else {
          const d = env.data as { count: number; snapshots: { name: string; savedAt: string | null; bytes: number }[] };
          console.log(`${d.count} snapshot${d.count === 1 ? "" : "s"}`);
          for (const s of d.snapshots) console.log(`  ${s.name} — ${s.savedAt ?? "unknown date"} · ${(s.bytes / 1024).toFixed(1)} KB`);
        }
        return 0;
      }
      case "snapshot-restore": {
        checkOpts(opts, cmd, ["project", "name", "out", "in-place"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const name = optString(opts, "name");
        if (!name) throw new CodedError("USAGE", "missing --name NAME");
        const target = resolveWriteTarget({ out: optString(opts, "out"), inPlace: optFlag(opts, "in-place") }, cmd);
        const proj = loadProjectFile(project);
        let env: Envelope<unknown>;
        try {
          env = { ok: true, data: snapshotRestoreOp(proj, target, name), error: null, code: null, validation: validateNow(loadProjectFile(target.kind === "file" ? target.path : project).file) };
        } catch (e) {
          if (e instanceof CodedError) {
            env = { ok: false, data: null, error: e.message, code: e.code, validation: { errors: [], warnings: [] } };
            if (flags.json) console.log(JSON.stringify(env));
            else console.error(`error: ${e.message}`);
            return e.code === "VALIDATION" ? 1 : 2;
          }
          throw e;
        }
        if (flags.json) console.log(JSON.stringify(env));
        else {
          const d = env.data as { name: string; path: string };
          console.log(`restored snapshot "${d.name}" → ${d.path}`);
        }
        return 0;
      }
      case "snapshot-delete": {
        checkOpts(opts, cmd, ["project", "name"]);
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        const name = optString(opts, "name");
        if (!name) throw new CodedError("USAGE", "missing --name NAME");
        let env: Envelope<unknown>;
        try {
          env = { ok: true, data: snapshotDeleteOp(project, name), error: null, code: null, validation: validateNow(loadProjectFile(project).file) };
        } catch (e) {
          if (e instanceof CodedError) {
            env = { ok: false, data: null, error: e.message, code: e.code, validation: { errors: [], warnings: [] } };
            if (flags.json) console.log(JSON.stringify(env));
            else console.error(`error: ${e.message}`);
            return e.code === "VALIDATION" ? 1 : 2;
          }
          throw e;
        }
        if (flags.json) console.log(JSON.stringify(env));
        else console.log(`deleted snapshot "${name}"`);
        return 0;
      }
      case "completion": {
        checkOpts(opts, cmd, ["shell"]);
        const shell = optString(opts, "shell") ?? "bash";
        console.log(completionScript(shell, Object.keys(HELP)));
        return 0;
      }
      default: {
        const sug = suggestCommand(cmd, Object.keys(HELP).filter((k) => k));
        return usageError(`unknown command "${cmd}".${sug ? ` did you mean "${sug}"?` : ""} ${HELP[""]}`);
      }
    }
  } catch (e) {
    if (e instanceof CodedError) {
      if (flags.json) console.log(JSON.stringify({ ok: false, data: null, error: e.message, code: e.code, validation: { errors: [], warnings: [] } }));
      else console.error(`error: ${e.message}`);
      return e.code === "VALIDATION" ? 1 : 2;
    }
    throw e;
  }
}

// Let large --stdout projects drain before exiting.
process.exitCode = await main();
